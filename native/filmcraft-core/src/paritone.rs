//! PARITONE control semantics, separate from the unchanged FilmCraft kernel.
use crate::{
    color_match::{Match, oklab, shrink, solve},
    grade::{Grade, bake, linear_to_srgb, srgb_to_linear},
    image::Image,
};
use std::borrow::Cow;

pub const ADAPTER_VERSION: u32 = 1;
pub const MAX_ANALYSIS_PIXELS: usize = 1800 * 1800;
pub const MAX_ANALYSIS_SIDE: usize = 4096;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Intent {
    Natural,
    Palette,
}

#[derive(Clone, Copy, Debug)]
pub struct Controls {
    pub intent: Intent,
    pub style: f32,
    pub tone: f32,
    pub chroma: f32,
    pub neutral: f32,
    pub warm: f32,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    Shape,
    Pixel,
    NoVisiblePixels,
    Controls,
    CubeSize,
}

#[derive(Debug)]
pub struct Fit {
    pub chroma: Match,
    pub whole_reference_tone: Option<Match>,
}

pub fn checked_pixel_count(w: usize, h: usize) -> Result<usize, Error> {
    w.checked_mul(h)
        .filter(|&n| {
            n > 0 && n <= MAX_ANALYSIS_PIXELS && w <= MAX_ANALYSIS_SIDE && h <= MAX_ANALYSIS_SIDE
        })
        .ok_or(Error::Shape)
}

fn validate(image: &Image) -> Result<(), Error> {
    if checked_pixel_count(image.w, image.h)? * 4 != image.px.len() {
        return Err(Error::Shape);
    }
    let mut visible = false;
    for &[r, g, b, a] in image.px.as_chunks::<4>().0 {
        if !(0.0..=1.0).contains(&a) || [r, g, b].iter().any(|v| !(0.0..=a).contains(v)) {
            return Err(Error::Pixel);
        }
        visible |= a > 1e-3;
    }
    if !visible {
        return Err(Error::NoVisiblePixels);
    }
    Ok(())
}

impl Fit {
    /// References are already selected and validated in PARITONE's oriented
    /// analysis image. Pass the whole image only for a separate tone reference.
    pub fn new(
        source: &Image,
        chroma_reference: &Image,
        tone_reference: Option<&Image>,
    ) -> Result<Self, Error> {
        let source = fit_sample(source)?;
        let chroma_reference = fit_sample(chroma_reference)?;
        let tone_reference = tone_reference.map(fit_sample).transpose()?;
        Ok(Self {
            chroma: solve(&source, &chroma_reference, false),
            whole_reference_tone: tone_reference.map(|r| solve(&source, &r, false)),
        })
    }

    /// Red-fastest encoded sRGB mapping for every downstream consumer.
    pub fn bake(&self, controls: Controls, size: usize) -> Result<Vec<[f32; 3]>, Error> {
        if !(2..=65).contains(&size) {
            return Err(Error::CubeSize);
        }
        if [
            controls.style,
            controls.tone,
            controls.chroma,
            controls.neutral,
            controls.warm,
        ]
        .iter()
        .any(|v| !(0.0..=1.0).contains(v))
        {
            return Err(Error::Controls);
        }
        let chroma_grade = Grade {
            wheels: [
                self.chroma.shadows,
                self.chroma.midtones,
                self.chroma.highlights,
            ],
            lightness: [0.0; 3],
            saturation: self.chroma.saturation,
        };
        let tone_fit = self.whole_reference_tone.as_ref().unwrap_or(&self.chroma);
        let tone_grade = Grade {
            wheels: [[0.0; 2]; 3],
            lightness: tone_fit.lightness,
            saturation: 100.0,
        };
        let do_chroma = controls.style > 0.0
            && controls.chroma > 0.0
            && (chroma_grade.wheels != [[0.0; 2]; 3] || chroma_grade.saturation != 100.0);
        let do_tone =
            controls.style > 0.0 && controls.tone > 0.0 && tone_grade.lightness != [0.0; 3];
        let chroma_nodes = do_chroma.then(|| bake(&chroma_grade, size));

        // Sample the same Lumetri operations along the gray axis for the
        // scalar tone curve and for the neutral-axis cast in natural mode.
        let tone_ramp = do_tone.then(|| ramp(&tone_grade));
        let cast_ramp =
            (do_chroma && controls.intent == Intent::Natural).then(|| ramp(&chroma_grade));
        let n = (size - 1) as f32;
        Ok((0..size.pow(3))
            .map(|i| {
                let input = [
                    (i % size) as f32 / n,
                    (i / size % size) as f32 / n,
                    (i / size / size) as f32 / n,
                ];
                if !do_chroma && !do_tone {
                    return input;
                }
                let linear = input.map(srgb_to_linear);
                let y = luma(linear);
                let gray = linear_to_srgb(y);
                let output_y = tone_ramp.as_ref().map_or(y, |nodes| {
                    mix(y, luma(sample_ramp(nodes, gray)), controls.tone)
                });
                let original = chroma(linear);
                let adjusted = chroma_nodes.as_ref().map_or(original, |nodes| {
                    let candidate = chroma(nodes[i].map(srgb_to_linear));
                    let lab = oklab(linear);
                    let c = lab[1].hypot(lab[2]);
                    let target = if let Some(nodes) = &cast_ramp {
                        let cast = chroma(sample_ramp(nodes, gray));
                        let strength = 1.0 - smoothstep(0.02, 0.16, c);
                        // Saturated colors change radially without remapping hue.
                        let residual = std::array::from_fn(|k| candidate[k] - cast[k]);
                        let radial =
                            (dot(residual, original) / dot(original, original).max(1e-10)).max(0.0);
                        std::array::from_fn(|k| strength * cast[k] + radial * original[k])
                    } else {
                        candidate
                    };
                    let neutral = controls.neutral * (1.0 - smoothstep(0.008, 0.068, c));
                    let hue = lab[2].atan2(lab[1]).to_degrees();
                    let warm = controls.warm
                        * smoothstep(10.0, 27.0, hue)
                        * (1.0 - smoothstep(70.0, 92.0, hue))
                        * smoothstep(0.015, 0.035, c)
                        * (1.0 - smoothstep(0.20, 0.30, c))
                        * smoothstep(0.18, 0.32, lab[0])
                        * (1.0 - smoothstep(0.90, 0.99, lab[0]));
                    let weight = controls.chroma * (1.0 - neutral) * (1.0 - warm);
                    std::array::from_fn(|k| mix(original[k], target[k], weight))
                });

                // Reduce chroma just enough to fit the gamut at the target Y.
                let mut scale = 1.0_f32;
                for d in adjusted {
                    if d > 0.0 {
                        scale = scale.min((1.0 - output_y) / d);
                    }
                    if d < 0.0 {
                        scale = scale.min(-output_y / d);
                    }
                }
                std::array::from_fn(|k| {
                    let rgb = linear_to_srgb((output_y + scale * adjusted[k]).clamp(0.0, 1.0));
                    mix(input[k], rgb, controls.style).clamp(0.0, 1.0)
                })
            })
            .collect())
    }
}

fn fit_sample(image: &Image) -> Result<Cow<'_, Image>, Error> {
    validate(image)?;
    if image.w <= 96 {
        return Ok(Cow::Borrowed(image));
    }
    let sampled = shrink(image, 96);
    // Native box filtering crops odd trailing edges; it may discard all support.
    validate(&sampled)?;
    Ok(Cow::Owned(sampled))
}

const RAMP_SIZE: usize = 513;
fn ramp(grade: &Grade) -> Image {
    let mut ramp = Image::new(RAMP_SIZE, 1);
    for (i, p) in ramp.px.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let v = srgb_to_linear(i as f32 / (RAMP_SIZE - 1) as f32);
        *p = [v, v, v, 1.0];
    }
    grade.apply(&mut ramp);
    ramp
}

fn sample_ramp(nodes: &Image, x: f32) -> [f32; 3] {
    let p = x.clamp(0.0, 1.0) * (RAMP_SIZE - 1) as f32;
    let i = p.floor() as usize;
    let a = nodes.get(i, 0);
    let b = nodes.get((i + 1).min(RAMP_SIZE - 1), 0);
    std::array::from_fn(|k| mix(a[k], b[k], p - i as f32))
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn luma(rgb: [f32; 3]) -> f32 {
    dot(rgb, [0.2126, 0.7152, 0.0722])
}
fn chroma(rgb: [f32; 3]) -> [f32; 3] {
    let y = luma(rgb);
    rgb.map(|v| v - y)
}
fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
fn smoothstep(lo: f32, hi: f32, v: f32) -> f32 {
    let x = ((v - lo) / (hi - lo)).clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}
