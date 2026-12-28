/**
 * The block body: a CT scan sampled at 5 mm, drawn as cubes you can remove.
 * Faces are meshed per 16-cube chunk, so one dig rebuilds a few thousand faces and never the whole torso.
 */
import { clamp, run, Spring } from '../lib/motion'
import { onTheme, token } from '../lib/settings'
import { apply, dot, lookAt, type M4, mul, norm, perspective, program, type Program, type V3 } from './gl'

export type VoxelMeta = { dim: V3; mm: number; names: Record<string, string> }
export type VoxelHit = { cell: V3; label: number }
const C = 16, FACES: [V3, V3, V3][] = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]]
const VS = `layout(location=0) in uvec4 a; uniform mat4 M; uniform vec3 D; uniform sampler2D T; uniform float X; out vec3 c; out vec3 w; out vec2 q;
const vec3 N[6]=vec3[6](vec3(1,0,0),vec3(-1,0,0),vec3(0,1,0),vec3(0,-1,0),vec3(0,0,1),vec3(0,0,-1));
void main(){ uint f=a.w&7u, ao=(a.w>>3)&3u, k=a.w>>8; uint corner=(a.w>>5)&3u; vec3 p=vec3(a.xyz); w=p; q=vec2(corner==1u||corner==2u?1.:0.,corner>=2u?1.:0.);
 vec4 t=texelFetch(T,ivec2(int(k),0),0); vec3 n=N[f]; vec3 L=normalize(vec3(.35,-.75,.62)); float d=.5+.36*max(dot(n,L),0.)+.2*max(n.z,0.); d*=mix(.52,1.,float(ao)/3.); c=t.rgb*d; gl_Position=M*vec4(p-D*.5,1.); }`
const FS = `in vec3 c; in vec3 w; in vec2 q; uniform vec3 H; uniform vec3 A; uniform vec4 B; uniform float R; out vec4 o; void main(){ vec3 k=c; vec2 g=min(q,1.-q); float e=smoothstep(0.,.07,min(g.x,g.y)); k*=mix(.86,1.,e); if(R>=0.){ vec3 d=w-H; if(dot(d,d)<R*R) k=mix(k,A,.42); } o=vec4(pow(k,vec3(1./2.2)),1.); }`

type Chunk = { vao: WebGLVertexArrayObject; vb: WebGLBuffer; ib: WebGLBuffer; n: number; dirty: boolean; o: V3 }
export class VoxelEngine {
  canvas = document.createElement('canvas'); failed = ''
  dim: V3 = [1, 1, 1]; mm = 5; names: Record<string, string> = {}
  tool: 'dig' | 'cut' | 'look' = 'dig'; size = 2; hidden = new Set<number>(); cut = 0
  hover: VoxelHit | null = null
  onHover?: (h: VoxelHit | null, x: number, y: number) => void; onDig?: (removed: Map<number, number>) => void
  private gl!: WebGL2RenderingContext; private prog!: Program; private pal!: WebGLTexture; private chunks: Chunk[] = []; private cd: V3 = [0, 0, 0]
  lab: Uint8Array = new Uint8Array(0); orig: Uint8Array = new Uint8Array(0)
  private yaw = new Spring(-0.5, -0.5, 200, 30); private pit = new Spring(0.16, 0.16, 200, 30); private dist = new Spring(244, 244, 200, 30); private cutS = new Spring(0, 0, 260, 34)
  private ro?: ResizeObserver; private stop?: () => void; private off?: () => void; private W = 1; private H = 1; private VP: M4 = new Float32Array(16); private eye: V3 = [0, 0, 0]
  private strokes: { i: Uint32Array; v: Uint8Array }[] = []; private redoL: { i: Uint32Array; v: Uint8Array }[] = []; private now?: { i: number[]; v: number[] }

  attach(host: HTMLElement) {
    this.canvas.className = 'vox-canvas'; this.canvas.tabIndex = 0; this.canvas.setAttribute('role', 'application'); this.canvas.setAttribute('aria-label', 'Torso made of blocks. Drag to turn, press to dig, arrow keys turn, plus and minus zoom.'); host.prepend(this.canvas)
    const gl = this.canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' }); if (!gl) { this.failed = 'This browser has no WebGL 2, which the block body needs.'; return }
    this.gl = gl; this.prog = program(gl, VS, FS); this.pal = gl.createTexture()!; this.off = onTheme(() => this.palette()); this.input()
    this.ro = new ResizeObserver(() => { const d = Math.min(2, devicePixelRatio); this.W = host.clientWidth; this.H = host.clientHeight; this.canvas.width = Math.max(1, this.W * d); this.canvas.height = Math.max(1, this.H * d); this.touch() }); this.ro.observe(host)
  }
  destroy() { this.ro?.disconnect(); this.stop?.(); this.off?.(); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove() }
  use(meta: VoxelMeta, data: Uint8Array) {
    const gl = this.gl; this.dim = meta.dim; this.mm = meta.mm; this.names = meta.names; this.orig = data; this.lab = data.slice(); this.cut = 0
    this.cd = meta.dim.map((d) => Math.ceil(d / C)) as V3; this.chunks = []
    for (let z = 0; z < this.cd[2]; z++) for (let y = 0; y < this.cd[1]; y++) for (let x = 0; x < this.cd[0]; x++) {
      const vao = gl.createVertexArray()!, vb = gl.createBuffer()!, ib = gl.createBuffer()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 8, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib)
      this.chunks.push({ vao, vb, ib, n: 0, dirty: true, o: [x * C, y * C, z * C] })
    }
    gl.bindVertexArray(null); this.palette(); this.touch()
  }
  private kind(l: number) { const n = this.names[l] ?? ''; return l === 1 ? 'skin' : l === 2 ? 'nerve' : l === 3 ? 'muscle' : l === 4 ? 'bone' : l === 5 ? 'lung' : /artery|aorta|trunk|atrial|heart|atrium|ventricle/.test(n) ? (/heart|atrial/.test(n) ? 'deep' : 'artery') : /vena|vein/.test(n) ? 'vein' : /rib|vertebra|sternum|sacrum|hip|femur|humerus|scapula|clavicula|costal|skull/.test(n) ? 'bone' : /gluteus|autochthon|iliopsoas/.test(n) ? 'muscle' : /spinal/.test(n) ? 'nerve' : /lung|trachea/.test(n) ? 'lung' : 'organ' }
  private palette() {
    if (!this.gl) return
    const p = new Uint8Array(256 * 4), T: Record<string, V3> = {}
    for (const k of ['skin', 'nerve', 'muscle', 'bone', 'deep', 'artery', 'vein', 'organ']) T[k] = token(`--tissue-${k}`)
    T.lung = T.skin!.map((v, i) => clamp(v * [1.05, 0.8, 0.84][i]!)) as V3
    for (let l = 1; l < 256; l++) { let c = T[this.kind(l)] ?? T.organ!; if (this.kind(l) === 'organ') { const s = ((l * 47) % 13) / 13 - 0.5; c = [clamp(c[0] + s * 0.14), clamp(c[1] + s * 0.2), clamp(c[2] - s * 0.1)] } for (let i = 0; i < 3; i++) p[l * 4 + i] = Math.pow(c[i]!, 2.2) * 255; p[l * 4 + 3] = 255 }
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.pal); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, p); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); this.touch()
  }
  /** Label at a cell after peeling, cutting and digging; 0 is empty. */
  at(x: number, y: number, z: number) { const [X, Y, Z] = this.dim; if (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z || y < this.cut) return 0; const l = this.lab[x + X * (y + Y * z)]!; return l && this.hidden.has(l) ? 0 : l }
  private mesh(c: Chunk) {
    const gl = this.gl, v: number[] = [], ix: number[] = [], [ox, oy, oz] = c.o, [X, Y, Z] = this.dim
    for (let z = oz; z < Math.min(Z, oz + C); z++) for (let y = Math.max(oy, this.cut); y < Math.min(Y, oy + C); y++) for (let x = ox; x < Math.min(X, ox + C); x++) {
      const l = this.at(x, y, z); if (!l) continue
      for (let f = 0; f < 6; f++) {
        const [n, u, w] = FACES[f]!, nx = x + n[0], ny = y + n[1], nz = z + n[2]; if (this.at(nx, ny, nz)) continue
        const b = v.length / 4, s = f % 2 ? 0 : 1, ao: number[] = []
        for (let k = 0; k < 4; k++) {
          const cu = k === 1 || k === 2 ? 1 : 0, cw = k >= 2 ? 1 : 0, du = cu * 2 - 1, dw = cw * 2 - 1
          const a = this.at(nx + u[0] * du, ny + u[1] * du, nz + u[2] * du) ? 1 : 0, e = this.at(nx + w[0] * dw, ny + w[1] * dw, nz + w[2] * dw) ? 1 : 0, g = this.at(nx + u[0] * du + w[0] * dw, ny + u[1] * du + w[1] * dw, nz + u[2] * du + w[2] * dw) ? 1 : 0, o = a && e ? 0 : 3 - a - e - g; ao.push(o)
          const p = [x, y, z] as V3; for (let i = 0; i < 3; i++) p[i] = p[i]! + (n[i] ? s : 0) + u[i]! * cu + w[i]! * cw
          v.push(p[0], p[1], p[2], f | (o << 3) | (k << 5) | (l << 8))
        }
        // flip the diagonal where the corner shade would otherwise crease
        ao[0]! + ao[2]! > ao[1]! + ao[3]! ? ix.push(b, b + 1, b + 2, b, b + 2, b + 3) : ix.push(b + 1, b + 2, b + 3, b + 1, b + 3, b)
      }
    }
    gl.bindVertexArray(c.vao); gl.bindBuffer(gl.ARRAY_BUFFER, c.vb); gl.bufferData(gl.ARRAY_BUFFER, new Uint16Array(v), gl.DYNAMIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), gl.DYNAMIC_DRAW); gl.bindVertexArray(null); c.n = ix.length; c.dirty = false
  }
  private soil(x: number, y: number, z: number) { for (const dz of [-1, 1]) for (const dy of [-1, 1]) for (const dx of [-1, 1]) { const a = Math.floor((x + dx) / C), b = Math.floor((y + dy) / C), c = Math.floor((z + dz) / C); if (a < 0 || b < 0 || c < 0 || a >= this.cd[0] || b >= this.cd[1] || c >= this.cd[2]) continue; this.chunks[a + this.cd[0] * (b + this.cd[1] * c)]!.dirty = true } }
  private all() { for (const c of this.chunks) c.dirty = true; this.touch() }
  setHidden(s: Set<number>) { this.hidden = s; this.all() }
  setCut(v: number) { this.cutS.to = v; this.touch() }
  turn(y: number, p = 0) { this.yaw.to += y; this.pit.to = clamp(this.pit.to + p, -1.2, 1.2); this.touch() }
  zoom(k: number) { this.dist.to = clamp(this.dist.to * k, 60, 420); this.touch() }
  face(yaw: number, pit = 0.12) { const t = Math.PI * 2; this.yaw.to = yaw + Math.round((this.yaw.to - yaw) / t) * t; this.pit.to = pit; this.dist.to = 244; this.touch() }

  touch() { this.stop ??= run((dt) => { const m = [this.yaw, this.pit, this.dist, this.cutS].map((s) => s.step(dt)).some(Boolean), k = Math.round(this.cutS.x); if (k !== this.cut) { const a = Math.min(k, this.cut) - 1, b = Math.max(k, this.cut) + 1; this.cut = k; for (const c of this.chunks) if (c.o[1] <= b && c.o[1] + C >= a) c.dirty = true } this.draw(); if (m) return true; this.stop = undefined; return false }) }
  private draw() {
    const gl = this.gl; if (!gl || !this.chunks.length) return
    for (const c of this.chunks) if (c.dirty) this.mesh(c)
    const cy = Math.cos(this.yaw.x), sy = Math.sin(this.yaw.x), cp = Math.cos(this.pit.x), sp = Math.sin(this.pit.x), d = this.dist.x * Math.max(1, 0.86 / (this.W / this.H))
    this.eye = [sy * cp * d, -cy * cp * d, sp * d]; this.VP = mul(perspective(0.62, this.W / this.H, 8, 900), lookAt(this.eye, [0, 0, 0], [0, 0, 1]))
    gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST)
    const p = this.prog; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.M!, false, this.VP); gl.uniform3fv(p.u.D!, this.dim); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.pal); gl.uniform1i(p.u.T!, 0)
    const h = this.tool === 'dig' ? this.hover : null, a = token('--fluor'); gl.uniform1f(p.u.R!, h ? this.size + 0.35 : -1); gl.uniform3f(p.u.H!, (h?.cell[0] ?? 0) + 0.5, (h?.cell[1] ?? 0) + 0.5, (h?.cell[2] ?? 0) + 0.5); gl.uniform3f(p.u.A!, a[0], a[1], a[2])
    for (const c of this.chunks) if (c.n) { gl.bindVertexArray(c.vao); gl.drawElements(gl.TRIANGLES, c.n, gl.UNSIGNED_INT, 0) }
    gl.bindVertexArray(null)
  }
  /** Step through the grid from the eye until a filled cell is met. */
  pick(px: number, py: number): VoxelHit | null {
    const f = Math.tan(0.31), asp = this.W / this.H, z = norm(this.eye), x = norm([-z[1], z[0], 0]), y: V3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], u = ((px / this.W) * 2 - 1) * f * asp, v = (1 - (py / this.H) * 2) * f
    const dir = norm([x[0] * u + y[0] * v - z[0], x[1] * u + y[1] * v - z[1], x[2] * u + y[2] * v - z[2]]), o = this.eye.map((e, i) => e + this.dim[i]! / 2) as V3
    let t0 = 0, t1 = 1e9; for (let i = 0; i < 3; i++) { const a = -o[i]! / dir[i]!, b = (this.dim[i]! - o[i]!) / dir[i]!; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)) }
    if (t0 >= t1) return null
    const p = o.map((e, i) => e + dir[i]! * (t0 + 1e-3)) as V3, c = p.map(Math.floor) as V3, st = dir.map(Math.sign) as V3, dt = dir.map((d) => Math.abs(1 / d)) as V3, tm = p.map((e, i) => (st[i]! > 0 ? c[i]! + 1 - e : e - c[i]!) * dt[i]!) as V3
    for (let k = 0; k < 400; k++) { const l = this.at(c[0], c[1], c[2]); if (l) return { cell: [...c] as V3, label: l }; const i = tm[0] < tm[1] ? (tm[0] < tm[2] ? 0 : 2) : tm[1] < tm[2] ? 1 : 2; c[i] = c[i]! + st[i]!; tm[i] = tm[i]! + dt[i]!; if (c[i]! < 0 || c[i]! >= this.dim[i]!) return null }
    return null
  }
  dig(h: VoxelHit) {
    const r = this.size, [X, Y] = this.dim, out = new Map<number, number>(), s = this.now
    for (let z = -r; z <= r; z++) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      if (x * x + y * y + z * z > (r + 0.35) ** 2) continue
      const a = h.cell[0] + x, b = h.cell[1] + y, c = h.cell[2] + z, l = this.at(a, b, c); if (!l) continue
      const i = a + X * (b + Y * c); s?.i.push(i); s?.v.push(l); this.lab[i] = 0; out.set(l, (out.get(l) ?? 0) + 1); this.soil(a, b, c)
    }
    if (out.size) { this.onDig?.(out); this.touch() }
  }
  begin() { this.now = { i: [], v: [] } }
  end() { const n = this.now; this.now = undefined; if (n?.i.length) { this.strokes.push({ i: Uint32Array.from(n.i), v: Uint8Array.from(n.v) }); this.redoL = [] } }
  get undos() { return this.strokes.length } get redos() { return this.redoL.length }
  private put(s: { i: Uint32Array; v: Uint8Array }, back: boolean) { const [X, Y] = this.dim, out = new Map<number, number>(); s.i.forEach((i, k) => { this.lab[i] = back ? s.v[k]! : 0; out.set(s.v[k]!, (out.get(s.v[k]!) ?? 0) + (back ? -1 : 1)); this.soil(i % X, Math.floor(i / X) % Y, Math.floor(i / (X * Y))) }); this.onDig?.(out); this.touch() }
  undo() { const s = this.strokes.pop(); if (s) { this.redoL.push(s); this.put(s, true) } } redo() { const s = this.redoL.pop(); if (s) { this.strokes.push(s); this.put(s, false) } }
  reset() { this.lab = this.orig.slice(); this.strokes = []; this.redoL = []; this.cutS.to = 0; this.all() }

  private input() {
    const c = this.canvas, pts = new Map<number, { x: number; y: number }>(); let act: 'dig' | 'turn' | '' = '', gap = 0, lastDig = 0
    const rel = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    c.addEventListener('pointerdown', (e) => {
      const q = rel(e); pts.set(e.pointerId, q); c.setPointerCapture(e.pointerId)
      if (pts.size === 2) { if (act === 'dig') this.end(); act = 'turn'; const [a, b] = [...pts.values()]; gap = Math.hypot(a!.x - b!.x, a!.y - b!.y); return }
      const h = e.button === 0 && !e.shiftKey && this.tool === 'dig' ? this.pick(q.x, q.y) : null
      if (h) { act = 'dig'; this.begin(); this.hover = h; this.dig(h); lastDig = performance.now() } else act = 'turn'
    })
    c.addEventListener('pointermove', (e) => {
      const q = rel(e), o = pts.get(e.pointerId)
      if (!o) { if (e.pointerType !== 'mouse') return; const h = this.pick(q.x, q.y), was = this.hover; this.hover = h; if (h?.cell.join() !== was?.cell.join()) this.touch(); this.onHover?.(h, q.x, q.y); return }
      const dx = q.x - o.x, dy = q.y - o.y; pts.set(e.pointerId, q)
      if (pts.size === 2) { const [a, b] = [...pts.values()], g = Math.hypot(a!.x - b!.x, a!.y - b!.y); if (gap) this.zoom(gap / g); gap = g; this.turn(-dx * 0.004, dy * 0.003); return }
      if (act === 'dig') { const n = performance.now(); if (n - lastDig < 28) return; const h = this.pick(q.x, q.y); this.hover = h; this.onHover?.(h, q.x, q.y); if (h) { this.dig(h); lastDig = n } } else if (act === 'turn') this.turn(-dx * 0.008, dy * 0.006)
    })
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (act === 'dig' && !pts.size) this.end(); if (!pts.size) act = ''; if (e.pointerType !== 'mouse') { this.hover = null; this.onHover?.(null, 0, 0); this.touch() } }
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', () => { if (!pts.size && this.hover) { this.hover = null; this.onHover?.(null, 0, 0); this.touch() } })
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012))) }, { passive: false })
    c.addEventListener('keydown', (e) => { const k = e.key; if (k === 'ArrowLeft') this.turn(-0.2); else if (k === 'ArrowRight') this.turn(0.2); else if (k === 'ArrowUp') this.turn(0, 0.14); else if (k === 'ArrowDown') this.turn(0, -0.14); else if (k === '+' || k === '=') this.zoom(0.86); else if (k === '-') this.zoom(1.16); else if (k === 'Enter') { const h = this.pick(this.W / 2, this.H / 2); if (h) { this.begin(); this.dig(h); this.end() } } else return; e.preventDefault() })
  }
  /** Where a cell sits on screen, for the name that follows the pointer on touch. */
  screen(c: V3) { const q = apply(this.VP, c.map((v, i) => v + 0.5 - this.dim[i]! / 2) as V3); return { x: (q[0] / q[3] / 2 + 0.5) * this.W, y: (0.5 - q[1] / q[3] / 2) * this.H } }
  facing(n: V3) { return dot(norm(this.eye), n) > 0 }
}
export async function loadVoxels(signal: AbortSignal) {
  const get = async (u: string) => { const r = await fetch(u, { signal }); if (!r.ok) throw new Error(`Block body: ${r.status}`); return r }
  const meta = (await (await get('/data/voxel/torso.json')).json()) as VoxelMeta, r = await get('/data/voxel/torso.bin'), buf = new Uint8Array(await r.arrayBuffer())
  const n = meta.dim[0] * meta.dim[1] * meta.dim[2]
  // some servers unpack .gz on the way out; only unpack here when it is still packed
  const data = buf[0] === 0x1f && buf[1] === 0x8b ? new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : buf
  if (data.length !== n) throw new Error('The block body arrived incomplete.')
  // the scan runs back to front; half a turn about the long axis puts the belly first without mirroring anyone
  const [X, Y, Z] = meta.dim, out = new Uint8Array(n); for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, i++) out[X - 1 - x + X * (Y - 1 - y + Y * z)] = data[i]!
  return { meta, data: out }
}
