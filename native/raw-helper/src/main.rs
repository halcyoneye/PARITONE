//! PARITONE protocol v1. Pixel data stays in local files, never in JSON responses.
use std::{fs, io::{self, BufRead, Write}, panic::{catch_unwind, AssertUnwindSafe}};
use craft_cms::{Builtin, Intent, Transform};
use photocraft_raw::{CameraLook, DevelopOptions, Demosaic, Limits, Reference, Sensor, Tone, ToneCurve, WhiteBalance};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const PROTOCOL: u32 = 1;
const MAX_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
struct Settings {
    white_balance: String,
    temperature: f64,
    tint: f64,
    exposure: f64,
    highlights: f32,
    shadows: f32,
}
impl Settings {
    fn validate(&self) -> Result<(), String> {
        if !["as-shot", "auto"].contains(&self.white_balance.as_str()) { return Err("RAW_SETTINGS: white balance mode".into()); }
        for v in [self.temperature, self.tint, self.highlights as f64, self.shadows as f64] {
            if !v.is_finite() || !(-100.0..=100.0).contains(&v) { return Err("RAW_SETTINGS: slider range".into()); }
        }
        if !self.exposure.is_finite() || !(-5.0..=5.0).contains(&self.exposure) { return Err("RAW_SETTINGS: exposure range".into()); }
        Ok(())
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
struct Look {
    to_xyz: [[f64;3];3],
    tone: Option<Vec<[f64;2]>>,
    delta_e: f64,
    delta_e_fallback: f64,
}
impl Look {
    fn from_native(l: &CameraLook) -> Self {
        Self {to_xyz:l.to_xyz, tone:l.tone.as_ref().map(|t|t.knots()), delta_e:l.delta_e, delta_e_fallback:l.delta_e_fallback}
    }
    fn native(&self) -> Result<CameraLook,String> {
        let [[a,b,c],[d,e,f],[g,h,i]]=self.to_xyz;
        let det=a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g);
        if !self.to_xyz.iter().flatten().all(|v|v.is_finite()&&v.abs()<64.0) || det.abs()<1e-12 || !self.delta_e.is_finite() || !self.delta_e_fallback.is_finite() { return Err("RAW_RECIPE: invalid camera look".into()); }
        let tone=match &self.tone {Some(k)=>Some(ToneCurve::new(k).ok_or("RAW_RECIPE: invalid tone curve")?),None=>None};
        Ok(CameraLook {to_xyz:self.to_xyz,tone,delta_e:self.delta_e,delta_e_fallback:self.delta_e_fallback})
    }
}

struct Cached {hash:String,sensor:Sensor,look:Option<CameraLook>}
fn text<'a>(v:&'a Value,key:&str)->Result<&'a str,String>{v.get(key).and_then(Value::as_str).ok_or_else(||format!("RAW_PROTOCOL: missing {key}"))}
fn limits(budget:u64)->Limits{Limits {max_pixels:100_000_000,max_alloc:budget.min(2<<30),..Limits::default()}}

fn handle(v:&Value,cache:&mut Option<Cached>)->Result<Value,String>{
    if v.get("protocol").and_then(Value::as_u64)!=Some(PROTOCOL as u64) {return Err("RAW_PROTOCOL: incompatible version".into())}
    match text(v,"action")? {
        "capabilities"=>Ok(json!({"protocol":PROTOCOL,"version":env!("CARGO_PKG_VERSION"),"decodeRevision":"fe6b443acf3eccaf514064812e6e6bf24257652a","developVersion":"photocraft-raw-0.23.1-paritone-1","output":"sRGB16"})),
        "profile"=>{
            fs::write(text(v,"output")?,Builtin::Srgb.profile().to_bytes().as_slice()).map_err(|e|e.to_string())?;
            Ok(json!({"profile":"sRGB"}))
        },
        "convert-preview"=>{
            let bytes=fs::read(text(v,"input")?).map_err(|e|e.to_string())?;
            if bytes.len()>4_000_000*3 || bytes.len()%3!=0 {return Err("RAW_LIMIT: colour preview size".into())}
            let t=Transform::new(Builtin::AdobeRgbCompat.profile(),Builtin::Srgb.profile(),Intent::RelativeColorimetric,false).map_err(|e|e.to_string())?;
            let mut rgb=vec![0u8;bytes.len()];
            t.convert_u8(&bytes,3,&mut rgb,3,false).map_err(|e|e.to_string())?;
            fs::write(text(v,"output")?,rgb).map_err(|e|e.to_string())?;
            Ok(json!({"profile":"sRGB"}))
        },
        "release"=>{*cache=None;Ok(json!({"released":true}))},
        "open"=>{
            let path=text(v,"input")?;
            if fs::metadata(path).map_err(|e|e.to_string())?.len()>MAX_BYTES{return Err("RAW_LIMIT: file exceeds 512 MiB".into())}
            let bytes=fs::read(path).map_err(|e|e.to_string())?;
            let hash=format!("{:x}",Sha256::digest(&bytes));
            if let Some(expected)=v.get("sourceHash").and_then(Value::as_str) {if expected!=hash{return Err("RAW_SOURCE_CHANGED: input hash differs".into())}}
            let Some(format)=photocraft_raw::identify(&bytes) else{return Ok(json!({"isRaw":false}))};
            let budget=v.get("memoryBudget").and_then(Value::as_u64).unwrap_or(2<<30).min(2<<30);
            if cache.as_ref().is_none_or(|c|c.hash!=hash){
                *cache=None;
                let info=craft_raw::probe_info_with(&bytes,&craft_raw::Limits::default()).map_err(|e|format!("RAW_DECODE: {e}"))?;
                let area=(info.width as u64).checked_mul(info.height as u64).ok_or("RAW_LIMIT: dimensions overflow")?;
                if area>100_000_000 || area.saturating_mul(40)>budget {return Err("RAW_LIMIT: insufficient memory for full development".into())}
                let sensor=photocraft_raw::decode(&bytes,&limits(budget)).map_err(|e|format!("RAW_DECODE: {e}"))?;
                *cache=Some(Cached{hash:hash.clone(),sensor,look:None});
            }
            let s=&cache.as_ref().ok_or("RAW_STATE: no sensor")?.sensor;
            let default=DevelopOptions::default();
            let shot=photocraft_raw::resolved_white_balance(s,&default).map_err(|e|e.to_string())?;
            let auto=photocraft_raw::resolved_white_balance(s,&DevelopOptions{white_balance:WhiteBalance::Auto,..default}).map_err(|e|e.to_string())?;
            let preview=photocraft_raw::embedded_jpeg_preview_covering(&bytes,512).or_else(||photocraft_raw::embedded_jpeg_preview(&bytes));
            let has_preview=preview.is_some();
            if let Some(p)=preview {fs::write(text(v,"previewOutput")?,p).map_err(|e|e.to_string())?;}
            Ok(json!({"isRaw":true,"sourceHash":hash,"format":format.name(),"make":s.make,"model":s.model,"sensorWidth":s.width,"sensorHeight":s.height,"orientation":s.orientation,"hasCalibration":!s.color.calibrations.is_empty()||s.is_monochrome(),"monochrome":s.is_monochrome(),"asShotAvailable":s.camera_wb.is_some()||s.color.as_shot_neutral.is_some()||s.color.as_shot_white_xy.is_some(),"asShotMultipliers":shot,"autoMultipliers":auto,"hasPreview":has_preview,"previewAdobeRgb":matches!(photocraft_raw::embedded_preview_color_space(&bytes),Some(photocraft_raw::PreviewColorSpace::AdobeRgb)),"warnings":s.warnings}))
        },
        "develop"=>{
            let c=cache.as_mut().ok_or("RAW_STATE: open the RAW first")?;
            if text(v,"sourceHash")?!=c.hash{return Err("RAW_SOURCE_CHANGED: cached sensor differs".into())}
            let settings:Settings=serde_json::from_value(v.get("settings").cloned().ok_or("RAW_SETTINGS: missing")?).map_err(|e|e.to_string())?;
            settings.validate()?;
            let mut opts=DevelopOptions {demosaic:Demosaic::Ahd,limits:limits(v.get("memoryBudget").and_then(Value::as_u64).unwrap_or(2<<30)),..DevelopOptions::default()};
            // Fit exactly once, at the camera's own WB and zero compensation. Reuse it for all tuning.
            if let Some(saved)=v.get("look").filter(|l|!l.is_null()) {c.look=Some(serde_json::from_value::<Look>(saved.clone()).map_err(|e|e.to_string())?.native()?);}
            if c.sensor.color.calibrations.is_empty()&&!c.sensor.is_monochrome()&&c.look.is_none(){
                let r=v.get("reference").ok_or("RAW_COLOR_UNSUPPORTED: no camera calibration or usable preview")?;
                let width=r.get("width").and_then(Value::as_u64).ok_or("RAW_PROTOCOL: preview width")? as u32;
                let height=r.get("height").and_then(Value::as_u64).ok_or("RAW_PROTOCOL: preview height")? as u32;
                if u64::from(width)*u64::from(height)>4_000_000{return Err("RAW_LIMIT: colour reference too large".into())}
                let rgb=fs::read(text(r,"path")?).map_err(|e|e.to_string())?;
                if rgb.len()!=width as usize*height as usize*3{return Err("RAW_PROTOCOL: preview buffer size".into())}
                c.look=Some(photocraft_raw::fit_look(&c.sensor,&opts,&Reference{width,height,rgb:&rgb}).map_err(|e|format!("RAW_COLOR_UNSUPPORTED: {e}"))?);
            }
            opts.white_balance=if settings.white_balance=="auto" {WhiteBalance::Auto}else{WhiteBalance::AsShot};
            let base=photocraft_raw::resolved_white_balance(&c.sensor,&opts).map_err(|e|e.to_string())?;
            let gains=[1.0+0.35*settings.temperature/100.0,1.0-0.25*settings.tint/100.0,1.0-0.35*settings.temperature/100.0];
            opts.white_balance=WhiteBalance::Multipliers(std::array::from_fn(|i|base[i]*gains[i]));
            opts.exposure=settings.exposure;
            opts.tone=Tone{highlights:settings.highlights,shadows:settings.shadows,..Tone::default()};
            opts.camera_look=c.look.clone();
            let dev=photocraft_raw::develop_sensor(&c.sensor,&opts).map_err(|e|format!("RAW_DEVELOP: {e}"))?;
            if dev.warnings.iter().any(|w|w.contains("treated as sRGB primaries")){return Err("RAW_COLOR_UNSUPPORTED: camera calibration unavailable".into())}
            let t=Transform::new(Builtin::ProPhotoCompat.profile(),Builtin::Srgb.profile(),Intent::RelativeColorimetric,false).map_err(|e|e.to_string())?;
            let mut rgb=vec![0u16;dev.rgb.len()];
            t.convert_u16(&dev.rgb,3,&mut rgb,3,false).map_err(|e|e.to_string())?;
            let mut file=fs::File::create(text(v,"output")?).map_err(|e|e.to_string())?;
            for row in rgb.chunks(65536){let bytes:Vec<u8>=row.iter().flat_map(|p|p.to_le_bytes()).collect();file.write_all(&bytes).map_err(|e|e.to_string())?;}
            fs::write(text(v,"iccOutput")?,Builtin::Srgb.profile().to_bytes().as_slice()).map_err(|e|e.to_string())?;
            Ok(json!({"width":dev.width,"height":dev.height,"channels":3,"bitDepth":16,"profile":"sRGB","orientation":1,"sourceOrientation":dev.info.orientation,"wbMultipliers":dev.info.wb_multipliers,"look":c.look.as_ref().map(Look::from_native),"warnings":dev.warnings,"previewFallback":false}))
        },
        _=>Err("RAW_PROTOCOL: unknown action".into())
    }
}

fn main(){
    let mut cache=None;
    let stdin=io::stdin();
    let mut stdout=io::stdout().lock();
    for line in stdin.lock().lines(){
        let response=match line {
            Ok(s) if s.len()<=1024*1024=>{
                match serde_json::from_str::<Value>(&s){
                    Ok(v)=>{
                        let id=v.get("id").cloned().unwrap_or(Value::Null);
                        match catch_unwind(AssertUnwindSafe(||handle(&v,&mut cache))){
                            Ok(Ok(result))=>json!({"id":id,"ok":true,"value":result}),
                            Ok(Err(error))=>json!({"id":id,"ok":false,"error":error}),
                            Err(_)=>{cache=None;json!({"id":id,"ok":false,"error":"RAW_DEVELOP: decoder stopped unexpectedly"})}
                        }
                    },
                    Err(_)=>json!({"ok":false,"error":"RAW_PROTOCOL: invalid JSON"})
                }
            },
            _=>break
        };
        if writeln!(stdout,"{response}").is_err()||stdout.flush().is_err(){break;}
    }
}
