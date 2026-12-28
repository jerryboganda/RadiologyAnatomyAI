/**
 * The body on screen: camera, touch and keys, colours and loading. What is drawn, and how, is decided by the Rust engine
 * (engine/src/scene.rs and body.rs). Screens talk to `AtlasView` only.
 */
import { B, boundsOf, REGIONS, type Structure, type Sys } from '../lib/body'
import { clamp, run, Spring } from '../lib/motion'
import { isReduced, onTheme, settings, token } from '../lib/settings'
import { Body, core } from './core'
import type { DecodeJob } from './decode.worker'
import { apply, cross, norm, type V3 } from './gl'

export type AtlasView = {
  /** 0 = skin on, 7 = skeleton only */
  peel: number
  systems: Record<string, boolean>
  region: string
  hidden: number[]
  isolate: number[]
  selected: number[]
  /** fade everything except the selection instead of removing it */
  xray: boolean
  mode: 'tissue' | 'action'
  attachments: number[]
  section: { axis: 'x' | 'y' | 'z'; at: number; flip: boolean } | null
  explode: number
  variants: boolean
  /** in x-ray, structures that stay solid in their own colours */
  solid: number[]
}
export const freshView = (): AtlasView => ({ peel: 2, systems: {}, region: 'all', hidden: [], isolate: [], selected: [], xray: false, mode: 'tissue', attachments: [], section: null, explode: 0, variants: false, solid: [] })

const TISSUE: Record<Sys, [number, number, number]> = {
  bone: [0.9, 0.85, 0.74], joint: [0.8, 0.84, 0.86], muscle: [0.62, 0.27, 0.225], fascia: [0.85, 0.82, 0.74], attachment: [0.8, 0.3, 0.25], artery: [0.8, 0.13, 0.12], vein: [0.2, 0.32, 0.62],
  heart: [0.68, 0.22, 0.2], lymph: [0.38, 0.62, 0.4], nerve: [0.93, 0.79, 0.35], brain: [0.86, 0.72, 0.68], sense: [0.88, 0.85, 0.8], respiratory: [0.85, 0.6, 0.58], digestive: [0.76, 0.48, 0.38], urinary: [0.62, 0.29, 0.24], genital: [0.79, 0.56, 0.5], endocrine: [0.81, 0.55, 0.33], skin: [0.85, 0.67, 0.55],
}
const NAMED: [RegExp, [number, number, number]][] = [
  [/lobe of (left|right) lung|^pleura/i, [0.86, 0.62, 0.62]], [/^trachea|bronchus|larynx|epiglottis/i, [0.85, 0.79, 0.74]], [/liver/i, [0.5, 0.2, 0.15]], [/gallbladder|bile duct/i, [0.42, 0.56, 0.26]], [/pancrea/i, [0.87, 0.69, 0.45]],
  [/stomach|duodenum/i, [0.83, 0.55, 0.47]], [/jejunum/i, [0.86, 0.6, 0.52]], [/colon|appendix/i, [0.74, 0.5, 0.4]], [/thyroid gland/i, [0.68, 0.28, 0.22]], [/suprarenal/i, [0.86, 0.68, 0.3]], [/cartilage|disc|meniscus|labrum/i, [0.72, 0.82, 0.86]], [/ligament|membrane|retinac|tendon|aponeur|tract$/i, [0.88, 0.86, 0.79]],
  [/prostate/i, [0.76, 0.5, 0.42]], [/bladder/i, [0.86, 0.7, 0.52]], [/ureter/i, [0.88, 0.76, 0.52]], [/omentum|fat pad/i, [0.9, 0.78, 0.46]], [/dura|falx|tentorium/i, [0.8, 0.8, 0.82]], [/ventricle$|aqueduct/i, [0.35, 0.58, 0.72]],
]
export const ACTIONS: { key: RegExp; label: string; token: string }[] = [
  { key: /^Flexion/, label: 'Flexion', token: '--c1' }, { key: /^Exten/, label: 'Extension', token: '--c2' }, { key: /^Abduct/, label: 'Abduction', token: '--c3' }, { key: /^Adduct/, label: 'Adduction', token: '--c4' }, { key: /rotat/i, label: 'Rotation', token: '--c5' },
]

/** Systems by number. The engine treats the first three in their own way. */
const SYS = ['attachment', 'bone', 'skin', 'muscle', 'fascia', 'joint', 'artery', 'vein', 'heart', 'lymph', 'nerve', 'brain', 'sense', 'respiratory', 'digestive', 'urinary', 'genital', 'endocrine'] satisfies Sys[] as Sys[]
/** Useful layers first, so there is something to turn after the first chunk. */
const ORDER = ['muscle', 'bone', 'organ', 'vessel', 'joint', 'nerve', 'skin', 'brain', 'fascia', 'lymph', 'attach']
const SKY: V3 = [0.78, 0.88, 1.05]
type Manifest = { lo: V3; chunks: Record<string, { vertices: number; indices: number }> }
type Light = { errors: number[]; chunks: Record<string, { indices: number; counts: number[][] }> }

export type Pick = { id: number; x: number; y: number }
export type Insets = { l: number; t: number; r: number; b: number }

export class Atlas {
  readonly canvas = document.createElement('canvas')
  view = freshView()
  onPick?: (id: number, e: PointerEvent, long: boolean) => void
  onHover?: (id: number, x: number, y: number) => void
  onFrame?: () => void
  onProgress?: (done: number, total: number, error?: string) => void
  onLost?: () => void
  /** smoothed cost of the last frames, used by the quality governor and the diagnostics panel */
  ms = 0; fps = 0; tris = 0; scale = 1
  failed = ''
  private gl!: WebGL2RenderingContext
  private core?: Body
  private c8 = new Uint8Array(4096 * 4)
  private dirty = true; private hoverId = -1
  private stop?: () => void
  private host?: HTMLElement; private ro = new ResizeObserver(() => { this.size(); this.touch() })
  private w = 1; private h = 1
  // camera
  yaw = new Spring(0.32, 0.32, 210, 27); pitch = new Spring(0.05, 0.05, 210, 27); dist = new Spring(3.1, 3.1, 150, 23)
  tx = new Spring(0, 0, 150, 23); ty = new Spring(0, 0, 150, 23); tz = new Spring(0.9, 0.9, 150, 23)
  private ix = new Spring(0, 0, 220, 30); private iy = new Spring(0, 0, 220, 30); private focus = new Spring(0, 0, 160, 26); private clipAt = new Spring(0, 0, 260, 32)
  private insets: Insets = { l: 0, t: 0, r: 0, b: 0 }
  private spin = 0
  private vp?: Float64Array
  private slowFrames = 0; private lastMove = 0
  /** The shortest frame this screen has managed: 16.7 ms at 60 Hz, 8.3 at 120. */
  private beat = 17
  locked = false

  constructor() {
    this.canvas.className = 'atlas-canvas'
    this.canvas.tabIndex = 0
    this.canvas.setAttribute('role', 'application')
    this.canvas.setAttribute('aria-label', 'Interactive 3D body. Arrow keys turn it, plus and minus zoom, Enter selects what is in the centre.')
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
    if (!gl) { this.failed = 'This browser has no WebGL 2, so the 3D body cannot be drawn.'; return }
    this.gl = gl
    this.input()
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.stop?.(); this.stop = undefined; this.core = undefined; this.onLost?.() })
    this.canvas.addEventListener('webglcontextrestored', () => void this.load().catch(() => this.onLost?.()))
    onTheme(() => { this.readTheme(); this.touch() })
  }

  private readTheme() { this.core?.theme(new Float32Array([...token('--stage-a'), ...token('--stage-b'), ...token('--fluor'), ...token('--ink'), ...SKY])) }

  /** Base colour per structure, nudged a little so neighbours stay apart. */
  private paint() {
    const act = ACTIONS.map((a) => ({ ...a, rgb: token(a.token) }))
    for (const s of B) {
      let c = TISSUE[s.sys]
      if (s.sys !== 'artery' && s.sys !== 'vein' && s.sys !== 'nerve' && s.sys !== 'muscle' && s.sys !== 'attachment') for (const [r, v] of NAMED) if (r.test(s.name)) { c = v; break }
      if (s.sys === 'muscle' && /tendon|tract|ligament|linea|tarsus|arch|ring/i.test(s.name)) c = [0.88, 0.86, 0.79]
      if (s.sys === 'nerve' && /eyeball|sclera|cornea|vitreous/i.test(s.name)) c = [0.93, 0.92, 0.89]
      if (s.sys === 'nerve' && /iris|retina|\blens\b|zonular/i.test(s.name)) c = [0.42, 0.34, 0.27]
      if (s.sys === 'attachment') c = s.kind.startsWith('o') ? [0.86, 0.26, 0.22] : [0.25, 0.45, 0.88]
      if (/pulmonary (artery|trunk)|artery of (left|right) lung|bifurcation of pulmonary/i.test(s.name)) c = [0.28, 0.4, 0.68]
      if (/pulmonary vein|vein of (left|right) lung/i.test(s.name)) c = [0.76, 0.2, 0.18]
      if (this.view.mode === 'action' && s.sys === 'muscle') { const a = act.find((x) => s.actions.some((m) => x.key.test(m))); c = a ? a.rgb : [0.55, 0.55, 0.57] }
      const r = ((Math.imul(s.i + 7, 2654435761) >>> 0) / 4294967296 - 0.5) * (s.sys === 'muscle' ? 0.3 : s.sys === 'brain' ? 0.16 : 0.05)
      const q = this.view.mode === 'action' && s.sys === 'muscle' ? 0.3 : 1
      for (let k = 0; k < 3; k++) this.c8[s.i * 4 + k] = clamp(c[k]! * (1 + r * q * (k === 0 ? 0.8 : 1.15))) * 255
    }
    this.core?.paint(this.c8)
  }

  /** Stream the geometry. */
  async load() {
    if (this.failed) return
    const get = async <T>(f: string) => { const r = await fetch(`/data/body/${f}.json`); if (!r.ok) throw new Error(`3D model: ${r.status}`); return r.json() as Promise<T> }
    const [man, light] = await Promise.all([get<Manifest>('manifest'), get<Light>('lod'), core()])
    const order = ORDER.filter((c) => man.chunks[c])
    this.core = this.build(man, light, order)
    this.readTheme(); this.paint(); this.set(this.view, true)
    let done = 0
    const jobs = order.map((ch) => ({ ch, base: new URL('/data/body/', location.href).href, ...man.chunks[ch]!, light: light.chunks[ch]!.indices }) satisfies DecodeJob)
    const pool = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1))
    await new Promise<void>((resolve, reject) => {
      for (let i = 0; i < pool; i++) {
        const w = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
        const next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else w.terminate() }
        w.onmessage = (e: MessageEvent<{ ch: string; vb: ArrayBuffer; ib: ArrayBuffer; error?: string }>) => {
          if (e.data.error) { this.onProgress?.(done, order.length, e.data.error); w.terminate(); reject(new Error(e.data.error)); return }
          this.core?.add(order.indexOf(e.data.ch), new Uint8Array(e.data.vb), new Uint8Array(e.data.ib)); this.touch(); done++; this.onProgress?.(done, order.length)
          if (done === order.length) { w.terminate(); resolve() } else next()
        }
        w.onerror = (e) => reject(new Error(e.message))
        next()
      }
    })
  }

  /** Everything the engine has to know about each structure, as plain numbers. */
  private build(man: Manifest, light: Light, order: string[]) {
    const nums = new Float32Array(B.length * 10), ints = new Int32Array(B.length * 13)
    for (const [ch, name] of order.entries()) {
      const list = B.filter((s) => s.ch === name).sort((a, b) => a.first - b.first), { counts } = light.chunks[name]!
      let at = man.chunks[name]!.indices // lighter copies follow the full one, level by level, in the same order
      for (const s of list) { nums.set([...s.bb, ...s.c, s.peel], s.i * 10); ints.set([s.band, SYS.indexOf(s.sys), REGIONS.findIndex((r) => r.id === s.reg), s.variant ? 1 : 0, ch, s.first, s.count], s.i * 13) }
      counts.forEach((c, k) => list.forEach((s, j) => { ints.set([at, c[j]!], s.i * 13 + 7 + k * 2); at += c[j]! }))
    }
    return new Body(this.gl, nums, ints, new Float64Array([0, ...light.errors]), new Float32Array(man.lo), new Uint32Array(['skin', 'nerve'].map((c) => order.indexOf(c))))
  }

  attach(host: HTMLElement) { this.host = host; host.prepend(this.canvas); this.ro.disconnect(); this.ro.observe(host); this.size(); this.touch() }
  private size() { const r = this.host?.getBoundingClientRect(); if (!r || !r.width) return; const first = this.w <= 1, turned = this.w / this.h > 1 !== r.width / r.height > 1; this.w = r.width; this.h = r.height; this.fit(); this.aim(); if (first) { this.ix.jump(this.ix.to); this.iy.jump(this.iy.to) } if (first || turned) this.frame(...this.last) }
  private fit() { const d = Math.min(devicePixelRatio || 1, 2) * this.scale, W = Math.max(1, Math.round(this.w * d)), H = Math.max(1, Math.round(this.h * d)); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H } }
  setInsets(i: Partial<Insets>) { Object.assign(this.insets, i); this.aim(); this.touch() }
  private aim() { const { l, r, t, b } = this.insets; this.ix.to = (l - r) / Math.max(1, this.w); this.iy.to = (b - t) / Math.max(1, this.h) }

  touch() { this.dirty = true; if (!this.stop && !this.failed) this.stop = run((dt, now) => this.tick(dt, now)) }

  /** Tell the engine what to show; it glides there. */
  set(v: AtlasView, instant = false) {
    const repaint = v.mode !== this.view.mode, l = (x: number[]) => new Uint32Array(x)
    this.view = v
    if (repaint) this.paint()
    this.focus.to = v.selected.length && !v.xray ? 0.55 : 0
    if (v.section) this.clipAt.to = v.section.at
    const off = SYS.reduce((m, s, i) => (v.systems[s] === false ? m | (1 << i) : m), 0)
    this.core?.view(v.peel, off, v.region === 'all' ? -1 : REGIONS.findIndex((r) => r.id === v.region), v.xray, v.variants, v.explode, l(v.selected), l(v.hidden), l(v.isolate), l(v.attachments), l(v.solid), instant || isReduced())
    this.touch()
  }

  /** kept so a view framed before the canvas had a size, or before a rotation, can be framed again */
  private last: [number[], { yaw?: number; pitch?: number; pad?: number; min?: number; instant?: boolean }] = [[], {}]
  /** Everything needed for the camera to look at a set of structures from a sensible side. */
  frame(ids: number[], opt: { yaw?: number; pitch?: number; pad?: number; min?: number; instant?: boolean } = {}) {
    this.last = [ids, opt]
    const b = ids.length ? boundsOf(ids) : ([-0.42, -0.2, 0, 0.42, 0.2, 1.76] as Structure['bb'])
    const c: V3 = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]
    const fw = Math.max(0.3, 1 - (this.insets.l + this.insets.r) / this.w), fh = Math.max(0.3, 1 - (this.insets.t + this.insets.b) / this.h)
    const m = opt.min ?? 0, hx = Math.max(m, Math.hypot(b[3] - b[0], b[4] - b[1]) / 2), hz = Math.max(m, (b[5] - b[2]) / 2), t = Math.tan(FOV / 2) // `min` keeps enough of the body around a tiny structure to place it
    const d = Math.max(hz / (t * fh), hx / (t * fw * (this.w / this.h))) * (opt.pad ?? 1.45) + hx * 0.6
    if (opt.yaw !== undefined) this.yaw.to = near(this.yaw.x, opt.yaw)
    else if (ids.length) { const y = c[1] > 0.035 && Math.abs(c[0]) < 0.16 ? Math.PI : 0; const side = clamp(c[0] / 0.2, -1, 1) * 0.7; this.yaw.to = near(this.yaw.x, y === 0 ? side : Math.PI - side) }
    this.pitch.to = opt.pitch ?? (ids.length ? 0.12 : 0.04)
    this.dist.to = clamp(d, 0.09, 13); this.tx.to = c[0]; this.ty.to = c[1]; this.tz.to = c[2]; this.spin = 0
    if (opt.instant) for (const s of this.cam()) s.jump(s.to)
    this.touch()
  }
  turn(yaw: number, pitch = 0.04) { this.yaw.to = near(this.yaw.x, yaw); this.pitch.to = pitch; this.spin = 0; this.touch() }
  zoom(k: number) { this.dist.to = clamp(this.dist.to * k, 0.09, 5); this.touch() }
  setSpin(v: number) { this.spin = isReduced() ? 0 : v; this.touch() }
  private cam() { return [this.yaw, this.pitch, this.dist, this.tx, this.ty, this.tz] }
  private shot() { return new Float64Array([...this.cam(), this.ix, this.iy].map((s) => s.x)) }
  private clip() { const v = this.view.section; if (!v) return new Float32Array(0); const s = v.flip ? -1 : 1; return new Float32Array([v.axis === 'x' ? s : 0, v.axis === 'y' ? s : 0, v.axis === 'z' ? s : 0, -s * this.clipAt.x]) }

  /** Screen position of a structure's centre, for labels. */
  project(id: number) {
    if (!this.core) return { x: 0, y: 0, on: false }
    const s = B[id]!, o = this.core.moved(id), q = apply((this.vp ??= this.core.matrix()), [s.c[0] + o[0]!, s.c[1] + o[1]!, s.c[2] + o[2]!])
    return { x: (q[0] / q[3] * 0.5 + 0.5) * this.w, y: (0.5 - q[1] / q[3] * 0.5) * this.h, on: q[3] > 0 && Math.abs(q[0]) < q[3] && Math.abs(q[1]) < q[3] }
  }

  private tick(dt: number, now: number) {
    if (!this.canvas.isConnected || document.hidden) { this.stop = undefined; return false }
    let live = this.dirty
    this.dirty = false
    if (this.spin && !this.locked) { this.yaw.to += this.spin * dt; live = true }
    for (const s of [...this.cam(), this.ix, this.iy, this.focus, this.clipAt]) if (s.step(dt)) live = true
    if (this.core?.step(dt)) live = true
    if (!live) { if (this.scale < 1 && now - this.lastMove > 160) { this.scale = 1; this.fit(); this.draw(); return true } if (now - this.lastMove > 400) { this.stop = undefined; return false } return true }
    this.lastMove = now
    this.govern(dt)
    this.draw()
    this.onFrame?.()
    return true
  }

  /** Drop resolution, then the soft shadows, only while frames are late; go back to full detail at rest. */
  private govern(dt: number) {
    const ms = dt * 1000
    this.ms += (ms - this.ms) * 0.08; this.fps = 1000 / Math.max(1, this.ms)
    if (ms > 3.5) this.beat = Math.min(this.beat, ms) + 0.004 // drifts up again when the window moves to a slower screen
    if (settings.detail === 'high') { if (this.scale !== 1) { this.scale = 1; this.fit() } return }
    if (settings.detail === 'low') { if (this.scale !== 0.7) { this.scale = 0.7; this.fit() } return }
    this.slowFrames = ms > Math.max(9.5, this.beat * 1.4) ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 1)
    // below 60 a second sharpness has to give; between 60 and what the screen could do, only a little of it
    const floor = ms > 19.5 ? 0.55 : 0.75
    if (this.slowFrames > 7 && this.scale > floor) { this.scale = Math.max(floor, this.scale - 0.15); this.slowFrames = 0; this.fit() }
  }

  draw() {
    const c = this.core, low = settings.detail === 'low'
    if (!c) return
    c.draw(this.canvas.width, this.canvas.height, this.w / this.h, this.shot(), this.focus.x, this.clip(), low ? 0 : this.scale < 1 ? 2 : 4, !low && this.scale >= 0.6, settings.detail === 'high' ? 0.3 : low || this.scale < 1 ? 1 : 0.5)
    this.vp = undefined; this.tris = c.triangles
    if (c.warming) this.touch()
  }

  /** Structure under a canvas point, or -1. */
  pick(x: number, y: number) { return this.core?.pick(x, y, this.w, this.h, this.shot(), this.clip()) ?? -1 }
  hover(id: number) { if (id === this.hoverId) return; this.hoverId = id; this.core?.hover(id); this.touch() }

  private input() {
    const c = this.canvas, pts = new Map<number, { x: number; y: number }>()
    let down: { x: number; y: number; t: number; moved: boolean; id: number } | null = null, pinch = 0, long = 0, hoverT = 0
    const at = (e: PointerEvent | WheelEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    const pan = (dx: number, dy: number) => {
      const k = (this.dist.x * Math.tan(FOV / 2) * 2) / this.h, cp = Math.cos(this.pitch.x), f: V3 = [-Math.sin(this.yaw.x) * cp, Math.cos(this.yaw.x) * cp, -Math.sin(this.pitch.x)], r = norm(cross(f, [0, 0, 1])), u = cross(r, f)
      for (const [s, i] of [[this.tx, 0], [this.ty, 1], [this.tz, 2]] as const) { s.to = clamp(s.to - r[i] * dx * k + u[i] * dy * k, [-0.8, -0.4, -0.05][i], [0.8, 0.4, 1.8][i]); s.x += (s.to - s.x) * 0.7 }
    }
    c.addEventListener('pointerdown', (e) => {
      if (this.locked) return
      c.setPointerCapture(e.pointerId); const p = at(e); pts.set(e.pointerId, p); this.spin = 0
      if (pts.size === 1) { down = { ...p, t: performance.now(), moved: false, id: e.button }; clearTimeout(long); long = window.setTimeout(() => { if (down && !down.moved) { const i = this.pick(down.x, down.y); if (i >= 0) { this.onPick?.(i, e, true); down = null } } }, 480) }
      else { clearTimeout(long); if (down) down.moved = true; const [a, b] = [...pts.values()]; pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y) }
    })
    c.addEventListener('pointermove', (e) => {
      const p = at(e), o = pts.get(e.pointerId)
      if (!o) { // hovering
        if (e.pointerType !== 'mouse' || this.locked || !this.onHover) return
        const now = performance.now(); if (now - hoverT < 55 || this.core?.moving) return
        hoverT = now; const i = this.pick(p.x, p.y); this.hover(i); this.onHover(i, p.x, p.y); return
      }
      const dx = p.x - o.x, dy = p.y - o.y
      if (down && !down.moved && Math.hypot(p.x - down.x, p.y - down.y) > (e.pointerType === 'mouse' ? 4 : 9)) { down.moved = true; clearTimeout(long); c.classList.add('grab'); this.onHover?.(-1, 0, 0); this.hover(-1) }
      if (pts.size === 2) {
        pts.set(e.pointerId, p); const [a, b] = [...pts.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
        if (pinch) { this.dist.to = clamp(this.dist.to * (pinch / d), 0.09, 5); this.dist.x += (this.dist.to - this.dist.x) * 0.6 } pinch = d; pan(dx / 2, dy / 2); this.touch(); return
      }
      if (!down?.moved) return
      pts.set(e.pointerId, p)
      if (down.id === 2 || down.id === 1 || e.shiftKey) pan(dx, dy)
      else { const k = 0.0062 * clamp(this.dist.x / 1.2, 0.45, 1); this.yaw.to -= dx * k; this.pitch.to = clamp(this.pitch.to + dy * k, -1.45, 1.45); this.yaw.x += (this.yaw.to - this.yaw.x) * 0.55; this.pitch.x += (this.pitch.to - this.pitch.x) * 0.55 }
      this.touch()
    })
    const up = (e: PointerEvent) => {
      clearTimeout(long); c.classList.remove('grab')
      const had = pts.delete(e.pointerId)
      if (had && down && !down.moved && pts.size === 0 && e.type === 'pointerup' && down.id === 0) this.onPick?.(this.pick(down.x, down.y), e, false)
      if (!pts.size) down = null
      pinch = 0
    }
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up)
    c.addEventListener('pointerleave', () => { this.hover(-1); this.onHover?.(-1, 0, 0) })
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    c.addEventListener('wheel', (e) => {
      if (this.locked) return
      e.preventDefault(); this.spin = 0
      const k = Math.exp(clamp(e.deltaY, -240, 240) * (e.ctrlKey ? 0.008 : 0.0011)), was = this.dist.to
      this.dist.to = clamp(this.dist.to * k, 0.09, 5)
      if (k < 1) { const p = at(e), z = 1 - this.dist.to / was; pan(-(p.x - this.w * (0.5 + this.ix.x / 2)) * z, -(p.y - this.h * (0.5 - this.iy.x / 2)) * z) }
      this.touch()
    }, { passive: false })
    c.addEventListener('keydown', (e) => {
      if (this.locked) return
      const s = 0.22; let hit = true
      if (e.shiftKey && e.key.startsWith('Arrow')) pan(e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0, e.key === 'ArrowUp' ? 40 : e.key === 'ArrowDown' ? -40 : 0)
      else if (e.key === 'ArrowLeft') this.yaw.to -= s; else if (e.key === 'ArrowRight') this.yaw.to += s
      else if (e.key === 'ArrowUp') this.pitch.to = clamp(this.pitch.to + s, -1.45, 1.45); else if (e.key === 'ArrowDown') this.pitch.to = clamp(this.pitch.to - s, -1.45, 1.45)
      else if (e.key === '+' || e.key === '=') this.zoom(0.82); else if (e.key === '-') this.zoom(1.22)
      else if (e.key === 'Enter') { const i = this.pick(this.w * (0.5 + this.ix.x / 2), this.h * (0.5 - this.iy.x / 2)); if (i >= 0) this.onPick?.(i, e as unknown as PointerEvent, false) }
      else hit = false
      if (hit) { e.preventDefault(); this.spin = 0; this.touch() }
    })
  }
}
const FOV = 0.5
/** Equivalent angle closest to where we already are, so the camera never spins the long way. */
const near = (from: number, to: number) => { const T = Math.PI * 2; return to + Math.round((from - to) / T) * T }

let one: Atlas | undefined
export const atlas = () => (one ??= new Atlas())
export const atlasExists = () => !!one
