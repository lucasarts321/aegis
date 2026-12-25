//! Turns one of Dota's compiled interface pictures into a PNG.
//! Only the few formats used by heroes, items, abilities and souvenirs.

const PNG: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
const LARGEST: usize = 4096;

fn u16_at(b: &[u8], at: usize) -> Option<usize> {
    Some(u16::from_le_bytes(b.get(at..at.checked_add(2)?)?.try_into().ok()?).into())
}
fn u32_at(b: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_le_bytes(b.get(at..at.checked_add(4)?)?.try_into().ok()?) as usize)
}

/// `None` when the file is damaged or in a format Aegis does not read.
pub fn to_png(file: &[u8]) -> Option<Vec<u8>> {
    let blocks = 8 + u32_at(file, 8)?;
    let mut data = None;
    for i in 0..u32_at(file, 12)?.min(64) {
        let at = blocks + i * 12;
        if file.get(at..at + 4)? == b"DATA" {
            data = Some((at + 4 + u32_at(file, at + 4)?, u32_at(file, at + 8)?));
        }
    }
    let (at, size) = data?;
    let (mut width, mut height) = (u16_at(file, at + 20)?, u16_at(file, at + 22)?);
    let format = *file.get(at + 26)?;
    let mips = usize::from(*file.get(at + 27)?);
    let mut pixels = file.get(at.checked_add(size)?..)?;
    if matches!(format, 16..=18) {
        // An ordinary PNG travels inside.
        return pixels.starts_with(&PNG).then(|| pixels.to_vec());
    }
    if width == 0 || height == 0 || width > LARGEST || height > LARGEST {
        return None;
    }
    let bytes = |level: usize| {
        let (w, h) = ((width >> level).max(1), (height >> level).max(1));
        match format {
            1 => Some(w.div_ceil(4) * h.div_ceil(4) * 8),
            2 => Some(w.div_ceil(4) * h.div_ceil(4) * 16),
            4 | 28 => Some(w * h * 4),
            _ => None,
        }
    };
    let full = bytes(0)?;
    let extra = at + 32 + u32_at(file, at + 32)?;
    let mut packed: Option<Vec<usize>> = None;
    let mut shown = (width, height);
    for i in 0..u32_at(file, at + 36)?.min(32) {
        let row = extra + i * 12;
        let body = row + 4 + u32_at(file, row + 4)?;
        match u32_at(file, row)? {
            3 => {
                let (w, h) = (u16_at(file, body + 2)?, u16_at(file, body + 4)?);
                if w > 0 && h > 0 && w <= width && h <= height {
                    shown = (w, h);
                }
            }
            4 if u32_at(file, body)? == 1 => {
                let sizes = body + 4 + u32_at(file, body + 4)?;
                let count = u32_at(file, body + 8)?.min(16);
                packed = Some(
                    (0..count)
                        .map(|n| u32_at(file, sizes + n * 4))
                        .collect::<Option<_>>()?,
                );
            }
            _ => {}
        }
    }
    // The smallest copy comes first, so the full picture is at the end.
    let unpacked;
    let pixels = match packed.filter(|s| !s.is_empty()) {
        Some(sizes) => {
            pixels = pixels
                .get(sizes[1..].iter().sum::<usize>()..)?
                .get(..sizes[0])?;
            if sizes[0] >= full {
                pixels
            } else {
                unpacked = lz4_flex::block::decompress(pixels, full).ok()?;
                &unpacked
            }
        }
        None => {
            let small: usize = (1..mips).map(bytes).sum::<Option<usize>>()?;
            pixels.get(small..)?
        }
    };
    let pixels = pixels.get(..full)?;
    let mut rgba = match format {
        1 => blocks4(pixels, width, height, 8),
        2 => blocks4(pixels, width, height, 16),
        28 => pixels
            .chunks(4)
            .flat_map(|p| [p[2], p[1], p[0], p[3]])
            .collect(),
        _ => pixels.to_vec(),
    };
    if format == 2 && file.get(..at)?.windows(5).any(|w| w == b"YCoCg") {
        rgba.chunks_mut(4).for_each(color);
    }
    if shown != (width, height) {
        rgba = rgba
            .chunks(width * 4)
            .take(shown.1)
            .flat_map(|row| row[..shown.0 * 4].to_vec())
            .collect();
        (width, height) = shown;
    }
    let mut out = Vec::new();
    let mut png = png::Encoder::new(&mut out, width as u32, height as u32);
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    let mut writer = png.write_header().ok()?;
    writer.write_image_data(&rgba).ok()?;
    writer.finish().ok()?;
    Some(out)
}

/// Undo the scaled YCoCg colors that keep icons sharp. Brightness is in alpha.
fn color(p: &mut [u8]) {
    let scale = f32::from((p[2] >> 3) + 1);
    let orange = (f32::from(p[0]) - 128.) / scale;
    let green = (f32::from(p[1]) - 128.) / scale;
    let light = f32::from(p[3]);
    let to = |v: f32| v.clamp(0., 255.) as u8;
    p[0] = to(light + orange - green);
    p[1] = to(light + green);
    p[2] = to(light - orange - green);
    p[3] = 255;
}

/// Block compression: 4 by 4 pixels, two end colors and a mix for each pixel.
fn blocks4(data: &[u8], width: usize, height: usize, size: usize) -> Vec<u8> {
    let mut out = vec![0; width * height * 4];
    for (n, block) in data.chunks_exact(size).enumerate() {
        let (left, top) = (n % width.div_ceil(4) * 4, n / width.div_ceil(4) * 4);
        let alpha = (size == 16).then(|| alphas(block));
        let c = &block[size - 8..];
        let ends = [
            u16::from_le_bytes([c[0], c[1]]),
            u16::from_le_bytes([c[2], c[3]]),
        ];
        let rgb = ends.map(|v| {
            let (r, g, b) = (v >> 11, v >> 5 & 63, v & 31);
            [r << 3 | r >> 2, g << 2 | g >> 4, b << 3 | b >> 2]
        });
        let mix =
            |a: u16, b: u16, d: u16| std::array::from_fn(|i| (rgb[0][i] * a + rgb[1][i] * b) / d);
        // The three-color form with a clear fourth exists only without alpha.
        let clear = size == 8 && ends[0] <= ends[1];
        let colors: [[u16; 3]; 4] = if clear {
            [rgb[0], rgb[1], mix(1, 1, 2), [0; 3]]
        } else {
            [rgb[0], rgb[1], mix(2, 1, 3), mix(1, 2, 3)]
        };
        let picks = u32::from_le_bytes([c[4], c[5], c[6], c[7]]);
        for i in 0..16 {
            let (x, y) = (left + i % 4, top + i / 4);
            if x >= width || y >= height {
                continue;
            }
            let pick = (picks >> (i * 2) & 3) as usize;
            let at = (y * width + x) * 4;
            for k in 0..3 {
                out[at + k] = colors[pick][k] as u8;
            }
            out[at + 3] = match &alpha {
                Some(a) => a[i],
                None if clear && pick == 3 => 0,
                None => 255,
            };
        }
    }
    out
}
fn alphas(block: &[u8]) -> [u8; 16] {
    let (a, b) = (u16::from(block[0]), u16::from(block[1]));
    let steps: [u16; 8] = std::array::from_fn(|i| {
        let i = i as u16;
        match i {
            0 => a,
            1 => b,
            _ if a > b => ((8 - i) * a + (i - 1) * b) / 7,
            6 => 0,
            7 => 255,
            _ => ((6 - i) * a + (i - 1) * b) / 5,
        }
    });
    let bits = block[2..8]
        .iter()
        .rev()
        .fold(0u64, |all, b| all << 8 | u64::from(*b));
    std::array::from_fn(|i| steps[(bits >> (i * 3) & 7) as usize] as u8)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The smallest file that holds one 4 by 4 picture.
    pub(crate) fn file(format: u8, pixels: &[u8]) -> Vec<u8> {
        let mut f = vec![0u8; 28];
        f[8..12].copy_from_slice(&8u32.to_le_bytes());
        f[12..16].copy_from_slice(&1u32.to_le_bytes());
        f[16..20].copy_from_slice(b"DATA");
        f[20..24].copy_from_slice(&8u32.to_le_bytes());
        f[24..28].copy_from_slice(&40u32.to_le_bytes());
        let mut data = [0u8; 40];
        data[20] = 4;
        data[22] = 4;
        data[24] = 1;
        data[26] = format;
        data[27] = 1;
        f.extend(data);
        f.extend(pixels);
        f
    }
    fn pixels(png: &[u8]) -> Vec<u8> {
        let mut r = png::Decoder::new(std::io::Cursor::new(png))
            .read_info()
            .unwrap();
        let mut out = vec![0; r.output_buffer_size().unwrap()];
        r.next_frame(&mut out).unwrap();
        out
    }
    #[test]
    fn reads_plain_and_block_colors() {
        let plain = to_png(&file(28, &[1, 2, 3, 4].repeat(16))).unwrap();
        assert_eq!(pixels(&plain), [3, 2, 1, 4].repeat(16));
        // Every pixel takes the first color, pure red, at half strength.
        let block = [128, 0, 0, 0, 0, 0, 0, 0, 0, 0xf8, 0, 0, 0, 0, 0, 0];
        let red = to_png(&file(2, &block)).unwrap();
        assert_eq!(pixels(&red), [255, 0, 0, 128].repeat(16));
    }
    #[test]
    fn damaged_or_unknown_files_are_refused() {
        let good = file(28, &[9; 64]);
        assert!(to_png(&good).is_some());
        for n in 0..good.len() {
            assert!(to_png(&good[..n]).is_none(), "{n}");
        }
        assert!(to_png(&file(99, &[9; 64])).is_none());
        assert!(to_png(&file(16, b"not a png")).is_none());
        for n in 0..good.len() {
            let mut bad = good.clone();
            bad[n] = 255;
            let _ = to_png(&bad);
        }
    }
}
