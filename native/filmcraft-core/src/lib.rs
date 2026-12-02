//! FilmCraft's neutral SDR color match, with a typed photo-only boundary.
//! This crate is not yet used by the PARITONE application build.

pub mod color_match;
pub mod grade;
pub mod image;
pub mod paritone;

#[cfg(test)]
mod tests {
    use super::{color_match::solve, grade::{Grade, bake, srgb_to_linear}, image::Image};

    fn photo() -> Image {
        let mut img = Image::new(127, 73);
        for (i, p) in img.px.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let alpha = [0.0, 0.25, 0.5, 1.0][i % 4];
            let rgb = [(i % 127) as f32 / 126.0, (i / 127) as f32 / 72.0, 0.34];
            p.copy_from_slice(&[
                srgb_to_linear(rgb[0]) * alpha,
                srgb_to_linear(rgb[1]) * alpha,
                srgb_to_linear(rgb[2]) * alpha,
                alpha,
            ]);
        }
        img
    }

    fn effect(fit: &super::color_match::Match) -> Grade {
        Grade {
            wheels: [fit.shadows, fit.midtones, fit.highlights],
            lightness: fit.lightness,
            saturation: fit.saturation,
        }
    }

    #[test]
    fn self_match_bakes_identity_with_red_fastest() {
        let source = photo();
        let fit = solve(&source, &source, false);
        assert!(fit.after <= 1e-6);
        let size = 33;
        let values = bake(&effect(&fit), size);
        assert_eq!(values.len(), size * size * size);
        for (i, value) in values.iter().enumerate() {
            let coords = [i % size, (i / size) % size, i / (size * size)];
            for (c, node) in value.iter().enumerate() {
                assert!((node - coords[c] as f32 / (size - 1) as f32).abs() <= 1.1e-6);
            }
        }
    }

    #[test]
    fn grade_preserves_coverage_and_fit_is_repeatable() {
        let source = photo();
        let mut reference = source.clone();
        Grade {
            wheels: [[0.04, -0.11], [0.27, 0.08], [0.17, -0.26]],
            lightness: [8.0, -17.0, -9.0],
            saturation: 73.0,
        }.apply(&mut reference);
        let fit = solve(&source, &reference, true);
        assert!(fit.before > 0.01 && fit.after < fit.before);
        assert_eq!(solve(&source, &reference, true), fit);
        let mut output = source.clone();
        effect(&fit).apply(&mut output);
        assert_ne!(output.px, source.px);
        for (base, result) in source.px.as_chunks::<4>().0.iter().zip(output.px.as_chunks::<4>().0) {
            assert_eq!(base[3], result[3]);
            assert!(result[..3].iter().all(|&c| c.is_finite() && c >= 0.0 && c <= base[3]));
        }
    }
}
