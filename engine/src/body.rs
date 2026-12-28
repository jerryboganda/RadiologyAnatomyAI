//! Draws the body. Some 3,900 structures live in 11 buffers; what differs per structure (shown, ghosted, chosen, moved,
//! tinted) is one texel, so peeling everything is a texture upload. Far-away structures use lighter copies.
use crate::{gl::*, math::*, scene::*};
use js_sys::{Float32Array, Uint8Array};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    type MultiDraw;
    #[wasm_bindgen(method, js_name = multiDrawElementsWEBGL)]
    fn draw(this: &MultiDraw, mode: u32, counts: &[i32], c0: u32, kind: u32, offsets: &[i32], o0: u32, n: i32);
}
struct Buffers { id: usize, vao: WebGlVertexArrayObject }
struct Canvas { w: i32, h: i32, samples: i32, smooth: Option<WebGlFramebuffer>, out: WebGlFramebuffer, colour: WebGlTexture, depth: WebGlTexture, rb: Vec<WebGlRenderbuffer> }
struct Programs { solid: Program, fx: Program, ghost: Program, behind: Program, id: Program, post: Program }
/// Shaders and buffers the driver has not touched yet. It compiles and copies on first use, which would otherwise land in the middle of a gesture.
enum Cold { Fx, Ghost, Behind, Id, Chunk(usize) }
#[derive(Default)]
struct Theme { a: [f32; 3], b: [f32; 3], accent: [f32; 3], ink: [f32; 3], sky: [f32; 3] }

#[wasm_bindgen]
pub struct Body {
    gl: Gl, p: Programs, s: Scene, theme: Theme, lo: [f32; 3],
    chunks: Vec<Buffers>, cold: Vec<Cold>, multi: Option<MultiDraw>, canvas: Option<Canvas>, pick_to: WebGlFramebuffer,
    looks: WebGlTexture, moves: WebGlTexture, tints: WebGlTexture, hover: Option<usize>, stale: bool,
    focus: f32, clip: Option<[f32; 4]>, shell: Vec<u32>, covered: bool,
    m: M4, triangles: f64, first: Vec<i32>, count: Vec<i32>,
}
const N: usize = 64 * 64;
#[wasm_bindgen]
impl Body {
    /// `nums` holds 10 numbers a structure (box, centre, peel) and `ints` 13 (band, system, region, variant, chunk, then first and count for each level).
    /// `shell` lists the chunks that are enough when the skin is whole: the skin itself, then what shows through it.
    #[wasm_bindgen(constructor)]
    pub fn new(gl: Gl, nums: &[f32], ints: &[i32], errors: &[f64], lo: &[f32], shell: Vec<u32>) -> Res<Body> {
        let n = nums.len() / 10;
        if n > N || ints.len() != n * 13 || errors.len() != LEVELS || lo.len() != 3 { return Err(fail("The list of structures does not fit the engine.")) }
        let v3 = |a: &[f32]| [a[0] as f64, a[1] as f64, a[2] as f64];
        let parts = nums.as_chunks::<10>().0.iter().zip(ints.as_chunks::<13>().0).map(|(f, i)| Part {
            min: v3(f), max: v3(&f[3..]), c: v3(&f[6..]), peel: f[9] as f64, band: i[0] as u8, sys: i[1] as u8, region: i[2], variant: i[3] != 0, chunk: i[4] as usize,
            level: std::array::from_fn(|k| Range { first: i[5 + k * 2] as u32, count: i[6 + k * 2] as u32 }),
        }).collect();
        let vs = include_str!("shaders/body.vert");
        let [solid, fx, ghost, behind, id, post] = Program::all(&gl, [
            (vs, include_str!("shaders/solid.frag"), ""), (vs, include_str!("shaders/solid.frag"), "#define FX"), (vs, include_str!("shaders/ghost.frag"), "#define FX"),
            (vs, include_str!("shaders/behind.frag"), ""), (vs, include_str!("shaders/id.frag"), ""), (FULL, include_str!("shaders/post.frag"), ""),
        ])?;
        let p = Programs { solid, fx, ghost, behind, id, post };
        let sheet = |inner, kind| -> Res<_> { let t = texture(&gl, Gl::TEXTURE_2D, false)?; image(&gl, inner, 64, 64, Gl::RGBA, kind, None)?; Ok(t) };
        let (looks, moves, tints) = (sheet(Gl::RGBA8, Gl::UNSIGNED_BYTE)?, sheet(Gl::RGBA32F, Gl::FLOAT)?, sheet(Gl::RGBA8, Gl::UNSIGNED_BYTE)?);
        let one = texture(&gl, Gl::TEXTURE_2D, false)?; image(&gl, Gl::RGBA8, 1, 1, Gl::RGBA, Gl::UNSIGNED_BYTE, None)?;
        let pick_to = target(&gl, &one)?; let d = ok(gl.create_renderbuffer())?;
        gl.bind_renderbuffer(Gl::RENDERBUFFER, Some(&d)); gl.renderbuffer_storage(Gl::RENDERBUFFER, Gl::DEPTH_COMPONENT24, 1, 1); gl.framebuffer_renderbuffer(Gl::FRAMEBUFFER, Gl::DEPTH_ATTACHMENT, Gl::RENDERBUFFER, Some(&d));
        gl.bind_framebuffer(Gl::FRAMEBUFFER, None);
        let multi = gl.get_extension("WEBGL_multi_draw")?.map(|x| x.unchecked_into());
        Ok(Body {
            p, s: Scene::new(parts, std::array::from_fn(|i| errors[i])), theme: Theme::default(), lo: [lo[0], lo[1], lo[2]], chunks: vec![], cold: vec![Cold::Id, Cold::Behind, Cold::Ghost, Cold::Fx], multi, canvas: None, pick_to,
            looks, moves, tints, hover: None, stale: true, focus: 0., clip: None, shell, covered: false, m: [0.; 16], triangles: 0., first: vec![], count: vec![], gl,
        })
    }
    /// Five colours in a row: the stage, its edge, the accent, the ink and the light from above.
    pub fn theme(&mut self, c: &[f32]) { let t = |i: usize| std::array::from_fn(|k| c.get(i * 3 + k).copied().unwrap_or(0.)); self.theme = Theme { a: t(0), b: t(1), accent: t(2), ink: t(3), sky: t(4) } }
    /// One RGBA colour a structure, 4,096 of them.
    pub fn paint(&self, rgba: &[u8]) -> Res { self.gl.bind_texture(Gl::TEXTURE_2D, Some(&self.tints)); image(&self.gl, Gl::RGBA8, 64, 64, Gl::RGBA, Gl::UNSIGNED_BYTE, Some(rgba)) }

    pub fn add(&mut self, chunk: usize, vertices: &Uint8Array, indices: &Uint8Array) -> Res {
        let gl = &self.gl; let vao = ok(gl.create_vertex_array())?; gl.bind_vertex_array(Some(&vao));
        for (to, d) in [(Gl::ARRAY_BUFFER, vertices), (Gl::ELEMENT_ARRAY_BUFFER, indices)] { let b = ok(gl.create_buffer())?; gl.bind_buffer(to, Some(&b)); gl.buffer_data_with_array_buffer_view(to, d, Gl::STATIC_DRAW) }
        gl.enable_vertex_attrib_array(0); gl.vertex_attrib_pointer_with_i32(0, 4, Gl::UNSIGNED_SHORT, true, 12, 0);
        gl.enable_vertex_attrib_array(1); gl.vertex_attrib_pointer_with_i32(1, 4, Gl::BYTE, true, 12, 8);
        gl.bind_vertex_array(None);
        self.chunks.push(Buffers { id: chunk, vao }); self.cold.insert(0, Cold::Chunk(self.chunks.len() - 1)); Ok(())
    }
    #[allow(clippy::too_many_arguments)] // one call from the screens, spelled out there by name
    pub fn view(&mut self, peel: f64, systems_off: u32, region: i32, xray: bool, variants: bool, explode: f64, selected: Vec<u32>, hidden: Vec<u32>, isolate: Vec<u32>, attachments: Vec<u32>, solid: Vec<u32>, instant: bool) {
        self.covered = peel < 0.02 && region < 0 && !xray && isolate.is_empty() && selected.is_empty() && systems_off >> SKIN & 1 == 0;
        self.s.set(&View { peel, systems_off, region, xray, variants, explode, hidden, isolate, selected, attachments, solid }, instant); self.stale = true;
    }
    /// True while something is still on its way.
    pub fn step(&mut self, dt: f64) -> bool { let m = self.s.step(dt); self.stale |= m; m }
    #[wasm_bindgen(getter)]
    pub fn moving(&self) -> bool { self.s.moving }
    #[wasm_bindgen(getter)]
    pub fn triangles(&self) -> f64 { self.triangles }
    pub fn hover(&mut self, id: i32) { self.hover = usize::try_from(id).ok(); self.stale = true }
    /// How far a structure has been moved from its place.
    pub fn moved(&self, id: usize) -> Vec<f64> { self.s.now.get(id).map_or(vec![0.; 3], |l| l.off.to_vec()) }
    /// The camera's matrix of the last picture.
    pub fn matrix(&self) -> Vec<f64> { self.m.to_vec() }

    /// `cam` is yaw, pitch, distance, target and the shift of the centre. `clip` is empty, or the plane that cuts the body.
    #[allow(clippy::too_many_arguments)]
    pub fn draw(&mut self, w: i32, h: i32, aspect: f64, cam: &[f64], focus: f32, clip: &[f32], samples: i32, shade: bool, slack: f64) -> Res {
        if self.gl.is_context_lost() || w < 2 || cam.len() != 8 { return Ok(()) }
        self.size(w, h, samples)?; self.aim(focus, clip); self.sheets()?;
        let shot = shoot(cam[0], cam[1], cam[2], [cam[3], cam[4], cam[5]], [cam[6], cam[7]], aspect); self.m = shot.m; self.triangles = 0.;
        let zoom = h as f64 / (2. * (FOV / 2.).tan()); let detail = Some(Detail { slack, scale: zoom });
        let gl = self.gl.clone(); let c = self.canvas.as_ref().unwrap();
        gl.bind_framebuffer(Gl::FRAMEBUFFER, c.smooth.as_ref().or(Some(&c.out))); gl.viewport(0, 0, w, h);
        let a = self.theme.a; gl.clear_color(a[0], a[1], a[2], 1.); gl.clear_depth(1.); gl.depth_mask(true); gl.color_mask(true, true, true, true); gl.clear(Gl::COLOR_BUFFER_BIT | Gl::DEPTH_BUFFER_BIT);
        gl.enable(Gl::DEPTH_TEST); gl.depth_func(Gl::LESS); gl.disable(Gl::BLEND); gl.disable(Gl::CULL_FACE);
        // the opaque skin hides everything else, so nothing under it is worth drawing
        let covered = self.covered && self.clip.is_none() && !self.s.moving && self.chunks.iter().any(|c| Some(&(c.id as u32)) == self.shell.first());
        self.pass(Pass::Solid, &shot, detail, covered);
        if !covered { self.pass(Pass::Dissolving, &shot, detail, false) }
        let mix = || { gl.enable(Gl::BLEND); gl.blend_func_separate(Gl::SRC_ALPHA, Gl::ONE_MINUS_SRC_ALPHA, Gl::ZERO, Gl::ONE) };
        if self.s.any(Pass::Behind) {
            mix(); gl.depth_func(Gl::GREATER); gl.depth_mask(false); self.pass(Pass::Behind, &shot, detail, false); gl.depth_func(Gl::LESS); gl.depth_mask(true); gl.disable(Gl::BLEND);
        }
        if self.s.any(Pass::Ghost) {
            gl.color_mask(false, false, false, false); self.pass(Pass::Ghost, &shot, detail, false);
            gl.color_mask(true, true, true, true); mix(); gl.depth_func(Gl::LEQUAL); self.pass(Pass::Ghost, &shot, detail, false); gl.disable(Gl::BLEND); gl.depth_func(Gl::LESS);
        }
        if !self.chunks.is_empty() { self.warm(&shot) }
        gl.bind_vertex_array(None);
        let c = self.canvas.as_ref().unwrap();
        if let Some(s) = &c.smooth { gl.bind_framebuffer(Gl::READ_FRAMEBUFFER, Some(s)); gl.bind_framebuffer(Gl::DRAW_FRAMEBUFFER, Some(&c.out)); gl.blit_framebuffer(0, 0, w, h, 0, 0, w, h, Gl::COLOR_BUFFER_BIT | Gl::DEPTH_BUFFER_BIT, Gl::NEAREST) }
        gl.bind_framebuffer(Gl::FRAMEBUFFER, None); gl.disable(Gl::DEPTH_TEST);
        let t = &self.theme;
        self.p.post.bind(&gl).textures(&[("uC", Gl::TEXTURE_2D, Some(&c.colour)), ("uD", Gl::TEXTURE_2D, Some(&c.depth))]).two("uPx", 1. / w as f32, 1. / h as f32).two("uNF", shot.near as f32, shot.far as f32)
            .three("uA", &t.a).three("uB", &t.b).three("uAccent", &t.accent).num("uAO", shade as u8 as f32).num("uRad", (0.011 * 2. * zoom) as f32).two("uFocusAt", 0.5 + cam[6] as f32 / 2., 0.56 + cam[7] as f32 / 2.);
        gl.draw_arrays(Gl::TRIANGLES, 0, 3); Ok(())
    }
    /// The structure under a point of the canvas, or -1.
    #[allow(clippy::too_many_arguments)]
    pub fn pick(&mut self, x: f64, y: f64, w: f64, h: f64, cam: &[f64], clip: &[f32]) -> Res<i32> {
        if self.chunks.is_empty() || self.gl.is_context_lost() || cam.len() != 8 { return Ok(-1) }
        self.aim(self.focus, clip); self.sheets()?; let gl = self.gl.clone();
        let shot = narrow(shoot(cam[0], cam[1], cam[2], [cam[3], cam[4], cam[5]], [cam[6], cam[7]], w / h), x, y, w, h);
        gl.bind_framebuffer(Gl::FRAMEBUFFER, Some(&self.pick_to)); gl.viewport(0, 0, 1, 1); gl.clear_color(0., 0., 0., 0.); gl.depth_mask(true); gl.clear(Gl::COLOR_BUFFER_BIT | Gl::DEPTH_BUFFER_BIT);
        gl.enable(Gl::DEPTH_TEST); gl.depth_func(Gl::LESS); gl.disable(Gl::BLEND);
        self.pass(Pass::Pick, &shot, None, false);
        let mut o = [0u8; 4]; gl.read_pixels_with_opt_u8_array(0, 0, 1, 1, Gl::RGBA, Gl::UNSIGNED_BYTE, Some(&mut o))?;
        gl.bind_framebuffer(Gl::FRAMEBUFFER, None); gl.bind_vertex_array(None);
        Ok(o[0] as i32 + o[1] as i32 * 256 - 1)
    }
}
impl Body {
    fn aim(&mut self, focus: f32, clip: &[f32]) { self.focus = focus; self.clip = clip.try_into().ok(); self.s.cut = self.clip.is_some() }
    /// Hand this moment's looks and moves to the graphics card, unless it has them.
    fn sheets(&mut self) -> Res {
        let gl = &self.gl;
        if self.stale {
            let (mut a, mut b) = (vec![0u8; N * 4], vec![0f32; N * 4]);
            for (i, l) in self.s.now.iter().enumerate() {
                a[i * 4..i * 4 + 4].copy_from_slice(&[(l.vis * 255.) as u8, (l.ghost * 255.) as u8, (l.sel * 255.) as u8, if self.hover == Some(i) { 255 } else { 0 }]);
                for k in 0..3 { b[i * 4 + k] = l.off[k] as f32 }
            }
            gl.bind_texture(Gl::TEXTURE_2D, Some(&self.looks)); image(gl, Gl::RGBA8, 64, 64, Gl::RGBA, Gl::UNSIGNED_BYTE, Some(&a))?;
            gl.bind_texture(Gl::TEXTURE_2D, Some(&self.moves));
            gl.tex_image_2d_with_i32_and_i32_and_i32_and_format_and_type_and_opt_array_buffer_view(Gl::TEXTURE_2D, 0, Gl::RGBA32F as i32, 64, 64, 0, Gl::RGBA, Gl::FLOAT, Some(&Float32Array::from(&b[..])))?;
            self.stale = false;
        }
        Ok(())
    }
    fn program(&self, pass: Pass) -> &Program { match pass { Pass::Solid => &self.p.solid, Pass::Dissolving => &self.p.fx, Pass::Behind => &self.p.behind, Pass::Ghost => &self.p.ghost, Pass::Pick => &self.p.id } }
    fn start(&self, pass: Pass, shot: &Shot) {
        let t = &self.theme; let b = self.program(pass).bind(&self.gl);
        b.textures(&[("uS", Gl::TEXTURE_2D, Some(&self.looks)), ("uO", Gl::TEXTURE_2D, Some(&self.moves)), ("uT", Gl::TEXTURE_2D, Some(&self.tints))])
            .matrix("uVP", &f32s(&shot.m)).three("uLo", &self.lo).three("uEye", &f32s(&shot.eye)).three("uAccent", &t.accent).three("uSky", &t.sky).three("uInk", &t.ink).num("uFocus", self.focus)
            .num("uClipOn", self.clip.is_some() as u8 as f32).four("uClip", &self.clip.unwrap_or_default());
    }
    fn pass(&mut self, pass: Pass, shot: &Shot, d: Option<Detail>, only_shell: bool) {
        if !self.s.any(pass) { return }
        self.start(pass, shot); let gl = &self.gl;
        for c in &self.chunks {
            if only_shell && !self.shell.contains(&(c.id as u32)) { continue }
            self.s.ranges(c.id, pass, shot, d, &mut self.first, &mut self.count);
            if self.first.is_empty() { continue }
            self.triangles += self.count.iter().map(|&n| n as f64 / 3.).sum::<f64>();
            gl.bind_vertex_array(Some(&c.vao));
            for f in &mut self.first { *f *= 4 }
            match &self.multi {
                Some(m) if self.first.len() > 1 => m.draw(Gl::TRIANGLES, &self.count, 0, Gl::UNSIGNED_INT, &self.first, 0, self.first.len() as i32),
                _ => for (&f, &n) in self.first.iter().zip(&self.count) { gl.draw_elements_with_i32(Gl::TRIANGLES, n, Gl::UNSIGNED_INT, f) },
            }
        }
    }
    /// Draw one unused shader or buffer with every write masked off, so its first real use is instant.
    fn warm(&mut self, shot: &Shot) {
        let Some(x) = self.cold.pop() else { return };
        let (pass, chunk) = match x { Cold::Fx => (Pass::Dissolving, 0), Cold::Ghost => (Pass::Ghost, 0), Cold::Behind => (Pass::Behind, 0), Cold::Id => (Pass::Pick, 0), Cold::Chunk(i) => (Pass::Dissolving, i) };
        let gl = &self.gl; let c = self.canvas.as_ref().unwrap();
        if pass == Pass::Pick { gl.bind_framebuffer(Gl::FRAMEBUFFER, Some(&self.pick_to)) }
        self.start(pass, shot); gl.color_mask(false, false, false, false); gl.depth_mask(false);
        gl.bind_vertex_array(Some(&self.chunks[chunk].vao)); gl.draw_elements_with_i32(Gl::TRIANGLES, 3, Gl::UNSIGNED_INT, 0);
        gl.color_mask(true, true, true, true); gl.depth_mask(true);
        if pass == Pass::Pick { gl.bind_framebuffer(Gl::FRAMEBUFFER, c.smooth.as_ref().or(Some(&c.out))) }
    }
    fn size(&mut self, w: i32, h: i32, samples: i32) -> Res {
        if self.canvas.as_ref().is_some_and(|c| c.w == w && c.h == h && c.samples == samples) { return Ok(()) }
        let gl = &self.gl;
        if let Some(c) = self.canvas.take() { for t in [&c.colour, &c.depth] { gl.delete_texture(Some(t)) } gl.delete_framebuffer(Some(&c.out)); gl.delete_framebuffer(c.smooth.as_ref()); for r in &c.rb { gl.delete_renderbuffer(Some(r)) } }
        let colour = texture(gl, Gl::TEXTURE_2D, true)?; image(gl, Gl::RGBA8, w as u32, h as u32, Gl::RGBA, Gl::UNSIGNED_BYTE, None)?;
        let depth = texture(gl, Gl::TEXTURE_2D, false)?; image(gl, Gl::DEPTH_COMPONENT24, w as u32, h as u32, Gl::DEPTH_COMPONENT, Gl::UNSIGNED_INT, None)?;
        let out = target(gl, &colour)?; gl.framebuffer_texture_2d(Gl::FRAMEBUFFER, Gl::DEPTH_ATTACHMENT, Gl::TEXTURE_2D, Some(&depth), 0);
        let n = samples.min(gl.get_parameter(Gl::MAX_SAMPLES)?.as_f64().unwrap_or(0.) as i32); let mut rb = vec![];
        let smooth = if n > 0 {
            let f = ok(gl.create_framebuffer())?; gl.bind_framebuffer(Gl::FRAMEBUFFER, Some(&f));
            for (at, fmt) in [(Gl::COLOR_ATTACHMENT0, Gl::RGBA8), (Gl::DEPTH_ATTACHMENT, Gl::DEPTH_COMPONENT24)] { let r = ok(gl.create_renderbuffer())?; gl.bind_renderbuffer(Gl::RENDERBUFFER, Some(&r)); gl.renderbuffer_storage_multisample(Gl::RENDERBUFFER, n, fmt, w, h); gl.framebuffer_renderbuffer(Gl::FRAMEBUFFER, at, Gl::RENDERBUFFER, Some(&r)); rb.push(r) }
            Some(f)
        } else { None };
        self.canvas = Some(Canvas { w, h, samples, smooth, out, colour, depth, rb }); Ok(())
    }
}
#[wasm_bindgen]
impl Body {
    /// True while there are still shaders or buffers to try out.
    #[wasm_bindgen(getter)]
    pub fn warming(&self) -> bool { !self.cold.is_empty() }
}
