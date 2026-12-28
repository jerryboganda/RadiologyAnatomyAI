//! Draws a scan: flat slices, and a 3D pane made by walking rays through the volume.
use crate::{gl::*, volume::*};
use js_sys::Uint8Array;
use wasm_bindgen::prelude::*;

struct Data { v: Volume, image: WebGlTexture, second: Option<WebGlTexture>, labels: WebGlTexture, mask: WebGlTexture, zoom: [f32; 3], ct: bool }
struct Small { w: i32, h: i32, t: WebGlTexture, f: WebGlFramebuffer }
#[wasm_bindgen]
pub struct Scan { gl: Gl, slice: Program, ray: Program, blit: Program, palette: WebGlTexture, d: Option<Data>, small: Option<Small>, accent: [f32; 3], bg: [f32; 3], buf: Vec<u8> }
fn three(a: &[f32]) -> [f32; 3] { std::array::from_fn(|i| a.get(i).copied().unwrap_or(0.)) }
#[wasm_bindgen]
impl Scan {
    #[wasm_bindgen(constructor)]
    pub fn new(gl: Gl) -> Res<Scan> {
        let [slice, ray, blit] = Program::all(&gl, [(FULL, include_str!("shaders/slice.frag"), ""), (FULL, include_str!("shaders/ray.frag"), ""), (FULL, include_str!("shaders/blit.frag"), "")])?;
        Ok(Scan { slice, ray, blit, palette: texture(&gl, Gl::TEXTURE_2D, false)?, d: None, small: None, accent: [0.; 3], bg: [0.; 3], buf: vec![], gl })
    }
    pub fn theme(&mut self, accent: &[f32], bg: &[f32]) { self.accent = three(accent); self.bg = three(bg) }
    pub fn paint(&self, rgba: &[u8]) -> Res { self.gl.bind_texture(Gl::TEXTURE_2D, Some(&self.palette)); image(&self.gl, Gl::RGBA8, 256, 1, Gl::RGBA, Gl::UNSIGNED_BYTE, Some(rgba)) }
    /// A new study. `dim` in voxels, `zoom` in millimetres a voxel.
    pub fn open(&mut self, dim: &[u32], zoom: &[f32], ct: bool, vol: &Uint8Array, labels: &Uint8Array, second: Option<Uint8Array>) -> Res {
        let d = <[u32; 3]>::try_from(dim).map_err(|_| fail("The scan has no size."))?.map(|v| v as usize);
        let wrong = || fail("The scan arrived incomplete."); let v = Volume::new(d, labels.to_vec()).ok_or_else(wrong)?;
        if vol.length() != labels.length() || second.as_ref().is_some_and(|s| s.length() != vol.length()) { return Err(wrong()) }
        self.close(); let gl = &self.gl; gl.pixel_storei(Gl::UNPACK_ALIGNMENT, 1);
        let up = |inner: u32, smooth: bool, fmt: u32, d: [usize; 3], b: Option<&js_sys::Object>| -> Res<_> { let t = texture(gl, Gl::TEXTURE_3D, smooth)?; gl.tex_image_3d_with_opt_array_buffer_view(Gl::TEXTURE_3D, 0, inner as i32, d[0] as i32, d[1] as i32, d[2] as i32, 0, fmt, Gl::UNSIGNED_BYTE, b)?; Ok(t) };
        let image = up(Gl::R8, true, Gl::RED, d, Some(vol))?; let lab = up(Gl::R8UI, false, Gl::RED_INTEGER, d, Some(labels))?;
        let second = second.map(|s| up(Gl::R8, true, Gl::RED, d, Some(&s))).transpose()?; let mask = up(Gl::RG8, true, Gl::RG, v.mask_dim(), None)?;
        self.d = Some(Data { v, image, second, labels: lab, mask, zoom: three(zoom), ct }); Ok(())
    }
    /// New outlines on the same pictures. A case shows them only when looking for them is over.
    pub fn relabel(&mut self, labels: &Uint8Array) -> Res {
        let Some(d) = &mut self.d else { return Ok(()) }; let n = d.v.dim; let v = Volume::new(n, labels.to_vec()).ok_or_else(|| fail("The outlines arrived incomplete."))?;
        self.gl.bind_texture(Gl::TEXTURE_3D, Some(&d.labels)); self.gl.pixel_storei(Gl::UNPACK_ALIGNMENT, 1);
        self.gl.tex_sub_image_3d_with_opt_array_buffer_view(Gl::TEXTURE_3D, 0, 0, 0, 0, n[0] as i32, n[1] as i32, n[2] as i32, Gl::RED_INTEGER, Gl::UNSIGNED_BYTE, Some(labels))?; d.v = v; Ok(())
    }
    fn close(&mut self) { if let Some(d) = self.d.take() { for t in [Some(&d.image), d.second.as_ref(), Some(&d.labels), Some(&d.mask)] { self.gl.delete_texture(t) } } }
    /// Which labels the 3D pane shows (255) or not (0), and which one is chosen. Only what changed goes to the graphics card.
    pub fn show(&mut self, vis: &[u8], sel: u8, all: bool) -> Res {
        let (Some(d), Ok(vis)) = (&mut self.d, <&[u8; 256]>::try_from(vis)) else { return Ok(()) };
        let Some(b) = d.v.show(vis, sel, all) else { return Ok(()) };
        d.v.mask(b, &mut self.buf); let (o, s) = (b.min.map(|v| v as i32), b.size().map(|v| v as i32));
        self.gl.bind_texture(Gl::TEXTURE_3D, Some(&d.mask)); self.gl.pixel_storei(Gl::UNPACK_ALIGNMENT, 1);
        self.gl.tex_sub_image_3d_with_opt_u8_array(Gl::TEXTURE_3D, 0, o[0], o[1], o[2], s[0], s[1], s[2], Gl::RG, Gl::UNSIGNED_BYTE, Some(&self.buf))
    }
    pub fn clear(&self, w: i32, h: i32) { let (gl, b) = (&self.gl, self.bg); gl.bind_framebuffer(Gl::FRAMEBUFFER, None); gl.viewport(0, 0, w, h); gl.clear_color(b[0], b[1], b[2], 1.); gl.clear(Gl::COLOR_BUFFER_BIT) }
    /// `at` is the pane on the canvas; `corner`, `across` and `up` place it in the volume, in voxels. `slab` voxels on each side are looked through, by `mip`.
    #[allow(clippy::too_many_arguments)]
    pub fn plane(&self, at: &[i32], corner: &[f32], across: &[f32], up: &[f32], axis: i32, level: f32, width: f32, sel: i32, hover: i32, colours: f32, swipe: f32, soft: f32, slab: i32, mip: i32) {
        let (Some(d), [x, y, w, h]) = (&self.d, at) else { return }; let gl = &self.gl; gl.viewport(*x, *y, *w, *h);
        self.slice.bind(gl).textures(&[("uV", Gl::TEXTURE_3D, Some(&d.image)), ("uL", Gl::TEXTURE_3D, Some(&d.labels)), ("uPal", Gl::TEXTURE_2D, Some(&self.palette)), ("uV2", Gl::TEXTURE_3D, d.second.as_ref().or(Some(&d.image)))])
            .three("uDim", &d.v.dim.map(|v| v as f32)).three("uO", corner).three("uU", across).three("uW", up).two("uWin", level, width.max(1.)).int("uSel", sel).int("uHov", hover).int("uAx", axis).num("uAll", colours)
            .int("uTwo", (d.second.is_some() && swipe < 1.) as i32).num("uSwipe", swipe).num("uPxv", soft).int("uSlab", slab).int("uMip", mip).three("uAccent", &self.accent).three("uBg", &self.bg).num("uCT", d.ct as u8 as f32);
        gl.draw_arrays(Gl::TRIANGLES, 0, 3);
    }
    /// The 3D pane, drawn at `quality` times its size and stretched. `cut` below zero means whole.
    #[allow(clippy::too_many_arguments)]
    pub fn volume(&mut self, at: &[i32], quality: f64, steps: i32, yaw: f64, pitch: f64, closer: f64, level: f32, width: f32, organs: bool, cut: f32) -> Res {
        let (Some(d), &[x, y, w, h]) = (&self.d, at) else { return Ok(()) }; let gl = &self.gl;
        let (rw, rh) = (((w as f64 * quality).round() as i32).max(8), ((h as f64 * quality).round() as i32).max(8));
        if self.small.as_ref().is_none_or(|s| s.w != rw || s.h != rh) {
            if let Some(s) = self.small.take() { gl.delete_texture(Some(&s.t)); gl.delete_framebuffer(Some(&s.f)) }
            let t = texture(gl, Gl::TEXTURE_2D, true)?; image(gl, Gl::RGBA8, rw as u32, rh as u32, Gl::RGBA, Gl::UNSIGNED_BYTE, None)?; let f = target(gl, &t)?; self.small = Some(Small { w: rw, h: rh, t, f });
        }
        let small = self.small.as_ref().unwrap(); gl.bind_framebuffer(Gl::FRAMEBUFFER, Some(&small.f)); gl.viewport(0, 0, rw, rh);
        let r = (0..3).map(|i| (d.v.dim[i] as f64 * d.zoom[i] as f64).powi(2)).sum::<f64>().sqrt() / 2.; let far = r * 1.72 / closer; let (cy, sy, cp, sp) = (yaw.cos(), yaw.sin(), pitch.cos(), pitch.sin());
        // front view: the camera looks back from in front; x is mirrored so the patient's right is on the left
        let f = [-sy * cp, -cy * cp, -sp]; let v = |a: [f64; 3]| a.map(|x| x as f32); let (t, a) = (0.44, w as f64 / h as f64);
        self.ray.bind(gl).textures(&[("uV", Gl::TEXTURE_3D, Some(&d.image)), ("uL", Gl::TEXTURE_3D, Some(&d.labels)), ("uPal", Gl::TEXTURE_2D, Some(&self.palette)), ("uM", Gl::TEXTURE_3D, Some(&d.mask))])
            .three("uDim", &d.v.dim.map(|v| v as f32)).three("uZoom", &d.zoom).three("uEye", &v(f.map(|x| -x * far))).three("uF", &v(f)).three("uR", &v([-cy, sy, 0.])).three("uU2", &v([-sy * sp, -cy * sp, cp]))
            .two("uAsp", (t * a.max(1.)) as f32, (t / a.min(1.)) as f32).two("uWin", level, width).int("uMode", !organs as i32).int("uSteps", steps).num("uCutOn", (cut >= 0.) as u8 as f32).num("uCut", cut.max(0.)).num("uIso", if d.ct { 210. } else { 62. }).num("uCT", d.ct as u8 as f32)
            .three("uAccent", &self.accent).three("uBg", &self.bg).three("uBg2", &self.bg.map(|x| x + 0.05));
        gl.draw_arrays(Gl::TRIANGLES, 0, 3);
        gl.bind_framebuffer(Gl::FRAMEBUFFER, None); gl.viewport(x, y, w, h); self.blit.bind(gl).textures(&[("uT", Gl::TEXTURE_2D, Some(&small.t))]); gl.draw_arrays(Gl::TRIANGLES, 0, 3); Ok(())
    }
    /// Label, number of voxels, and where to point at it, for every label on a slice.
    pub fn spots(&self, u: usize, v: usize, w: usize, at: usize) -> Vec<f64> { self.d.as_ref().map_or(vec![], |d| d.v.spots(u, v, w, at).into_iter().flat_map(|s| [s.label as f64, s.count as f64, s.u, s.v]).collect()) }
}
