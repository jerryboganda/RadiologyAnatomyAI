//! Small WebGL 2 helpers.
use std::collections::HashMap;
use wasm_bindgen::prelude::*;
pub use web_sys::{WebGl2RenderingContext as Gl, WebGlBuffer, WebGlFramebuffer, WebGlProgram, WebGlRenderbuffer, WebGlShader, WebGlTexture, WebGlUniformLocation, WebGlVertexArrayObject};

pub type Res<T = ()> = Result<T, JsValue>;
pub const FULL: &str = include_str!("shaders/full.vert");
pub fn fail(s: impl AsRef<str>) -> JsValue { js_sys::Error::new(s.as_ref()).into() }
pub fn ok<T>(x: Option<T>) -> Res<T> { x.ok_or_else(|| fail("The graphics card refused more memory.")) }

pub struct Program { p: WebGlProgram, u: HashMap<String, WebGlUniformLocation> }
impl Program {
    /// Compile several at once: asking for the first result only after all have been handed over lets the driver use every core.
    pub fn all<const N: usize>(gl: &Gl, src: [(&str, &str, &str); N]) -> Res<[Self; N]> {
        let started = src.map(|(vs, fs, defs)| Self::start(gl, vs, fs, defs)); let mut done = Vec::with_capacity(N);
        for p in started { done.push(Self::finish(gl, p?)?) }
        done.try_into().map_err(|_| fail("shader"))
    }
    fn start(gl: &Gl, vs: &str, fs: &str, defs: &str) -> Res<(WebGlProgram, [WebGlShader; 2])> {
        let p = ok(gl.create_program())?; let mut made = vec![];
        for (kind, src) in [(Gl::VERTEX_SHADER, vs), (Gl::FRAGMENT_SHADER, fs)] {
            let s = ok(gl.create_shader(kind))?;
            gl.shader_source(&s, &format!("#version 300 es\n{defs}\nprecision highp float; precision highp int; precision highp sampler3D; precision highp usampler3D;\n{src}"));
            gl.compile_shader(&s); gl.attach_shader(&p, &s); made.push(s);
        }
        gl.link_program(&p); Ok((p, made.try_into().map_err(|_| fail("shader"))?))
    }
    fn finish(gl: &Gl, (p, made): (WebGlProgram, [WebGlShader; 2])) -> Res<Self> {
        if !gl.get_program_parameter(&p, Gl::LINK_STATUS).is_truthy() && !gl.is_context_lost() { let log: Vec<_> = made.iter().filter_map(|s| gl.get_shader_info_log(s)).chain(gl.get_program_info_log(&p)).collect(); return Err(fail(format!("shader: {}", log.join(" ")))) }
        let mut u = HashMap::new();
        for i in 0..gl.get_program_parameter(&p, Gl::ACTIVE_UNIFORMS).as_f64().unwrap_or(0.) as u32 {
            if let Some(a) = gl.get_active_uniform(&p, i) { let n = a.name(); if let Some(l) = gl.get_uniform_location(&p, &n) { u.insert(n.replace("[0]", ""), l); } }
        }
        Ok(Self { p, u })
    }
    pub fn bind<'a>(&'a self, gl: &'a Gl) -> Bound<'a> { gl.use_program(Some(&self.p)); Bound { gl, p: self } }
}
/// A program in use. A name the shader does not have is skipped, which WebGL allows.
pub struct Bound<'a> { gl: &'a Gl, p: &'a Program }
impl Bound<'_> {
    fn at(&self, n: &str) -> Option<&WebGlUniformLocation> { self.p.u.get(n) }
    pub fn int(&self, n: &str, v: i32) -> &Self { self.gl.uniform1i(self.at(n), v); self }
    pub fn num(&self, n: &str, v: f32) -> &Self { self.gl.uniform1f(self.at(n), v); self }
    pub fn two(&self, n: &str, a: f32, b: f32) -> &Self { self.gl.uniform2f(self.at(n), a, b); self }
    pub fn three(&self, n: &str, v: &[f32]) -> &Self { self.gl.uniform3f(self.at(n), v[0], v[1], v[2]); self }
    pub fn four(&self, n: &str, v: &[f32]) -> &Self { self.gl.uniform4f(self.at(n), v[0], v[1], v[2], v[3]); self }
    pub fn matrix(&self, n: &str, v: &[f32; 16]) -> &Self { self.gl.uniform_matrix4fv_with_f32_array(self.at(n), false, v); self }
    pub fn textures(&self, l: &[(&str, u32, Option<&WebGlTexture>)]) -> &Self {
        for (i, &(n, target, t)) in l.iter().enumerate() { self.gl.active_texture(Gl::TEXTURE0 + i as u32); self.gl.bind_texture(target, t); self.int(n, i as i32); }
        self.gl.active_texture(Gl::TEXTURE0); self
    }
}
pub fn texture(gl: &Gl, target: u32, smooth: bool) -> Res<WebGlTexture> {
    let t = ok(gl.create_texture())?; gl.bind_texture(target, Some(&t));
    let f = if smooth { Gl::LINEAR } else { Gl::NEAREST } as i32;
    for (k, v) in [(Gl::TEXTURE_MIN_FILTER, f), (Gl::TEXTURE_MAG_FILTER, f), (Gl::TEXTURE_WRAP_S, Gl::CLAMP_TO_EDGE as i32), (Gl::TEXTURE_WRAP_T, Gl::CLAMP_TO_EDGE as i32), (Gl::TEXTURE_WRAP_R, Gl::CLAMP_TO_EDGE as i32)] {
        if k != Gl::TEXTURE_WRAP_R || target == Gl::TEXTURE_3D { gl.tex_parameteri(target, k, v) }
    }
    Ok(t)
}
pub fn image(gl: &Gl, inner: u32, w: u32, h: u32, format: u32, kind: u32, d: Option<&[u8]>) -> Res {
    gl.tex_image_2d_with_i32_and_i32_and_i32_and_format_and_type_and_opt_u8_array(Gl::TEXTURE_2D, 0, inner as i32, w as i32, h as i32, 0, format, kind, d)
}
/// A picture drawn off screen, to be used as a texture afterwards.
pub fn target(gl: &Gl, t: &WebGlTexture) -> Res<WebGlFramebuffer> {
    let f = ok(gl.create_framebuffer())?; gl.bind_framebuffer(Gl::FRAMEBUFFER, Some(&f));
    gl.framebuffer_texture_2d(Gl::FRAMEBUFFER, Gl::COLOR_ATTACHMENT0, Gl::TEXTURE_2D, Some(t), 0); Ok(f)
}
