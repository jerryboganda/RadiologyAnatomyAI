//! Draws the body made of blocks. Faces are meshed per chunk, so one dig rebuilds a few thousand faces and never the whole torso.
use crate::{blocks::*, gl::*, math::*};
use wasm_bindgen::prelude::*;

struct Mesh { vao: WebGlVertexArrayObject, vb: WebGlBuffer, ib: WebGlBuffer, n: i32 }
#[wasm_bindgen]
pub struct Cubes { gl: Gl, p: Program, palette: WebGlTexture, b: Blocks, mesh: Vec<Mesh>, eye: V3, m: M4, v: Vec<u16>, ix: Vec<u32> }
const VIEW: f64 = 0.62;
fn flat(t: Tally) -> Vec<i32> { t.into_iter().flat_map(|(l, n)| [l as i32, n]).collect() }
#[wasm_bindgen]
impl Cubes {
    #[wasm_bindgen(constructor)]
    pub fn new(gl: Gl, dim: &[u32], labels: Vec<u8>) -> Res<Cubes> {
        let d = <[u32; 3]>::try_from(dim).map_err(|_| fail("The block body has no size."))?.map(|v| v as usize);
        let b = Blocks::new(d, labels).ok_or_else(|| fail("The block body arrived incomplete."))?;
        let [p] = Program::all(&gl, [(include_str!("shaders/blocks.vert"), include_str!("shaders/blocks.frag"), "")])?; let palette = texture(&gl, Gl::TEXTURE_2D, false)?;
        let mesh = b.stale.iter().map(|_| -> Res<Mesh> {
            let (vao, vb, ib) = (ok(gl.create_vertex_array())?, ok(gl.create_buffer())?, ok(gl.create_buffer())?);
            gl.bind_vertex_array(Some(&vao)); gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&vb)); gl.enable_vertex_attrib_array(0); gl.vertex_attrib_i_pointer_with_i32(0, 4, Gl::UNSIGNED_SHORT, 8, 0); gl.bind_buffer(Gl::ELEMENT_ARRAY_BUFFER, Some(&ib)); Ok(Mesh { vao, vb, ib, n: 0 })
        }).collect::<Res<_>>()?;
        gl.bind_vertex_array(None);
        Ok(Cubes { gl, p, palette, b, mesh, eye: [0.; 3], m: [0.; 16], v: vec![], ix: vec![] })
    }
    pub fn paint(&self, rgba: &[u8]) -> Res { self.gl.bind_texture(Gl::TEXTURE_2D, Some(&self.palette)); image(&self.gl, Gl::RGBA8, 256, 1, Gl::RGBA, Gl::UNSIGNED_BYTE, Some(rgba)) }
    /// `ball` is empty, or the centre and radius of the scoop to light up in `accent`.
    #[allow(clippy::too_many_arguments)]
    pub fn draw(&mut self, w: i32, h: i32, aspect: f64, yaw: f64, pitch: f64, dist: f64, ball: &[f32], accent: &[f32]) {
        let gl = &self.gl;
        for i in 0..self.mesh.len() { if self.b.stale[i] {
            self.b.mesh(i, &mut self.v, &mut self.ix); let c = &mut self.mesh[i]; c.n = self.ix.len() as i32;
            gl.bind_vertex_array(Some(&c.vao)); gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&c.vb)); gl.bind_buffer(Gl::ELEMENT_ARRAY_BUFFER, Some(&c.ib));
            gl.buffer_data_with_array_buffer_view(Gl::ARRAY_BUFFER, &js_sys::Uint16Array::from(&self.v[..]), Gl::DYNAMIC_DRAW); gl.buffer_data_with_array_buffer_view(Gl::ELEMENT_ARRAY_BUFFER, &js_sys::Uint32Array::from(&self.ix[..]), Gl::DYNAMIC_DRAW);
        } }
        let d = dist * (0.86 / aspect).max(1.);
        self.eye = [yaw.sin() * pitch.cos() * d, -yaw.cos() * pitch.cos() * d, pitch.sin() * d]; self.m = mul(&perspective(VIEW, aspect, 8., 900., 0., 0.), &look_at(self.eye, [0.; 3]));
        gl.viewport(0, 0, w, h); gl.clear_color(0., 0., 0., 0.); gl.clear(Gl::COLOR_BUFFER_BIT | Gl::DEPTH_BUFFER_BIT); gl.enable(Gl::DEPTH_TEST);
        let u = self.p.bind(gl); u.textures(&[("T", Gl::TEXTURE_2D, Some(&self.palette))]).matrix("M", &f32s(&self.m)).three("D", &self.b.dim.map(|v| v as f32)).three("A", accent);
        match ball { [x, y, z, r] => u.three("H", &[*x, *y, *z]).num("R", *r), _ => u.num("R", -1.) };
        for c in &self.mesh { if c.n > 0 { gl.bind_vertex_array(Some(&c.vao)); gl.draw_elements_with_i32(Gl::TRIANGLES, c.n, Gl::UNSIGNED_INT, 0) } }
        gl.bind_vertex_array(None);
    }
    /// x, y, z and label of the block under a point (0 to 1 across and down), or nothing.
    pub fn pick(&self, x: f64, y: f64, aspect: f64) -> Vec<i32> {
        let f = (VIEW / 2.).tan(); let z = norm(self.eye); let r = norm([-z[1], z[0], 0.]); let up = cross(z, r); let (u, v) = ((x * 2. - 1.) * f * aspect, (1. - y * 2.) * f);
        let dir = norm(std::array::from_fn(|i| r[i] * u + up[i] * v - z[i])); let from = std::array::from_fn(|i| self.eye[i] + self.b.dim[i] as f64 / 2.);
        self.b.pick(from, dir).map_or(vec![], |(c, l)| vec![c[0], c[1], c[2], l as i32])
    }
    /// Pairs of label and number of blocks taken away.
    pub fn dig(&mut self, x: i32, y: i32, z: i32, r: i32) -> Vec<i32> { flat(self.b.dig([x, y, z], r)) }
    pub fn begin(&mut self) { self.b.begin() }
    pub fn end(&mut self) { self.b.end() }
    pub fn undo(&mut self) -> Vec<i32> { flat(self.b.undo()) }
    pub fn redo(&mut self) -> Vec<i32> { flat(self.b.redo()) }
    #[wasm_bindgen(getter)]
    pub fn undos(&self) -> usize { self.b.undos() }
    #[wasm_bindgen(getter)]
    pub fn redos(&self) -> usize { self.b.redos() }
    pub fn hide(&mut self, labels: &[u8]) { self.b.hide(labels) }
    pub fn cut(&mut self, to: i32) { self.b.cut(to) }
    pub fn reset(&mut self) { self.b.reset() }
}
