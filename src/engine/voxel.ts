/**
 * The block body: a CT scan sampled at 5 mm, drawn as cubes you can remove.
 * Digging, cutting and drawing happen in the Rust engine (engine/src/blocks.rs and cubes.rs); this is the camera and the controls.
 */
import { clamp, run, Spring } from '../lib/motion'
import { onTheme, token } from '../lib/settings'
import { core, Cubes } from './core'
import type { V3 } from './gl'

export type VoxelMeta = { dim: V3; mm: number; names: Record<string, string> }
export type VoxelHit = { cell: V3; label: number }
export class VoxelEngine {
  canvas = document.createElement('canvas'); failed = ''
  dim: V3 = [1, 1, 1]; mm = 5; names: Record<string, string> = {}
  tool: 'dig' | 'cut' | 'look' = 'dig'; size = 2
  hover: VoxelHit | null = null
  onHover?: (h: VoxelHit | null, x: number, y: number) => void; onDig?: (removed: Map<number, number>) => void
  private gl!: WebGL2RenderingContext; private core?: Cubes; private cut = 0
  private yaw = new Spring(-0.5, -0.5, 200, 30); private pit = new Spring(0.16, 0.16, 200, 30); private dist = new Spring(244, 244, 200, 30); private cutS = new Spring(0, 0, 260, 34)
  private ro?: ResizeObserver; private stop?: () => void; private off?: () => void; private W = 1; private H = 1

  attach(host: HTMLElement) {
    this.canvas.className = 'vox-canvas'; this.canvas.tabIndex = 0; this.canvas.setAttribute('role', 'application'); this.canvas.setAttribute('aria-label', 'Torso made of blocks. Drag to turn, press to dig, arrow keys turn, plus and minus zoom.'); host.prepend(this.canvas)
    const gl = this.canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' }); if (!gl) { this.failed = 'This browser has no WebGL 2, which the block body needs.'; return }
    this.gl = gl; this.off = onTheme(() => this.palette()); this.input()
    this.ro = new ResizeObserver(() => { const d = Math.min(2, devicePixelRatio); this.W = host.clientWidth; this.H = host.clientHeight; this.canvas.width = Math.max(1, this.W * d); this.canvas.height = Math.max(1, this.H * d); this.touch() }); this.ro.observe(host)
  }
  destroy() { this.ro?.disconnect(); this.stop?.(); this.off?.(); this.core?.free(); this.core = undefined; this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove() }
  use(meta: VoxelMeta, data: Uint8Array) {
    this.dim = meta.dim; this.mm = meta.mm; this.names = meta.names; this.cut = 0; this.cutS.jump(0)
    this.core?.free(); this.core = new Cubes(this.gl, new Uint32Array(meta.dim), data); this.palette()
  }
  private kind(l: number) { const n = this.names[l] ?? ''; return l === 1 ? 'skin' : l === 2 ? 'nerve' : l === 3 ? 'muscle' : l === 4 ? 'bone' : l === 5 ? 'lung' : /artery|aorta|trunk|atrial|heart|atrium|ventricle/.test(n) ? (/heart|atrial/.test(n) ? 'deep' : 'artery') : /vena|vein/.test(n) ? 'vein' : /rib|vertebra|sternum|sacrum|hip|femur|humerus|scapula|clavicula|costal|skull/.test(n) ? 'bone' : /gluteus|autochthon|iliopsoas/.test(n) ? 'muscle' : /spinal/.test(n) ? 'nerve' : /lung|trachea/.test(n) ? 'lung' : 'organ' }
  private palette() {
    if (!this.core) return
    const p = new Uint8Array(256 * 4), T: Record<string, V3> = {}
    for (const k of ['skin', 'nerve', 'muscle', 'bone', 'deep', 'artery', 'vein', 'organ']) T[k] = token(`--tissue-${k}`)
    T.lung = T.skin!.map((v, i) => clamp(v * [1.05, 0.8, 0.84][i]!)) as V3
    for (let l = 1; l < 256; l++) { let c = T[this.kind(l)] ?? T.organ!; if (this.kind(l) === 'organ') { const s = ((l * 47) % 13) / 13 - 0.5; c = [clamp(c[0] + s * 0.14), clamp(c[1] + s * 0.2), clamp(c[2] - s * 0.1)] } for (let i = 0; i < 3; i++) p[l * 4 + i] = Math.pow(c[i]!, 2.2) * 255; p[l * 4 + 3] = 255 }
    this.core.paint(p); this.touch()
  }
  setHidden(s: Set<number>) { this.core?.hide(new Uint8Array(s)); this.touch() }
  setCut(v: number) { this.cutS.to = v; this.touch() }
  turn(y: number, p = 0) { this.yaw.to += y; this.pit.to = clamp(this.pit.to + p, -1.2, 1.2); this.touch() }
  zoom(k: number) { this.dist.to = clamp(this.dist.to * k, 60, 420); this.touch() }
  face(yaw: number, pit = 0.12) { const t = Math.PI * 2; this.yaw.to = yaw + Math.round((this.yaw.to - yaw) / t) * t; this.pit.to = pit; this.dist.to = 244; this.touch() }

  touch() { this.stop ??= run((dt) => { const m = [this.yaw, this.pit, this.dist, this.cutS].map((s) => s.step(dt)).some(Boolean), k = Math.round(this.cutS.x); if (k !== this.cut) { this.cut = k; this.core?.cut(k) } this.draw(); if (m) return true; this.stop = undefined; return false }) }
  private draw() {
    const h = this.tool === 'dig' ? this.hover : null
    this.core?.draw(this.canvas.width, this.canvas.height, this.W / this.H, this.yaw.x, this.pit.x, this.dist.x, new Float32Array(h ? [...h.cell.map((c) => c + 0.5), this.size + 0.35] : []), new Float32Array(token('--fluor')))
  }
  pick(px: number, py: number): VoxelHit | null { const h = this.core?.pick(px / this.W, py / this.H, this.W / this.H); return h?.length ? { cell: [h[0]!, h[1]!, h[2]!], label: h[3]! } : null }
  /** Tell the screen which labels lost blocks (or got them back), and redraw. */
  private tell(t?: Int32Array) { if (!t?.length) return; const m = new Map<number, number>(); for (let i = 0; i < t.length; i += 2) m.set(t[i]!, t[i + 1]!); this.onDig?.(m); this.touch() }
  dig(h: VoxelHit) { this.tell(this.core?.dig(...h.cell, this.size)) }
  begin() { this.core?.begin() }
  end() { this.core?.end() }
  get undos() { return this.core?.undos ?? 0 } get redos() { return this.core?.redos ?? 0 }
  undo() { this.tell(this.core?.undo()) } redo() { this.tell(this.core?.redo()) }
  reset() { this.core?.reset(); this.cutS.to = 0; this.touch() }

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
}
export async function loadVoxels(signal: AbortSignal) {
  await core()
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
