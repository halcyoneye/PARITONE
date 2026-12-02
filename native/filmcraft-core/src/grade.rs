// FilmCraft (c) 2026 ArtCraft Team and FilmCraft contributors. MIT OR Apache-2.0.
use crate::image::Image;
/// sRGB electro-optical transfer (encoded → linear).
#[inline]
pub fn srgb_to_linear(v: f32) -> f32 {
    if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}
#[inline]
pub fn linear_to_srgb(v: f32) -> f32 {
    if v <= 0.003_130_8 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 }
}
#[inline]
pub(crate) fn enc(c: [f32; 3]) -> [f32; 3] {
    [linear_to_srgb(c[0].max(0.0)), linear_to_srgb(c[1].max(0.0)), linear_to_srgb(c[2].max(0.0))]
}
#[inline]
pub(crate) fn dec(c: [f32; 3]) -> [f32; 3] {
    [srgb_to_linear(c[0].clamp(0.0, 1.0)), srgb_to_linear(c[1].clamp(0.0, 1.0)), srgb_to_linear(c[2].clamp(0.0, 1.0))]
}
pub(crate) const LIFT_LUMA_FLOOR: f32 = 0.02;

/// The lift's per-channel scale and equal addition for a pixel of luma `l` lifted to `nl`: the
/// luma lands on `nl` either way (`l * k + add == nl`); at or above [`LIFT_LUMA_FLOOR`] the
/// addition is zero and the scale is the hue-preserving `nl / l`.
#[inline]
pub(crate) fn lift_scale(l: f32, nl: f32) -> (f32, f32) {
    let k = if l > 1e-5 { (nl / l).min(1.0 + (nl - l).max(0.0) / LIFT_LUMA_FLOOR) } else { 1.0 };
    (k, nl - l.max(0.0) * k)
}
pub(crate) fn wheel_rgb(v: Wheel) -> [f32; 3] {
    let len = (v.x * v.x + v.y * v.y).sqrt().min(1.0) as f32;
    if len < 1e-5 {
        return [0.0; 3];
    }
    let a = (v.y).atan2(v.x) as f32;
    let tau = std::f32::consts::TAU;
    [a.cos() * len, (a - tau / 3.0).cos() * len, (a + tau / 3.0).cos() * len]
}

pub(crate) struct Wheel { x: f64, y: f64 }

// Adaptation: retain only the original neutral-SDR base and the solved parameters.
// No non-default effects, timeline, masks, HDR, GUI or LUT library enter this component.
pub struct Grade { pub wheels: [[f32; 2]; 3], pub lightness: [f32; 3], pub saturation: f32 }

impl Grade {
    pub fn from_solver(x: &[f32; 10]) -> Self {
        Self { wheels: [[x[0],x[1]],[x[2],x[3]],[x[4],x[5]]],
            lightness: x[6..9].try_into().map(|v: [f32; 3]| v.map(|q| (q as f64 * 100.0) as f32)).unwrap(),
            saturation: ((1.0 + x[9] as f64) * 100.0) as f32 }
    }

    pub fn apply(&self, img: &mut Image) {
        let sat = self.saturation / 100.0;
        img.map_rgb(|c, _, _| {
            let mut v = enc(c);
            let b0 = -0.0_f32 * 0.15;
            let w0 = 1.0 - 0.0_f32 * 0.15;
            v = v.map(|q| (q - b0) / (w0 - b0).max(1e-3));
            let l = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
            let ws = (1.0 - l).clamp(0.0, 1.0).powi(3);
            let whl = l.clamp(0.0, 1.0).powi(3);
            let nl = (l + 0.0 * 0.35 * ws + 0.0 * 0.35 * whl).max(0.0);
            let (k, add) = lift_scale(l, nl);
            v = v.map(|q| q * k + add);
            let l2 = (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]).clamp(0.0, 1.0);
            for q in &mut v { *q += (0.5 - 0.5) * 0.3 * (1.0 - l2) + (0.5 - 0.5) * 0.3 * l2; }
            let l3 = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
            dec(v.map(|q| l3 + (q - l3) * sat))
        });
        let [ws, wm, wh] = self.wheels.map(|[x,y]| wheel_rgb(Wheel { x: x as f64, y: y as f64 }));
        let [ls, lm, lh] = self.lightness.map(|v| v / 100.0);
        let wheels = ws.iter().chain(&wm).chain(&wh).any(|v| v.abs() > 1e-5) || ls.abs() + lm.abs() + lh.abs() > 1e-5;
        if !wheels { return; }
        img.map_rgb(|c, _, _| {
            let mut v = enc(c);
            let l = (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]).clamp(0.0, 1.0);
            let wsh = (1.0 - l).powi(2);
            let whi = l * l;
            let wmid = (1.0 - wsh - whi).max(0.0);
            for k in 0..3 {
                // lift (shadows), gamma-ish (midtones), gain (highlights)
                v[k] += (ws[k] * 0.3 + ls * 0.3) * wsh;
                v[k] += (wm[k] * 0.3 + lm * 0.3) * wmid;
                v[k] *= 1.0 + (wh[k] * 0.5 + lh * 0.5) * whi;
            }
            dec(v)
        });
    }
}

pub fn bake(grade: &Grade, size: usize) -> Vec<[f32; 3]> {
    assert!((2..=65).contains(&size));
    // one row of `size` pixels per (g, b): red runs fastest, as in a .cube
    let mut img = Image::new(size, size * size);
    let n = (size - 1) as f32;
    for (i, px) in img.px.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let (r, g, b) = (i % size, (i / size) % size, i / (size * size));
        let lin = dec([r as f32 / n, g as f32 / n, b as f32 / n]);
        px.copy_from_slice(&[lin[0], lin[1], lin[2], 1.0]);
    }
    grade.apply(&mut img);
    img.px.as_chunks::<4>().0.iter().map(|p| enc([p[0],p[1],p[2]]).map(|v| v.clamp(0.0,1.0))).collect()
}
