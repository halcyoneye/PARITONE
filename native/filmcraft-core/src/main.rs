//! One request per headless process. No file paths, network, or user interface.
use paritone_filmcraft_core::{
    image::Image,
    paritone::{Controls, Fit, Intent, checked_pixel_count},
};
use std::io::{self, Read, Write};

fn read_u32(input: &mut impl Read) -> io::Result<u32> {
    let mut bytes = [0; 4];
    input.read_exact(&mut bytes)?;
    Ok(u32::from_le_bytes(bytes))
}

fn invalid(text: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, text)
}

fn run(input: &mut impl Read, output: &mut impl Write) -> io::Result<()> {
    let mut magic = [0; 4];
    input.read_exact(&mut magic)?;
    if &magic != b"FCQ1" {
        return Err(invalid("unsupported request version"));
    }
    let size = read_u32(input)? as usize;
    if !(2..=65).contains(&size) {
        return Err(invalid("invalid lattice size"));
    }
    let intent = match read_u32(input)? {
        0 => Intent::Natural,
        1 => Intent::Palette,
        _ => return Err(invalid("invalid intent")),
    };
    let mut strengths = [0.0; 5];
    for value in &mut strengths {
        *value = f32::from_bits(read_u32(input)?);
        if !(0.0..=1.0).contains(value) {
            return Err(invalid("invalid control value"));
        }
    }
    let [style, tone, chroma, neutral, warm] = strengths;
    let controls = Controls {
        style,
        tone,
        chroma,
        neutral,
        warm,
        intent,
    };
    let mut shapes = [(0, 0, 0); 3];
    for (i, shape) in shapes.iter_mut().enumerate() {
        let w = read_u32(input)? as usize;
        let h = read_u32(input)? as usize;
        if i == 2 && w == 0 && h == 0 {
            continue;
        }
        let pixels =
            checked_pixel_count(w, h).map_err(|_| invalid("analysis size out of bounds"))?;
        *shape = (w, h, pixels);
    }
    let mut read_image = |(w, h, count): (usize, usize, usize)| -> io::Result<Image> {
        let mut px = Vec::new();
        px.try_reserve_exact(count * 4)
            .map_err(|_| io::Error::other("cannot allocate analysis image"))?;
        for _ in 0..count * 4 {
            px.push(f32::from_bits(read_u32(input)?));
        }
        Ok(Image { w, h, px })
    };
    let source = read_image(shapes[0])?;
    let reference = read_image(shapes[1])?;
    let whole = if shapes[2].2 == 0 {
        None
    } else {
        Some(read_image(shapes[2])?)
    };
    if input.read(&mut [0; 1])? != 0 {
        return Err(invalid("trailing request data"));
    }
    let fit = Fit::new(&source, &reference, whole.as_ref())
        .map_err(|e| invalid(&format!("invalid analysis: {e:?}")))?;
    let nodes = fit
        .bake(controls, size)
        .map_err(|e| invalid(&format!("invalid mapping: {e:?}")))?;

    output.write_all(b"FCR1")?;
    output.write_all(&(size as u32).to_le_bytes())?;
    for pixel in nodes {
        for channel in pixel {
            output.write_all(&channel.to_le_bytes())?;
        }
    }
    output.flush()
}

fn main() {
    let mut input = io::BufReader::new(io::stdin().lock());
    let mut output = io::BufWriter::new(io::stdout().lock());
    if let Err(e) = run(&mut input, &mut output) {
        eprintln!("FilmCraft: {e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> Vec<u8> {
        let mut data = b"FCQ1".to_vec();
        for v in [3_u32, 0] {
            data.extend(v.to_le_bytes());
        }
        for v in [1.0_f32, 1.0, 1.0, 0.0, 0.0] {
            data.extend(v.to_le_bytes());
        }
        for v in [1_u32, 1, 1, 1, 0, 0] {
            data.extend(v.to_le_bytes());
        }
        for v in [0.18_f32, 0.28, 0.12, 1.0, 0.18, 0.28, 0.12, 1.0] {
            data.extend(v.to_le_bytes());
        }
        data
    }

    #[test]
    fn wire_identity_is_one_ordered_finite_lattice() {
        let mut reply = Vec::new();
        run(&mut request().as_slice(), &mut reply).unwrap();
        assert_eq!(&reply[..8], b"FCR1\x03\x00\x00\x00");
        assert_eq!(reply.len(), 8 + 27 * 3 * 4);
        let floats: Vec<_> = reply[8..]
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| f32::from_le_bytes(*c))
            .collect();
        for (i, [r, g, b]) in floats.as_chunks::<3>().0.iter().enumerate() {
            assert_eq!(
                [*r, *g, *b],
                [
                    (i % 3) as f32 * 0.5,
                    (i / 3 % 3) as f32 * 0.5,
                    (i / 9) as f32 * 0.5
                ]
            );
        }
    }

    #[test]
    fn wire_rejects_extra_truncated_and_malformed_messages_before_replying() {
        let mut trailing = request();
        trailing.push(0);
        let mut size = request();
        size[32..36].copy_from_slice(&u32::MAX.to_le_bytes());
        let mut tone_dimensions = request();
        tone_dimensions[52..56].copy_from_slice(&1_u32.to_le_bytes());
        let mut bad_value = request();
        bad_value[12..16].copy_from_slice(&f32::NAN.to_le_bytes());
        let mut bad_pixel = request();
        bad_pixel[56..60].copy_from_slice(&2.0_f32.to_le_bytes());
        let mut bad_version = request();
        bad_version[3] = b'2';
        for data in [
            trailing,
            size,
            tone_dimensions,
            bad_value,
            bad_pixel,
            bad_version,
            request()[..79].to_vec(),
        ] {
            let mut reply = Vec::new();
            assert!(run(&mut data.as_slice(), &mut reply).is_err());
            assert!(reply.is_empty());
        }
    }
}
