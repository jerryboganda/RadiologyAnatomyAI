//! Turns uploaded DICOM files and pictures into what the viewer reads: one file per frame, at most 2560 points wide, 16 bits when the original has more than 8.
use dicom_dictionary_std::tags;
use dicom_object::{DefaultDicomObject, OpenFileOptions, Tag, open_file};
use dicom_pixeldata::{PixelDecoder, PhotometricInterpretation};
use flate2::{Compression, write::GzEncoder};
use image::{DynamicImage, ExtendedColorType, ImageReader, Limits, codecs::{jpeg::JpegEncoder, webp::WebPEncoder}};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{fs, io::Write, path::{Path, PathBuf}};

/// What the reviewer asked for: a part of the picture, and quarter turns to the right after that.
#[derive(Deserialize, Serialize, Default, Clone, Copy)] #[serde(deny_unknown_fields, default)] pub struct Edit { pub crop: Option<[u32; 4]>, pub turn: u32 }
#[derive(PartialEq, Eq, Clone, Copy, Debug)] pub enum Kind { Dicom, Png, Jpeg, WebP }
/// The type by what is in the file. The name and what the browser says do not count.
pub fn kind(b: &[u8]) -> Option<Kind> {
    if b.len() > 132 && &b[128..132] == b"DICM" { Some(Kind::Dicom) } else if b.starts_with(b"\x89PNG\r\n\x1a\n") { Some(Kind::Png) } else if b.starts_with(&[0xff, 0xd8, 0xff]) { Some(Kind::Jpeg) } else if b.len() > 12 && b.starts_with(b"RIFF") && &b[8..12] == b"WEBP" { Some(Kind::WebP) } else { None }
}
const FILM: u32 = 2560; const STACK: u32 = 1024; const SIDE: u32 = 12_000; pub const FRAMES: usize = 3000;
type Out<T> = Result<T, String>;
/// One frame in plain numbers, one or three per point.
struct Frame { w: u32, h: u32, ch: usize, v: Vec<f32> }
struct Head { path: PathBuf, frames: u32, pos: Option<f64>, inst: i64, size: (u32, u32), series: String }
struct Look { deep: bool, base: f32, k: f32, win: Option<(f64, f64)>, inv: bool, mm: Option<[f64; 2]>, detector: bool, dz: Option<f64>, fps: Option<f64>, modality: String }

fn nums(o: &DefaultDicomObject, t: Tag) -> Vec<f64> { o.get(t).and_then(|e| e.to_multi_float64().ok()).unwrap_or_default() }
fn text(o: &DefaultDicomObject, t: Tag) -> String { o.get(t).and_then(|e| e.to_str().ok()).map(|s| s.trim().to_owned()).unwrap_or_default() }
fn broken(e: impl std::fmt::Display) -> String { tracing::warn!(error = %e, "picture refused"); "One of the files is damaged or in a form Strata cannot read.".into() }

fn dicom(files: &[PathBuf]) -> Out<(Vec<Head>, Look)> {
    let (mut l, mut look, mut top, mut fine): (Vec<Head>, Option<Look>, (f64, f64), f64) = (vec![], None, (0.0, 0.0), f64::MAX);
    for p in files {
        let o = OpenFileOptions::new().read_until(tags::PIXEL_DATA).open_file(p).map_err(broken)?; let one = |t| nums(&o, t).first().copied();
        let (rows, cols) = (one(tags::ROWS).unwrap_or(0.0) as u32, one(tags::COLUMNS).unwrap_or(0.0) as u32); if rows == 0 || cols == 0 { return Err("One of the DICOM files holds no picture.".into()) }
        if rows > SIDE || cols > SIDE { return Err("One of the pictures is larger than 12,000 points.".into()) }
        let (at, dir) = (nums(&o, tags::IMAGE_POSITION_PATIENT), nums(&o, tags::IMAGE_ORIENTATION_PATIENT));
        let pos = (at.len() == 3 && dir.len() == 6).then(|| (dir[1] * dir[5] - dir[2] * dir[4]) * at[0] + (dir[2] * dir[3] - dir[0] * dir[5]) * at[1] + (dir[0] * dir[4] - dir[1] * dir[3]) * at[2]);
        // what the numbers can reach, over all files, says how they fit into 16 bits
        let (bits, signed, slope, inter) = (one(tags::BITS_STORED).unwrap_or(16.0), one(tags::PIXEL_REPRESENTATION) == Some(1.0), one(tags::RESCALE_SLOPE).unwrap_or(1.0), one(tags::RESCALE_INTERCEPT).unwrap_or(0.0)); let full = 2f64.powf(bits); if slope != 0.0 { fine = fine.min(slope.abs()) }
        for v in if signed { [-full / 2.0, full / 2.0 - 1.0] } else { [0.0, full - 1.0] } { let v = v * slope + inter; top = (top.0.min(v), top.1.max(v)) }
        if look.is_none() {
            let (sp, det) = (nums(&o, tags::PIXEL_SPACING), nums(&o, tags::IMAGER_PIXEL_SPACING)); let (sp, detector) = if sp.len() == 2 { (sp, false) } else { (det, true) };
            let win = one(tags::WINDOW_CENTER).zip(one(tags::WINDOW_WIDTH)).filter(|w| w.1 >= 1.0);
            look = Some(Look { deep: bits > 8.0 || slope != 1.0 || inter != 0.0, base: 0.0, k: 1.0, win, inv: text(&o, tags::PHOTOMETRIC_INTERPRETATION) == "MONOCHROME1", mm: (sp.len() == 2 && sp.iter().all(|x| *x > 0.0)).then(|| [sp[1], sp[0]]), detector, dz: None, fps: one(tags::FRAME_TIME).filter(|t| *t > 0.0).map(|t| 1000.0 / t).or_else(|| one(tags::CINE_RATE)).filter(|f| (0.5..=120.0).contains(f)), modality: text(&o, tags::MODALITY) });
        }
        l.push(Head { path: p.clone(), frames: one(tags::NUMBER_OF_FRAMES).unwrap_or(1.0).max(1.0) as u32, pos, inst: one(tags::INSTANCE_NUMBER).unwrap_or(0.0) as i64, size: (cols, rows), series: text(&o, tags::SERIES_INSTANCE_UID) });
    }
    let mut look = look.ok_or("There are no files.")?; if l.iter().any(|h| h.size != l[0].size || h.series != l[0].series) { return Err("The files do not belong to one series. Upload each series on its own.".into()) }
    if l.iter().map(|h| h.frames as usize).sum::<usize>() > FRAMES { return Err(format!("A series can have up to {FRAMES} pictures.")) }
    if l.iter().all(|h| h.pos.is_some()) { l.sort_by(|a, b| a.pos.partial_cmp(&b.pos).unwrap_or(std::cmp::Ordering::Equal)); let mut gaps: Vec<f64> = l.windows(2).filter_map(|w| Some(w[1].pos? - w[0].pos?)).filter(|g| *g > 1e-3).collect(); gaps.sort_by(f64::total_cmp); look.dz = gaps.get(gaps.len() / 2).copied() } else { l.sort_by_key(|h| h.inst) }
    // one stored step is one step of the original wherever 16 bits hold them all, so a CT keeps its Hounsfield units exactly
    let k = fine.max((top.1 - top.0) / 65_535.0); let k = if k.is_finite() && k < 1e30 { k } else { 1.0 }; look.k = k as f32; look.base = (top.0 / k).floor() as f32;
    Ok((l, look))
}
fn picture(p: &Path) -> Out<DynamicImage> {
    let mut r = ImageReader::open(p).map_err(broken)?.with_guessed_format().map_err(broken)?; let mut lim = Limits::default(); lim.max_image_width = Some(SIDE); lim.max_image_height = Some(SIDE); r.limits(lim); r.decode().map_err(broken)
}
/// Pictures saved in colour that hold only grey become grey, so they can be windowed.
fn flat(i: DynamicImage) -> (Frame, bool) {
    let (w, h) = (i.width(), i.height());
    if let DynamicImage::ImageLuma16(b) = i { return (Frame { w, h, ch: 1, v: b.into_raw().into_iter().map(f32::from).collect() }, true) }
    if let DynamicImage::ImageLuma8(b) = i { return (Frame { w, h, ch: 1, v: b.into_raw().into_iter().map(f32::from).collect() }, false) }
    let b = i.to_rgb8().into_raw(); let grey = b.as_chunks::<3>().0.iter().all(|p| p[0].abs_diff(p[1]).max(p[1].abs_diff(p[2])).max(p[0].abs_diff(p[2])) <= 10);
    (if grey { Frame { w, h, ch: 1, v: b.as_chunks::<3>().0.iter().map(|p| f32::from(p[1])).collect() } } else { Frame { w, h, ch: 3, v: b.into_iter().map(f32::from).collect() } }, false)
}
fn decode(o: &DefaultDicomObject, frame: u32) -> Out<Frame> {
    let d = o.decode_pixel_data_frame(frame).map_err(broken)?; let (w, h) = (d.columns(), d.rows());
    let v = if d.samples_per_pixel() == 1 && !matches!(d.photometric_interpretation(), PhotometricInterpretation::PaletteColor) { d.to_vec_frame::<f32>(0).map_err(broken)? } else { return Ok(flat(d.to_dynamic_image(0).map_err(broken)?).0) };
    if v.len() != w as usize * h as usize { return Err(broken("size")) } Ok(Frame { w, h, ch: 1, v })
}
fn shape(f: Frame, e: &Edit, most: u32) -> Out<(Frame, (u32, u32), bool)> {
    let mut f = f;
    if let Some([x, y, w, h]) = e.crop {
        if w < 16 || h < 16 || x.checked_add(w).is_none_or(|r| r > f.w) || y.checked_add(h).is_none_or(|b| b > f.h) { return Err("The part to keep lies outside the picture.".into()) }
        let mut v = Vec::with_capacity(w as usize * h as usize * f.ch); for r in y..y + h { let a = (r as usize * f.w as usize + x as usize) * f.ch; v.extend_from_slice(&f.v[a..a + w as usize * f.ch]) } f = Frame { w, h, ch: f.ch, v };
    }
    for _ in 0..e.turn % 4 { let (w, h, c) = (f.w as usize, f.h as usize, f.ch); let mut v = Vec::with_capacity(f.v.len()); for x in 0..w { for y in (0..h).rev() { let a = (y * w + x) * c; v.extend_from_slice(&f.v[a..a + c]) } } f = Frame { w: h as u32, h: w as u32, ch: c, v } }
    let was = (f.w, f.h); let long = f.w.max(f.h); if long <= most { return Ok((f, was, false)) }
    let to = |x: u32| ((f64::from(x) * f64::from(most) / f64::from(long)).round() as u32).max(1); Ok((shrink(&f, to(f.w), to(f.h)), was, true))
}
/// Every new point is the mean of the area it covers, so thin lines fade but do not vanish.
fn shrink(f: &Frame, w: u32, h: u32) -> Frame {
    let line = |src: &[f32], n: usize, step: usize, m: usize, out: &mut [f32], put: usize| { let r = n as f64 / m as f64; for i in 0..m { let (a, b) = (i as f64 * r, ((i + 1) as f64 * r).min(n as f64)); let (mut s, mut j) = (0.0, a.floor() as usize); while (j as f64) < b && j < n { let part = (b.min(j as f64 + 1.0) - a.max(j as f64)).max(0.0); s += part * f64::from(src[j * step]); j += 1 } out[i * put] = (s / (b - a)) as f32 } };
    let (sw, sh, w, h, c) = (f.w as usize, f.h as usize, w as usize, h as usize, f.ch); let (mut mid, mut v) = (vec![0f32; w * sh * c], vec![0f32; w * h * c]);
    for y in 0..sh { for k in 0..c { line(&f.v[y * sw * c + k..], sw, c, w, &mut mid[y * w * c + k..], c) } }
    for x in 0..w * c { line(&mid[x..], sh, w * c, h, &mut v[x..], w * c) }
    Frame { w: w as u32, h: h as u32, ch: c, v }
}
fn bytes(f: &Frame, win: (f64, f64), inv: bool) -> Vec<u8> { let (lo, k) = ((win.0 - win.1 / 2.0) as f32, 255.0 / win.1 as f32); f.v.iter().map(|v| { let b = ((v - lo) * k).round().clamp(0.0, 255.0) as u8; if inv { 255 - b } else { b } }).collect() }
fn colour(f: &Frame) -> ExtendedColorType { if f.ch == 1 { ExtendedColorType::L8 } else { ExtendedColorType::Rgb8 } }
/// 16-bit points as steps from their left neighbour, high bytes before low bytes, packed. Smooth pictures shrink to less than half this way.
fn deep(f: &Frame, look: &Look) -> Out<Vec<u8>> {
    let (w, v): (usize, Vec<u16>) = (f.w as usize, f.v.iter().map(|x| (x / look.k - look.base).round().clamp(0.0, 65_535.0) as u16).collect());
    let step: Vec<u16> = v.iter().enumerate().map(|(i, x)| x.wrapping_sub(if i % w > 0 { v[i - 1] } else if i >= w { v[i - w] } else { 0 })).collect();
    let mut z = GzEncoder::new(vec![], Compression::new(7)); z.write_all(&step.iter().map(|x| (x >> 8) as u8).collect::<Vec<_>>()).map_err(broken)?; z.write_all(&step.iter().map(|x| *x as u8).collect::<Vec<_>>()).map_err(broken)?; z.finish().map_err(broken)
}
/// A window that shows the middle 98 of every 100 points.
fn guess(f: &Frame) -> (f64, f64) { let mut s: Vec<f32> = f.v.iter().copied().step_by((f.v.len() / 60_000).max(1)).collect(); s.sort_by(f32::total_cmp); let at = |q: f64| f64::from(s[((s.len() - 1) as f64 * q) as usize]); let (a, b) = (at(0.01), at(0.99)); ((a + b) / 2.0, (b - a).max(1.0)) }

/// Width, height and channels of the first picture, its size before it was made smaller, and whether it was.
type First = (u32, u32, usize, (u32, u32), bool);
/// Reads everything in `from` and fills `to`. The answer describes the pictures; an error is a sentence for the reviewer.
pub fn prepare(from: &Path, to: &Path, edit: &Edit) -> Out<Value> {
    let mut files: Vec<PathBuf> = fs::read_dir(from).map_err(broken)?.filter_map(|e| e.ok().map(|e| e.path())).collect(); files.sort(); if files.is_empty() { return Err("There are no files.".into()) }
    let is_dicom = |p: &PathBuf| { let mut b = [0u8; 160]; fs::File::open(p).and_then(|mut f| std::io::Read::read(&mut f, &mut b)).is_ok_and(|n| kind(&b[..n]) == Some(Kind::Dicom)) }; let n = files.iter().filter(|p| is_dicom(p)).count();
    if n > 0 && n < files.len() { return Err("Upload DICOM files and pictures separately.".into()) }
    let (heads, mut look) = if n > 0 { dicom(&files)? } else { (files.iter().map(|p| Head { path: p.clone(), frames: 1, pos: None, inst: 0, size: (0, 0), series: String::new() }).collect(), Look { deep: false, base: 0.0, k: 1.0, win: None, inv: false, mm: None, detector: false, dz: None, fps: None, modality: String::new() }) };
    let total: usize = heads.iter().map(|h| h.frames as usize).sum(); if total > FRAMES { return Err(format!("A series can have up to {FRAMES} pictures.")) } let most = if total == 1 { FILM } else { STACK };
    fs::create_dir_all(to).map_err(broken)?; let (mut i, mut ext, mut first): (usize, &str, Option<First>) = (0, "", None);
    for h in &heads {
        let o = if n > 0 { Some(open_file(&h.path).map_err(broken)?) } else { None };
        for k in 0..h.frames {
            let raw = match &o { Some(o) => decode(o, k)?, None => { let (f, deep) = flat(picture(&h.path)?); if i == 0 { look.deep = deep } else if look.deep != deep { return Err("The pictures of one series need the same size and colours.".into()) } f } };
            let (f, was, less) = shape(raw, edit, most)?;
            match first { None => first = Some((f.w, f.h, f.ch, was, less)), Some(a) if (f.w, f.h, f.ch) != (a.0, a.1, a.2) => return Err("The pictures of one series need the same size and colours.".into()), _ => {} }
            if look.win.is_none() || f.ch == 3 { look.win = Some(if look.deep && f.ch == 1 { guess(&f) } else { (128.0, 256.0) }) } let win = look.win.unwrap_or((128.0, 256.0));
            let b = if look.deep && f.ch == 1 { ext = "gz"; deep(&f, &look)? } else {
                let raw: Vec<u8> = f.v.iter().map(|v| v.round().clamp(0.0, 255.0) as u8).collect(); let mut b = vec![];
                if ext != "jpg" { WebPEncoder::new_lossless(&mut b).encode(&raw, f.w, f.h, colour(&f)).map_err(broken)?; if ext.is_empty() { ext = if b.len() > 1_500_000 { "jpg" } else { "webp" } } }
                if ext == "jpg" { b.clear(); JpegEncoder::new_with_quality(&mut b, 92).encode(&raw, f.w, f.h, colour(&f)).map_err(broken)? } b
            };
            fs::write(to.join(format!("f{i}.{ext}")), b).map_err(broken)?;
            if i == total / 2 { let s = 480.0 / f64::from(f.w.max(f.h)); let t = if s < 1.0 { shrink(&f, ((f64::from(f.w) * s) as u32).max(1), ((f64::from(f.h) * s) as u32).max(1)) } else { f }; let mut b = vec![]; JpegEncoder::new_with_quality(&mut b, 82).encode(&bytes(&t, win, look.inv), t.w, t.h, colour(&t)).map_err(broken)?; fs::write(to.join("t.jpg"), b).map_err(broken)? }
            i += 1;
        }
    }
    let (w, h, ch, was, less) = first.ok_or("There are no files.")?; let (c, ww) = look.win.unwrap_or((128.0, 256.0));
    let mut m = json!({ "w": w, "h": h, "n": total, "ch": ch, "ext": ext, "base": look.base, "k": look.k, "win": { "c": c, "w": ww }, "inv": look.inv });
    if less { m["was"] = json!([was.0, was.1]) }
    if ext == "jpg" { m["lossy"] = json!(true) }
    if !look.modality.is_empty() { m["mod"] = json!(look.modality) }
    if let Some(mm) = look.mm { let s = f64::from(was.0) / f64::from(w); let mm = if edit.turn % 2 == 1 { [mm[1], mm[0]] } else { mm }; m["mm"] = json!([mm[0] * s, mm[1] * s]); if look.detector { m["detector"] = json!(true) } }
    if let Some(z) = look.dz { m["dz"] = json!(z) }
    if let Some(f) = look.fps { m["fps"] = json!(f) }
    Ok(m)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    fn dir() -> PathBuf { let d = std::env::temp_dir().join(format!("strata-convert-{}", uuid::Uuid::now_v7())); fs::create_dir_all(d.join("in")).unwrap(); d }
    /// A small DICOM file written by hand, so the test knows every byte in it.
    pub fn file(rows: u16, cols: u16, inst: u32, z: f64, px: &[i16]) -> Vec<u8> {
        let el = |g: u16, e: u16, vr: &str, v: &[u8]| { let mut v = v.to_vec(); if v.len() % 2 == 1 { v.push(if vr == "UI" { 0 } else { b' ' }) } let mut b = vec![]; b.extend(g.to_le_bytes()); b.extend(e.to_le_bytes()); b.extend(vr.as_bytes()); if vr == "OW" || vr == "OB" { b.extend([0, 0]); b.extend((v.len() as u32).to_le_bytes()) } else { b.extend((v.len() as u16).to_le_bytes()) } b.extend(v); b };
        let us = |v: u16| v.to_le_bytes().to_vec(); let mut meta = vec![]; meta.extend(el(2, 1, "OB", &[0, 1])); meta.extend(el(2, 2, "UI", b"1.2.840.10008.5.1.4.1.1.2")); meta.extend(el(2, 3, "UI", format!("1.2.3.{inst}").as_bytes())); meta.extend(el(2, 0x10, "UI", b"1.2.840.10008.1.2.1")); meta.extend(el(2, 0x12, "UI", b"1.2.3"));
        let mut b = vec![0u8; 128]; b.extend(b"DICM"); b.extend(el(2, 0, "UL", &(meta.len() as u32).to_le_bytes())); b.extend(meta);
        for x in [el(8, 0x16, "UI", b"1.2.840.10008.5.1.4.1.1.2"), el(8, 0x18, "UI", format!("1.2.3.{inst}").as_bytes()), el(8, 0x60, "CS", b"CT"), el(0x20, 0xe, "UI", b"1.2.3.9"), el(0x20, 0x13, "IS", inst.to_string().as_bytes()), el(0x20, 0x32, "DS", format!("0\\0\\{z}").as_bytes()), el(0x20, 0x37, "DS", b"1\\0\\0\\0\\1\\0"), el(0x28, 2, "US", &us(1)), el(0x28, 4, "CS", b"MONOCHROME2"), el(0x28, 0x10, "US", &us(rows)), el(0x28, 0x11, "US", &us(cols)), el(0x28, 0x30, "DS", b"0.5\\0.25"), el(0x28, 0x100, "US", &us(16)), el(0x28, 0x101, "US", &us(16)), el(0x28, 0x102, "US", &us(15)), el(0x28, 0x103, "US", &us(1)), el(0x28, 0x1050, "DS", b"40"), el(0x28, 0x1051, "DS", b"400"), el(0x28, 0x1052, "DS", b"-1024"), el(0x28, 0x1053, "DS", b"1"), el(0x7fe0, 0x10, "OW", &px.iter().flat_map(|p| p.to_le_bytes()).collect::<Vec<_>>())] { b.extend(x) } b
    }
    fn back(p: &Path, w: usize) -> Vec<u16> { let mut b = vec![]; flate2::read::GzDecoder::new(fs::File::open(p).unwrap()).read_to_end(&mut b).unwrap(); let n = b.len() / 2; let mut v: Vec<u16> = vec![0; n]; for i in 0..n { let s = u16::from(b[i]) << 8 | u16::from(b[n + i]); v[i] = s.wrapping_add(if i % w > 0 { v[i - 1] } else if i >= w { v[i - w] } else { 0 }) } v }

    #[test]
    fn a_ct_series_keeps_its_numbers_its_order_and_its_spacing() {
        let d = dir(); let slice = |k: i16| (0..32 * 20).map(|i| 1024 + k * 100 + i % 7).collect::<Vec<i16>>();
        // files arrive in the wrong order; their place in the body decides
        for (n, z) in [(0, 2.0), (1, 0.0), (2, 1.0)] { fs::write(d.join(format!("in/{n:05}")), file(20, 32, 9 - n, z, &slice(z as i16))).unwrap() }
        let m = prepare(&d.join("in"), &d.join("out"), &Edit::default()).unwrap(); assert_eq!((m["w"].as_u64(), m["h"].as_u64(), m["n"].as_u64(), m["ext"].as_str()), (Some(32), Some(20), Some(3), Some("gz"))); assert_eq!(m["mm"], json!([0.25, 0.5])); assert_eq!(m["dz"], json!(1.0)); assert_eq!(m["win"], json!({ "c": 40.0, "w": 400.0 })); assert_eq!(m["mod"], "CT");
        for k in 0..3 { let v = back(&d.join(format!("out/f{k}.gz")), 32); let hu = |i: usize| i32::from(v[i]) + m["base"].as_f64().unwrap() as i32; assert_eq!((hu(0), hu(6), hu(639)), (k * 100, k * 100 + 6, k * 100 + 639 % 7)) } assert!(d.join("out/t.jpg").is_file());
        let m = prepare(&d.join("in"), &d.join("cut"), &Edit { crop: Some([0, 0, 24, 16]), turn: 1 }).unwrap(); assert_eq!((m["w"].as_u64(), m["h"].as_u64(), &m["mm"]), (Some(16), Some(24), &json!([0.5, 0.25]))); assert!(prepare(&d.join("in"), &d.join("bad"), &Edit { crop: Some([20, 0, 24, 16]), turn: 0 }).is_err());
        fs::write(d.join("in/00003"), file(20, 30, 9, 3.0, &vec![0; 600])).unwrap(); assert!(prepare(&d.join("in"), &d.join("mixed"), &Edit::default()).unwrap_err().contains("one series")); fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn a_large_picture_is_made_smaller_and_says_so() {
        let d = dir(); image::GrayImage::from_fn(5000, 2500, |x, _| image::Luma([(x / 20) as u8])).save(d.join("in/00000.png")).unwrap();
        let m = prepare(&d.join("in"), &d.join("out"), &Edit::default()).unwrap(); assert_eq!((m["w"].as_u64(), m["h"].as_u64(), &m["was"], m["ch"].as_u64()), (Some(2560), Some(1280), &json!([5000, 2500]), Some(1)));
        let small = image::open(d.join(format!("out/f0.{}", m["ext"].as_str().unwrap()))).unwrap().to_luma8(); assert!((i32::from(small.get_pixel(1280, 600)[0]) - 125).abs() <= 2);
        fs::write(d.join("in/00000.png"), b"\x89PNG\r\n\x1a\nnot really").unwrap(); assert!(prepare(&d.join("in"), &d.join("bad"), &Edit::default()).unwrap_err().contains("damaged")); assert_eq!(kind(b"MZ\x90 a program"), None); fs::remove_dir_all(d).unwrap();
    }
}
