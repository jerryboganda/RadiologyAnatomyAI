/**
 * Viewer for single pictures and series: X-rays, mammograms, ultrasound clips and stacks without an outline volume.
 * Grey values keep their 16 bits up to the graphics card, so brightness and contrast lose nothing. When a picture is larger than the screen every pixel shows the mean of what it covers, so a thin line fades but does not vanish.
 */
import { angleOf, fileOf, type FilmMeta, inOval, lengthOf, middle, ovalOf, type P2, undelta, type Win } from '../lib/film'
import { clamp, run } from '../lib/motion'
import { onTheme, token } from '../lib/settings'

export type FilmTool = 'browse' | 'window' | 'pan' | 'length' | 'angle' | 'area'
export type Measure = { kind: 'length' | 'angle' | 'area'; f: number; p: P2[] }
export type Outline = { p: P2[]; f?: [number, number] | null; n?: string; lit?: boolean }
export type Spot = { f: number; x: number; y: number; ok?: boolean }
const NEED = { length: 2, angle: 3, area: 2 } as const
const measures = (t: FilmTool): t is Measure['kind'] => t in NEED

const VERT = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`
const FRAG = (deep: boolean) => `#version 300 es
precision highp float; precision highp int;
uniform ivec2 uSize; uniform vec2 uO, uU, uV, uPx, uWin, uVal; uniform vec3 uBg; uniform bool uInv; out vec4 o;
${deep ? 'uniform highp usampler2D uT; vec3 at(ivec2 p) { return vec3((float(texelFetch(uT, p, 0).r) + uVal.x) * uVal.y); }' : 'uniform highp sampler2D uT; vec3 at(ivec2 p) { return texelFetch(uT, p, 0).rgb * 255.; }'}
vec3 pick(vec2 c) {
  if (uPx.x <= 1. && uPx.y <= 1.) { vec2 q = c - .5, f = fract(q); ivec2 a = ivec2(floor(q)), m = uSize - 1; ivec2 l = clamp(a, ivec2(0), m), h = clamp(a + 1, ivec2(0), m); return mix(mix(at(l), at(ivec2(h.x, l.y)), f.x), mix(at(ivec2(l.x, h.y)), at(h), f.x), f.y); }
  vec2 w = max(uPx, vec2(1.)) * .5, a = c - w, b = c + w; ivec2 lo = max(ivec2(floor(a)), ivec2(0)), hi = min(ivec2(ceil(b)), uSize); vec3 s = vec3(0.); float n = 0.;
  for (int y = lo.y; y < hi.y; y++) { float v = min(b.y, float(y + 1)) - max(a.y, float(y)); for (int x = lo.x; x < hi.x; x++) { float k = v * (min(b.x, float(x + 1)) - max(a.x, float(x))); s += at(ivec2(x, y)) * k; n += k; } }
  return s / max(n, 1e-6);
}
void main() {
  vec2 c = uO + uU * gl_FragCoord.x + uV * gl_FragCoord.y;
  if (c.x < 0. || c.y < 0. || c.x >= float(uSize.x) || c.y >= float(uSize.y)) { o = vec4(uBg, 1.); return; }
  vec3 v = clamp((pick(c) - uWin.x) * uWin.y, 0., 1.); o = vec4(uInv ? 1. - v : v, 1.);
}`
type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }
type Frame = { tex?: WebGLTexture; deep?: Uint16Array; bmp?: ImageBitmap; used: number }
/** How much of a series stays decoded, in bytes. A phone has less to give. */
const ROOM = (matchMedia('(pointer: coarse)').matches ? 160 : 420) * 1e6

export class FilmEngine {
  readonly canvas = document.createElement('canvas')
  readonly over = document.createElement('canvas')
  failed = ''
  id = ''; meta?: FilmMeta
  f = 0; win: Win = { c: 128, w: 256 }; inv = false; turn = 0
  tool: FilmTool = 'browse'
  marks: Measure[] = []; spots: Spot[] = []; shapes: Outline[] = []
  /** Where the keyboard points, once it has been used. */
  aim?: P2
  /** Taps place a mark instead of doing nothing. */
  taps = false
  onTap?: (t: Spot) => void; onFrame?: () => void; onProbe?: (v?: { x: number; y: number; v: number[] }) => void; onWindow?: () => void; onMarks?: () => void; onLoad?: (have: number) => void; onDraw?: (dt: number) => void
  private gl!: WebGL2RenderingContext; private g2 = this.over.getContext('2d')!; private prog: { deep?: Prog; flat?: Prog } = {}
  private host?: HTMLElement; private ro = new ResizeObserver(() => { this.size() }); private w = 1; private h = 1; private dpr = 1
  private z = 1; private pan: P2 = [0, 0]; private dirty = false; private stop?: () => void; private off: () => void; private bg: [number, number, number] = [0, 0, 0]; private accent = '#fff'
  private frames = new Map<number, Frame>(); private wait = new Map<number, Promise<void>>(); private ac?: AbortController; private clock = 0; private cine = 0; private acc = 0
  private grid?: { f: number; at: (x: number, y: number) => number[] }; private gone = false; private half?: Measure

  constructor() {
    this.canvas.className = 'scan-canvas'; this.over.className = 'scan-over'; this.canvas.tabIndex = 0; this.canvas.setAttribute('role', 'application')
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' })
    this.off = onTheme(() => { this.theme(); this.touch() })
    if (!gl) { this.failed = 'This browser has no WebGL 2, so pictures cannot be drawn.'; return }
    this.gl = gl; this.theme(); this.input()
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault()); this.canvas.addEventListener('webglcontextrestored', () => { this.prog = {}; for (const f of this.frames.values()) f.tex = undefined; this.touch() })
  }
  private theme() { this.bg = token('--film'); this.accent = `rgb(${token('--fluor').map((v) => Math.round(v * 255)).join()})` }
  attach(h: HTMLElement) { this.host = h; h.prepend(this.canvas, this.over); this.ro.observe(h); this.size() }
  destroy() { this.gone = true; this.ac?.abort(); this.ro.disconnect(); this.off(); this.stop?.(); this.drop(); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove(); this.over.remove() }
  private size() { const r = this.host?.getBoundingClientRect(); if (!r?.width) return; this.w = r.width; this.h = r.height; this.dpr = Math.min(devicePixelRatio || 1, 2.5); for (const c of [this.canvas, this.over]) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr) } this.touch() }
  private drop() { for (const f of this.frames.values()) { if (f.tex) this.gl?.deleteTexture(f.tex); f.bmp?.close() } this.frames.clear(); this.wait.clear(); this.grid = undefined }

  /** Resolves when the first picture is ready. The rest of a series follows, nearest first. */
  async open(id: string, m: FilmMeta, o: { win?: Win | null; f?: number } = {}, on?: (x: number) => void) {
    this.ac?.abort(); this.ac = new AbortController(); this.drop(); this.id = id; this.meta = m; this.f = clamp(Math.round(o.f ?? (m.n - 1) / 2), 0, m.n - 1); this.win = { ...(o.win ?? m.win) }; this.inv = false; this.turn = 0; this.cine = 0
    this.marks = []; this.spots = []; this.shapes = []; this.aim = this.half = undefined; this.z = 1; this.pan = [0, 0]
    this.canvas.setAttribute('aria-label', m.n > 1 ? 'Series of pictures. Arrow up and down move through it, plus and minus change the size.' : 'Picture. Arrow keys move a pointer over it, plus and minus change the size.')
    await this.need(this.f, on); on?.(1); this.touch(); void this.rest(this.ac.signal)
  }
  private cost() { const m = this.meta!; return m.w * m.h * (m.ext === 'gz' ? 4 : 8) }
  private async rest(s: AbortSignal) {
    const m = this.meta!, most = Math.max(3, Math.floor(ROOM / this.cost())); let k = 0
    const next = () => { for (; k <= m.n; k++) for (const f of [this.f + k, this.f - k]) if (f >= 0 && f < m.n && !this.frames.has(f) && !this.wait.has(f)) return f; return -1 }
    const lane = async () => { for (let i = 0; i < most && !s.aborted; i++) { if (this.frames.size + this.wait.size >= most) return; const f = next(); if (f < 0) return; await this.need(f).catch(() => undefined) } }
    await Promise.all(Array.from({ length: 6 }, lane))
  }
  private need(f: number, on?: (x: number) => void): Promise<void> {
    const have = this.frames.get(f); if (have) { have.used = ++this.clock; return Promise.resolve() } const w = this.wait.get(f); if (w) return w
    const m = this.meta!, s = this.ac!.signal, p = (async () => {
      const r = await fetch(fileOf(this.id, m, f), { signal: s }); if (!r.ok || !r.body) throw new Error(`Picture: ${r.status}`)
      const all = +(r.headers.get('content-length') ?? 0); let n = 0; const count = new TransformStream<Uint8Array, Uint8Array>({ transform(c, q) { n += c.length; if (all) on?.(Math.min(0.97, n / all)); q.enqueue(c) } }), body = r.body.pipeThrough(count)
      const x: Frame = { used: ++this.clock }
      if (m.ext === 'gz') x.deep = undelta(new Uint8Array(await new Response(body.pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer()), m.w, m.h)
      else x.bmp = await createImageBitmap(await new Response(body).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
      if (s.aborted) { x.bmp?.close(); return } this.frames.set(f, x); this.trim(); this.onLoad?.(this.frames.size); if (f === this.f) this.touch()
    })().finally(() => { if (this.wait.get(f) === p) this.wait.delete(f) })
    this.wait.set(f, p); return p
  }
  private trim() { const most = Math.max(3, Math.floor(ROOM / this.cost())); while (this.frames.size > most) { let old = -1, u = Infinity; for (const [k, f] of this.frames) if (k !== this.f && f.used < u) { u = f.used; old = k } if (old < 0) return; const f = this.frames.get(old)!; if (f.tex) this.gl.deleteTexture(f.tex); f.bmp?.close(); this.frames.delete(old) } }

  // ---- what the controls do
  go(f: number) { const m = this.meta; if (!m) return; const n = clamp(Math.round(f), 0, m.n - 1); if (n === this.f) return; this.f = n; this.half = undefined; void this.need(n).catch(() => undefined); this.touch(); this.onFrame?.() }
  zoomBy(k: number, at?: P2) { const was = this.z; this.z = clamp(this.z * k, 0.5, 40); const f = this.z / was, x = (at?.[0] ?? this.w / 2) - this.w / 2, y = (at?.[1] ?? this.h / 2) - this.h / 2; this.pan = [x - (x - this.pan[0]) * f, y - (y - this.pan[1]) * f]; this.touch() }
  reset() { this.z = 1; this.pan = [0, 0]; this.turn = 0; this.touch() }
  rotate(n = 1) { this.turn = (this.turn + n + 4) % 4; this.pan = [0, 0]; this.touch() }
  get playing() { return this.cine > 0 }
  play(on: boolean) { this.cine = on && this.meta!.n > 1 ? (this.meta!.fps ?? 12) : 0; this.acc = 0; this.touch(); this.onFrame?.() }
  /** Brings a place in the picture to the middle, closer when it is small. */
  show(p: P2[], f?: [number, number] | null) { if (!p.length || !this.meta) return; if (f && (this.f < f[0] || this.f > f[1])) this.go((f[0] + f[1]) / 2); const c = middle(p), r = Math.max(...p.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1]))) * 2; this.z = clamp(Math.min(this.w, this.h) / Math.max(1, r * this.fit() * 3), 1, 6); this.pan = [0, 0]; const s = this.toScreen(c); this.pan = this.z > 1.05 ? [this.w / 2 - s[0], this.h / 2 - s[1]] : [0, 0]; if (this.z <= 1.05) this.z = 1; this.touch() }
  clear() { this.marks = []; this.half = undefined; this.touch(); this.onMarks?.() }
  undo() { if (this.half) this.half = undefined; else this.marks.pop(); this.touch(); this.onMarks?.() }
  /** Moves the keyboard's pointer by screen points. */
  nudge(dx: number, dy: number) { const m = this.meta; if (!m) return; const s = this.toScreen(this.aim ?? this.toImage([this.w / 2, this.h / 2])), p = this.toImage([clamp(s[0] + dx, 4, this.w - 4), clamp(s[1] + dy, 4, this.h - 4)]); this.aim = [clamp(p[0], 0, m.w - 0.01), clamp(p[1], 0, m.h - 0.01)]; if (this.half) this.half.p[this.half.p.length - 1] = this.aim; this.probe(this.aim); this.touch() }
  /** What a tap at the keyboard's pointer would do. */
  press() { if (this.meta) this.tap(this.aim ?? this.toImage([this.w / 2, this.h / 2])) }
  private tap(p: P2) {
    const m = this.meta!; if (p[0] < 0 || p[1] < 0 || p[0] >= m.w || p[1] >= m.h) return
    if (measures(this.tool)) { this.point(p); return }
    if (this.taps && this.tool === 'browse') this.onTap?.({ f: this.f, x: p[0], y: p[1] })
  }
  /** A measurement grows point by point, whether by dragging, tapping or from the keyboard. The last one follows the pointer. */
  private point(p: P2) { const k = this.tool as Measure['kind']; if (!this.half) this.half = { kind: k, f: this.f, p: [p, p] }; else { this.half.p[this.half.p.length - 1] = p; if (this.half.p.length >= NEED[k]) this.done(); else this.half.p.push(p) } this.touch() }
  private done() { const h = this.half!; this.half = undefined; const [a, b] = h.p; if (lengthOf(a!, b!) * this.scale() < 3 || (h.kind === 'angle' && lengthOf(b!, h.p[2]!) * this.scale() < 3)) { this.touch(); return } this.marks.push(h); this.onMarks?.(); this.touch() }
  drag() { this.half = undefined; this.touch() }

  // ---- where things are
  private asp() { const mm = this.meta?.mm; return mm ? mm[1] / mm[0] : 1 }
  private fit() { const m = this.meta!, a = this.asp(), [w, h] = this.turn % 2 ? [m.h * a, m.w] : [m.w, m.h * a]; return Math.min((this.w * 0.985) / w, (this.h * 0.985) / h) }
  /** Screen points per picture point. */
  private scale() { return this.fit() * this.z }
  toScreen(p: P2): P2 { const m = this.meta!, s = this.scale(); let x = p[0] - m.w / 2, y = (p[1] - m.h / 2) * this.asp(); for (let i = 0; i < this.turn; i++) [x, y] = [-y, x]; return [this.w / 2 + this.pan[0] + x * s, this.h / 2 + this.pan[1] + y * s] }
  toImage(p: P2): P2 { const m = this.meta!, s = this.scale(); let x = (p[0] - this.w / 2 - this.pan[0]) / s, y = (p[1] - this.h / 2 - this.pan[1]) / s; for (let i = 0; i < this.turn; i++) [x, y] = [y, -x]; return [x + m.w / 2, y / this.asp() + m.h / 2] }
  /** The value in the picture itself, whatever the window shows. */
  valueAt(x: number, y: number): number[] | undefined {
    const m = this.meta, f = this.frames.get(this.f); if (!m || !f || x < 0 || y < 0 || x >= m.w || y >= m.h) return
    if (this.grid?.f !== this.f) {
      const d = f.deep; if (d) this.grid = { f: this.f, at: (a, b) => [(d[a + b * m.w]! + m.base) * m.k] }
      else { const c = new OffscreenCanvas(m.w, m.h), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(f.bmp!, 0, 0); const b = g.getImageData(0, 0, m.w, m.h).data; this.grid = { f: this.f, at: (a, e) => { const i = 4 * (a + e * m.w); return m.ch === 1 ? [b[i]!] : [b[i]!, b[i + 1]!, b[i + 2]!] } } }
    }
    return this.grid!.at(Math.floor(x), Math.floor(y))
  }
  private probe(p: P2) { if (!this.onProbe) return; const v = this.valueAt(p[0], p[1]); this.onProbe(v && { x: Math.floor(p[0]), y: Math.floor(p[1]), v }) }

  // ---- drawing
  touch() { this.dirty = true; if (!this.stop && !this.failed) this.stop = run((dt) => this.tick(dt)) }
  private tick(dt: number) {
    if (!this.canvas.isConnected || this.gone) { this.stop = undefined; return false }
    if (this.cine) { this.acc += dt * this.cine; if (this.acc >= 1) { const m = this.meta!, n = Math.floor(this.acc), to = (this.f + n) % m.n; if (this.frames.has(to)) { this.acc -= n; this.f = to; this.frames.get(to)!.used = ++this.clock; this.dirty = true; this.onFrame?.() } else { this.acc = 1; void this.need(to).catch(() => undefined) } } }
    if (!this.dirty) { if (this.cine) return true; this.stop = undefined; return false }
    this.dirty = false; this.onDraw?.(dt); this.draw(); return true
  }
  private build(deep: boolean): Prog {
    const gl = this.gl, p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG(deep)]] as const) { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x) }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'shader')
    return { p, u: Object.fromEntries(['uSize', 'uO', 'uU', 'uV', 'uPx', 'uWin', 'uVal', 'uBg', 'uInv', 'uT'].map((n) => [n, gl.getUniformLocation(p, n)])) }
  }
  private upload(f: Frame) {
    const gl = this.gl, m = this.meta!, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    if (f.deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, m.w, m.h, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, f.deep); else { const k = m.ch === 1 ? gl.LUMINANCE : gl.RGB; gl.texImage2D(gl.TEXTURE_2D, 0, k, k, gl.UNSIGNED_BYTE, f.bmp!) }
    f.tex = t
  }
  private draw() {
    const gl = this.gl, m = this.meta, q = this.dpr, W = this.canvas.width, H = this.canvas.height; if (gl.isContextLost()) return
    gl.viewport(0, 0, W, H); const f = m && this.frames.get(this.f)
    // the picture before stays until the next one has arrived, so moving through a series does not flicker
    if (m && !f) { this.drawOver(); return }
    if (!m || !f) { gl.clearColor(...this.bg, 1); gl.clear(gl.COLOR_BUFFER_BIT); return }
    if (!f.tex) this.upload(f)
    const deep = m.ext === 'gz', { p, u } = (this.prog[deep ? 'deep' : 'flat'] ??= this.build(deep)), o = this.toImage([0, this.h]), a = this.toImage([1 / q, this.h]), b = this.toImage([0, this.h - 1 / q]), U: P2 = [a[0] - o[0], a[1] - o[1]], V: P2 = [b[0] - o[0], b[1] - o[1]]
    gl.useProgram(p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, f.tex!); gl.uniform1i(u.uT!, 0); gl.uniform2i(u.uSize!, m.w, m.h); gl.uniform2f(u.uO!, ...o); gl.uniform2f(u.uU!, ...U); gl.uniform2f(u.uV!, ...V); gl.uniform2f(u.uPx!, Math.abs(U[0]) + Math.abs(V[0]), Math.abs(U[1]) + Math.abs(V[1]))
    gl.uniform2f(u.uWin!, this.win.c - this.win.w / 2, 1 / Math.max(this.win.w, 1e-3)); gl.uniform2f(u.uVal!, m.base, m.k); gl.uniform3f(u.uBg!, ...this.bg); gl.uniform1i(u.uInv!, m.inv !== this.inv ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3); this.drawOver()
  }
  /** The words a measurement carries. */
  say(t: Measure): string {
    const m = this.meta!, mm = m.mm, [a, b, c] = t.p as [P2, P2, P2?], big = (v: number, u: string) => `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${u}`
    if (t.kind === 'length') return big(lengthOf(a, b, mm), mm ? 'mm' : 'points')
    if (t.kind === 'angle') return c ? `${angleOf(a, b, c, mm).toFixed(1)}°` : ''
    const v = ovalOf(a, b, mm), s = m.ch === 1 && t.f === this.f ? inOval(a, b, m.w, m.h, (x, y) => this.valueAt(x, y)?.[0] ?? 0) : undefined; return `${mm ? (v >= 100 ? `${(v / 100).toFixed(2)} cm²` : `${v.toFixed(1)} mm²`) : `${Math.round(v)} points²`}${s ? `, mean ${Math.round(s.mean)}${m.mod === 'CT' ? ' HU' : ''}, spread ${Math.round(s.sd)}` : ''}`
  }
  private drawOver() {
    const g = this.g2, q = this.dpr, m = this.meta!, font = getComputedStyle(document.body).fontFamily; g.setTransform(q, 0, 0, q, 0, 0); g.clearRect(0, 0, this.w, this.h); g.textBaseline = 'middle'; g.lineJoin = 'round'
    const line = (l: P2[], close: boolean, c: string, w: number) => { g.beginPath(); l.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); if (close) g.closePath(); g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = w + 2; g.stroke(); g.strokeStyle = c; g.lineWidth = w; g.stroke() }
    const tag = (s: string, x: number, y: number) => { g.font = `620 12px ${font}`; const w = g.measureText(s).width, a = clamp(x, w / 2 + 10, this.w - w / 2 - 10), b = clamp(y, 14, this.h - 14); g.fillStyle = this.accent; g.beginPath(); g.roundRect(a - w / 2 - 7, b - 10, w + 14, 20, 6); g.fill(); g.fillStyle = '#10160a'; g.textAlign = 'center'; g.fillText(s, a, b + 0.5) }
    const dot = (p: P2, r: number, c: string) => { g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = c; g.fill() }
    for (const s of this.shapes) { if (s.f && (this.f < s.f[0] || this.f > s.f[1])) continue; const l = s.p.map((p) => this.toScreen(p)); line(l, true, s.lit === false ? 'rgba(255,255,255,.8)' : this.accent, 2); if (s.n) { const top = l.reduce((a, b) => (b[1] < a[1] ? b : a)); tag(s.n, top[0], top[1] - 16) } }
    for (const s of this.spots) { if (s.f !== this.f) continue; const [x, y] = this.toScreen([s.x, s.y]), c = s.ok === undefined ? '#fff' : s.ok ? this.accent : '#ff7a66'; g.beginPath(); g.arc(x, y, 10, 0, 7); g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 4; g.stroke(); g.strokeStyle = c; g.lineWidth = 2; g.stroke(); dot([x, y], 1.8, c) }
    for (const t of [...this.marks, ...(this.half ? [this.half] : [])]) {
      if (t.f !== this.f) continue; const l = t.p.map((p) => this.toScreen(p))
      if (t.kind === 'area') { const [a, b] = t.p as [P2, P2], o = Array.from({ length: 72 }, (_, i): P2 => { const k = (i / 72) * 2 * Math.PI; return this.toScreen([(a[0] + b[0]) / 2 + (Math.abs(a[0] - b[0]) / 2) * Math.cos(k), (a[1] + b[1]) / 2 + (Math.abs(a[1] - b[1]) / 2) * Math.sin(k)]) }); line(o, true, this.accent, 1.6) } else line(l, false, this.accent, 1.6)
      for (const p of l) dot(p, 3.5, this.accent); const s = this.say(t); if (s) { const c = t.kind === 'angle' ? l[1]! : [(l[0]![0] + l[1]![0]) / 2, Math.min(l[0]![1], l[1]![1])] as P2; tag(s, c[0], c[1] - 18) }
    }
    if (this.aim && document.activeElement === this.canvas) { const [x, y] = this.toScreen(this.aim); for (const [c, w] of [['rgba(0,0,0,.6)', 3], ['#fff', 1.2]] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) { g.moveTo(x + a * 5, y + b * 5); g.lineTo(x + a * 15, y + b * 15) } g.stroke() } }
    if (m.mm) { const k = this.scale() / m.mm[0], mm = [1, 2, 5, 10, 20, 50, 100].find((x) => x * k > 46) ?? 100, x = this.w - 16 - mm * k, y = this.h - 14; if (mm * k < this.w * 0.6) { g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 3); g.lineTo(x, y); g.lineTo(x + mm * k, y); g.lineTo(x + mm * k, y - 3); g.stroke(); g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `600 11px ${font}`; g.textAlign = 'right'; g.fillText(mm < 10 ? `${mm} mm` : `${mm / 10} cm`, x - 6, y - 2) } }
  }

  private input() {
    const c = this.canvas, pts = new Map<number, P2>(); let from: P2 = [0, 0], moved = false, mode: FilmTool | 'series' | 'grip' = 'browse', pinch = 0, scroll = 0, grip: { t: Measure; i: number } | undefined
    const at = (e: PointerEvent | WheelEvent): P2 => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }, many = () => (this.meta?.n ?? 1) > 1
    const near = (p: P2) => { for (const t of this.marks) if (t.f === this.f) for (let i = 0; i < t.p.length; i++) { const s = this.toScreen(t.p[i]!); if (Math.hypot(s[0] - p[0], s[1] - p[1]) < 12) return { t, i } } }
    c.addEventListener('pointerdown', (e) => {
      if (!this.meta) return; const p = at(e); pts.set(e.pointerId, p); c.setPointerCapture(e.pointerId); this.aim = undefined
      if (pts.size === 2) { const [a, b] = [...pts.values()] as [P2, P2]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); moved = true; this.half = undefined; return }
      from = p; moved = false; mode = e.button === 2 ? 'window' : e.button === 1 ? 'pan' : this.tool === 'browse' ? (many() ? 'series' : 'pan') : this.tool
      if (measures(mode as FilmTool)) { grip = this.half ? undefined : near(p); if (grip) mode = 'grip'; else this.tap(this.toImage(p)) }
    })
    c.addEventListener('pointermove', (e) => {
      if (!this.meta) return; const p = at(e), o = pts.get(e.pointerId)
      if (!o) { if (e.pointerType === 'mouse') this.probe(this.toImage(p)); if (this.half) { this.half.p[this.half.p.length - 1] = this.toImage(p); this.touch() } return }
      if (!moved && Math.hypot(p[0] - from[0], p[1] - from[1]) < 4) return
      const dx = p[0] - o[0], dy = p[1] - o[1]; moved = true; pts.set(e.pointerId, p)
      if (pts.size === 2) { const [a, b] = [...pts.values()] as [P2, P2], d = Math.hypot(a[0] - b[0], a[1] - b[1]); this.pan = [this.pan[0] + dx / 2, this.pan[1] + dy / 2]; this.zoomBy(d / (pinch || d), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); pinch = d; return }
      if (mode === 'window') { const k = this.meta.win.w / 420; this.win = { c: this.win.c - dy * k, w: Math.max(k, this.win.w + dx * k * 1.6) }; this.onWindow?.(); this.touch() }
      else if (mode === 'pan') { this.pan = [this.pan[0] + dx, this.pan[1] + dy]; this.touch() }
      else if (mode === 'series') { scroll += dy; const t = clamp(this.h / this.meta.n, 3, 14), n = Math.trunc(scroll / t); if (n) { scroll -= n * t; this.go(this.f + n) } }
      else if (mode === 'grip' && grip) { grip.t.p[grip.i] = this.toImage(p); this.touch(); this.onMarks?.() }
      else if (this.half) { this.half.p[this.half.p.length - 1] = this.toImage(p); this.touch() }
    })
    const up = (e: PointerEvent) => {
      const had = pts.delete(e.pointerId); if (pts.size || !this.meta || !had) return; scroll = 0
      // a drag places the second point where it ends; without one the next tap does
      if (moved && this.half && measures(mode as FilmTool) && e.type === 'pointerup') { const h = this.half; if (h.p.length >= NEED[h.kind]) this.done(); else { h.p.push(h.p.at(-1)!); this.touch() } }
      else if (!moved && e.type === 'pointerup' && e.button === 0 && (mode === 'series' || mode === 'pan') && this.tool === 'browse') this.tap(this.toImage(at(e)))
      grip = undefined
    }
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', () => this.onProbe?.()); c.addEventListener('contextmenu', (e) => e.preventDefault()); c.addEventListener('blur', () => this.touch())
    c.addEventListener('wheel', (e) => {
      if (!this.meta) return; e.preventDefault(); const y = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY
      if (e.ctrlKey || e.metaKey || !many()) { this.zoomBy(Math.exp(-y * (e.ctrlKey ? 0.004 : 0.0016)), at(e)); return }
      scroll += y; const n = Math.trunc(scroll / 34); if (n) { scroll -= n * 34; this.go(this.f + clamp(n, -6, 6)) }
    }, { passive: false })
  }
}
