/**
 * Scan viewer: up to three linked planes and a 3D pane on one canvas, with names, rulers and marks on a second one above it.
 * The pictures come from the Rust engine (engine/src/volume.rs and scan.rs); this is the layout, the controls and the writing.
 * Volumes are RAS, 8-bit, with an 8-bit label volume beside them.
 */
import { angleOf, big, inOval, lengthOf, measures, NEED, ovalOf, type P2, type Ruler, spread, wide } from '../lib/film'
import { clamp, run, Spring } from '../lib/motion'
import type { Slab } from '../lib/scans'
import { onTheme, settings, token } from '../lib/settings'
import { core, Scan } from './core'
import type { V3 } from './gl'

export type ScanLabel = { l: number; n: string; c: V3; bb: [V3, V3]; ml: number; r: number }
export type ScanMeta = { id: string; mod: 'CT' | 'MR'; dim: V3; zoom: V3; labels: ScanLabel[]; kx?: number[]; ky?: number[] }
export type Plane = 'axial' | 'coronal' | 'sagittal'
export type Pane = Plane | 'volume'
export type Tool = 'browse' | 'window' | 'pan' | Ruler
/** Points across and down a plane, in voxels, on the slice `at`. */
export type Ruled = { kind: Ruler; plane: Plane; at: number; p: P2[] }
export type Tap = { vox: V3; label: number; plane: Plane }
type Rect = { p: Pane; x: number; y: number; w: number; h: number }
/** Which voxel axis runs across, down and through each plane. Across is flipped so the patient's right is on the image's left. */
export const AX: Record<Plane, { u: 0 | 1; v: 1 | 2; w: 0 | 1 | 2; marks: [string, string, string, string] }> = {
  axial: { u: 0, v: 1, w: 2, marks: ['A', 'P', 'R', 'L'] }, coronal: { u: 0, v: 2, w: 1, marks: ['S', 'I', 'R', 'L'] }, sagittal: { u: 1, v: 2, w: 0, marks: ['S', 'I', 'A', 'P'] },
}

async function gunzip(url: string, on: (n: number) => void, signal: AbortSignal) {
  const r = await fetch(url, { signal })
  if (!r.ok || !r.body) throw new Error(`Scan data: ${r.status}`)
  let n = 0
  const count = new TransformStream<Uint8Array, Uint8Array>({ transform(c, q) { n += c.length; on(n); q.enqueue(c) } })
  return new Uint8Array(await new Response(r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer())
}
export type ScanData = { meta: ScanMeta; vol: Uint8Array; lab: Uint8Array; vol2?: Uint8Array }
const cache = new Map<string, ScanData>()
export async function loadScan(id: string, on: (f: number) => void, signal: AbortSignal): Promise<ScanData> {
  const c = cache.get(id)
  await core()
  if (c) { on(1); return c }
  const meta = await fetch(`/data/scans/${id}/scan.json`, { signal }).then((r) => { if (!r.ok) throw new Error(`Scan ${id}: ${r.status}`); return r.json() as Promise<ScanMeta> })
  // the outlines of a case are its answer, so the server hands them out when looking is over
  const hid = id.startsWith('case-'), files = ['vol.bin', ...(hid ? [] : ['lab.bin']), ...(id.startsWith('brain') || id === 'case-glioma' ? ['vol2.bin'] : [])]
  const sizes = await Promise.all(files.map((f) => fetch(`/data/scans/${id}/${f}`, { method: 'HEAD', signal }).then((r) => +(r.headers.get('content-length') ?? 1))))
  const got = files.map(() => 0), total = sizes.reduce((a, b) => a + b, 0)
  const all = await Promise.all(files.map((f, i) => gunzip(`/data/scans/${id}/${f}`, (n) => { got[i] = n; on(Math.min(0.98, got.reduce((a, b) => a + b, 0) / total)) }, signal)))
  const vol = all[0]!, d = { meta, vol, lab: hid ? new Uint8Array(vol.length) : all[1]!, vol2: all[hid ? 1 : 2] }
  if (cache.size > 2) cache.delete(cache.keys().next().value!)
  cache.set(id, d); on(1)
  return d
}

export type Pin = { l: number; x: number; y: number; side: -1 | 1; ty: number; text: string }
export class ScanEngine {
  readonly canvas = document.createElement('canvas')
  readonly over = document.createElement('canvas')
  failed = ''
  data?: ScanData
  cur: V3 = [0, 0, 0]
  win = { c: 40, w: 400 }
  sel = 0; hov = 0
  hidden = new Set<number>()
  colours = 0
  names: 'off' | 'selected' | 'all' = 'selected'
  cross = true
  tool: Tool = 'browse'
  layout: Pane | 'quad' = 'quad'
  volMode: 'organs' | 'tissue' = 'organs'
  cut = false
  swipe = 1
  lock = false
  slab: Slab = { mm: 0, by: 'max' }
  marks: Ruled[] = []
  private half?: Ruled
  spots: { vox: V3; ok?: boolean }[] = []
  onCursor?: () => void; onTap?: (t: Tap) => void; onHover?: (l: number, x: number, y: number) => void; onWindow?: () => void; onMarks?: () => void
  title: (l: number) => string = (l) => String(l)
  colour: (l: number) => V3 = () => [0.6, 0.6, 0.6]
  private gl!: WebGL2RenderingContext; private core?: Scan; private g2!: CanvasRenderingContext2D
  private host?: HTMLElement; private ro = new ResizeObserver(() => { this.size() })
  private w = 1; private h = 1; private dpr = 1
  private dirty = false; private stop?: () => void
  private all = new Spring(0, 0, 220, 30)
  private z = { axial: 1, coronal: 1, sagittal: 1 }; private pan: Record<Plane, [number, number]> = { axial: [0, 0], coronal: [0, 0], sagittal: [0, 0] }
  private yaw = new Spring(0.5, 0.5, 200, 27); private pit = new Spring(0.18, 0.18, 200, 27); private vz = new Spring(1, 1, 180, 26)
  private jump = [new Spring(0, 0, 300, 34), new Spring(0, 0, 300, 34), new Spring(0, 0, 300, 34)]; private jumping = false
  private accent: V3 = [0.8, 0.95, 0.3]; private pins = new Map<string, Pin[]>()
  private busyRay = 0; private fresh = false; private gone = false
  private off: () => void

  constructor() {
    this.canvas.className = 'scan-canvas'; this.over.className = 'scan-over'
    this.canvas.tabIndex = 0; this.canvas.setAttribute('role', 'application'); this.canvas.setAttribute('aria-label', 'Scan viewer. Arrow up and down move through slices.')
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' })
    this.g2 = this.over.getContext('2d')!
    this.off = onTheme(() => { this.theme(); this.touch() })
    if (!gl) { this.failed = 'This browser has no WebGL 2, so scans cannot be drawn.'; return }
    this.gl = gl
    this.accent = token('--fluor')
    this.input()
  }
  private theme() { this.accent = token('--fluor'); this.core?.theme(new Float32Array(this.accent), new Float32Array(token('--film'))) }
  /** Shaders take a moment to compile, so that starts while the scan is still on its way. */
  private boot() { if (!this.gone && !this.failed) return (this.core ??= new Scan(this.gl)) }
  attach(h: HTMLElement) { void core().then(() => this.boot()).catch(() => undefined); this.host = h; h.prepend(this.canvas, this.over); this.ro.observe(h); this.size() }
  destroy() { this.gone = true; this.ro.disconnect(); this.off(); this.stop?.(); this.core?.free(); this.core = undefined; this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove(); this.over.remove() }
  private size() { const r = this.host?.getBoundingClientRect(); if (!r?.width) return; this.w = r.width; this.h = r.height; this.dpr = Math.min(devicePixelRatio || 1, 2); for (const c of [this.canvas, this.over]) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr) } this.touch() }

  use(d: ScanData) {
    const [X, Y, Z] = d.meta.dim
    const c = this.boot(); if (!c) return
    this.theme(); c.open(new Uint32Array(d.meta.dim), new Float32Array(d.meta.zoom), d.meta.mod === 'CT', d.vol, d.lab, d.vol2)
    this.data = d; this.fresh = true
    this.cur = [X / 2, Y / 2, Z / 2].map(Math.floor) as V3; this.win = d.meta.mod === 'CT' ? { c: 40, w: 400 } : { c: 118, w: 236 }
    this.sel = this.hov = 0; this.hidden.clear(); this.marks = []; this.half = undefined; this.spots = []; this.swipe = 1; this.slab = { mm: 0, by: 'max' }
    this.reset(); this.palette(); this.touch()
  }
  /** Outlines that arrive after the pictures. The loaded scan itself stays without them, for the next time it is opened. */
  relabel(lab: Uint8Array, labels: ScanLabel[]) { const d = this.data; if (!d || lab.length !== d.lab.length) return; this.core?.relabel(lab); this.data = { ...d, lab, meta: { ...d.meta, labels } }; this.fresh = true; this.palette(); this.touch() }
  palette() {
    const p = new Uint8Array(1024)
    for (const l of this.data?.meta.labels ?? []) { const c = this.colour(l.l); p.set([c[0] * 255, c[1] * 255, c[2] * 255, this.hidden.has(l.l) ? 0 : 255], l.l * 4) }
    this.core?.paint(p)
  }
  reset() { for (const p of ['axial', 'coronal', 'sagittal'] as const) { this.z[p] = 1; this.pan[p] = [0, 0] } this.vz.to = 1; this.yaw.to = 0.5; this.pit.to = 0.18; this.touch() }
  touch() { this.dirty = true; this.pins.clear(); if (!this.stop && !this.failed) this.stop = run((dt) => this.tick(dt)) }
  labelAt(p: V3) { const d = this.data; if (!d) return 0; const [X, Y, Z] = d.meta.dim, x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]); return x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? 0 : d.lab[x + X * (y + Y * z)]! }
  valueAt(p: V3) { const d = this.data; if (!d) return 0; const [X, Y] = d.meta.dim, v = d.vol[Math.floor(p[0]) + X * (Math.floor(p[1]) + Y * Math.floor(p[2]))] ?? 0; if (d.meta.mod === 'MR') return v; const kx = d.meta.kx!, ky = d.meta.ky!; for (let i = 1; i < ky.length; i++) if (v <= ky[i]!) return Math.round(kx[i - 1]! + ((v - ky[i - 1]!) / (ky[i]! - ky[i - 1]!)) * (kx[i]! - kx[i - 1]!)); return 3000 }
  /** Glide the crosshair to a voxel. */
  go(p: V3, instant = false) { const d = this.data?.meta.dim; if (!d) return; const q = p.map((v, i) => clamp(v, 0, d[i]! - 1)) as V3; if (instant) { this.cur = q; this.jumping = false } else { this.jump.forEach((s, i) => { s.jump(this.cur[i]!); s.to = q[i]! }); this.jumping = true } this.touch(); this.onCursor?.() }
  goLabel(l: number) { const x = this.data?.meta.labels.find((k) => k.l === l); if (x) { this.sel = l; this.hidden.delete(l); this.palette(); this.go(x.c); if (Math.max(...x.bb[1].map((v, i) => v - x.bb[0][i]!)) < 26) for (const p of ['axial', 'coronal', 'sagittal'] as const) { this.z[p] = Math.max(this.z[p], 1.9); this.centre(p, x.c) } } }
  private centre(p: Plane, c: V3) { const r = this.rects().find((q) => q.p === p) ?? { x: 0, y: 0, w: this.w, h: this.h, p }, k = this.fit(p, r), s = this.toScreen(p, r, c, [0, 0]); this.pan[p] = [r.x + r.w / 2 - s[0], r.y + r.h / 2 - s[1]]; void k }
  slice(p: Plane, dz: number) { const w = AX[p].w, d = this.data; if (!d || this.lock) return; this.jumping = false; this.half = undefined; this.cur[w] = clamp(Math.floor(this.cur[w]) + dz, 0, d.meta.dim[w] - 1); this.touch(); this.onCursor?.() }
  setSlice(p: Plane, v: number) { this.jumping = false; this.half = undefined; this.cur[AX[p].w] = v; this.touch(); this.onCursor?.() }
  /** The crosshair moves within a plane from the keyboard, and Enter does what a tap does. */
  nudge(p: Plane, dx: number, dy: number) { const d = this.data?.meta.dim, a = AX[p]; if (!d) return; this.jumping = false; this.cur[a.u] = clamp(this.cur[a.u] - dx, 0, d[a.u] - 1); this.cur[a.v] = clamp(this.cur[a.v] - dy, 0, d[a.v] - 1); this.touch(); this.onCursor?.() }
  press(p: Plane) { const l = this.labelAt(this.cur); this.onTap?.({ vox: [...this.cur] as V3, label: this.hidden.has(l) ? 0 : l, plane: p }) }
  zoomBy(k: number) { for (const p of ['axial', 'coronal', 'sagittal'] as const) this.z[p] = clamp(this.z[p] * k, 0.6, 12); this.vz.to = clamp(this.vz.to * k, 0.4, 5); this.touch() }
  setColours(v: number) { this.all.to = v; this.touch() }

  rects(): Rect[] {
    const { w, h } = this, g = 2
    if (this.layout !== 'quad') return [{ p: this.layout, x: 0, y: 0, w, h }]
    if (w < 640) { const hh = (h - g) / 2, ww = (w - g) / 2; return [{ p: 'axial', x: 0, y: 0, w, h: hh }, { p: 'coronal', x: 0, y: hh + g, w: ww, h: hh }, { p: 'sagittal', x: ww + g, y: hh + g, w: ww, h: hh }] }
    const a = Math.round(w * 0.56), b = w - a - g, t = Math.round((h - 2 * g) / 3)
    if (w / h > 1.25) return [{ p: 'axial', x: 0, y: 0, w: a, h }, { p: 'coronal', x: a + g, y: 0, w: b, h: t }, { p: 'sagittal', x: a + g, y: t + g, w: b, h: t }, { p: 'volume', x: a + g, y: 2 * (t + g), w: b, h: h - 2 * (t + g) }]
    const hw = (w - g) / 2, hh = (h - g) / 2
    return [{ p: 'axial', x: 0, y: 0, w: hw, h: hh }, { p: 'coronal', x: hw + g, y: 0, w: hw, h: hh }, { p: 'sagittal', x: 0, y: hh + g, w: hw, h: hh }, { p: 'volume', x: hw + g, y: hh + g, w: hw, h: hh }]
  }
  /** Voxels looked through on each side of a slice, and the thickness that makes. */
  private deep(p: Plane) { const z = this.data!.meta.zoom[AX[p].w], n = this.slab.mm ? Math.max(1, Math.round((this.slab.mm / z - 1) / 2)) : 0; return { n, mm: (2 * n + 1) * z } }
  /** What a point of a plane shows: its own value, or what the slab makes of it. */
  private seen(p: Plane, at: number, x: number, y: number) { const a = AX[p], v: V3 = [0, 0, 0], { n } = this.deep(p), max = this.data!.meta.dim[a.w] - 1, mid = Math.floor(at), by = this.slab.by; v[a.u] = x; v[a.v] = y; let r = by === 'max' ? -Infinity : by === 'min' ? Infinity : 0, k = 0; for (let i = Math.max(0, mid - n); i <= Math.min(max, mid + n); i++, k++) { v[a.w] = i; const q = this.valueAt(v); r = by === 'max' ? Math.max(r, q) : by === 'min' ? Math.min(r, q) : r + q } return by === 'mean' ? r / k : r }
  private mm(p: Plane): P2 { const z = this.data!.meta.zoom; return [z[AX[p].u], z[AX[p].v]] }
  /** A measurement grows point by point, by dragging or tapping, as on a film. */
  private point(p: Plane, q: P2) { const h = this.half; if (h?.plane !== p) this.half = { kind: this.tool as Ruler, plane: p, at: this.cur[AX[p].w], p: [q, q] }; else { h.p[h.p.length - 1] = q; if (h.p.length >= NEED[h.kind]) this.done(); else h.p.push(q) } this.touch() }
  private done() { const h = this.half!; this.half = undefined; const mm = this.mm(h.plane), k = this.fit(h.plane, this.rects().find((r) => r.p === h.plane) ?? { w: this.w, h: this.h }), [a, b, c] = h.p as [P2, P2, P2?]; if (lengthOf(a, b, mm) * k >= 3 && (h.kind !== 'angle' || lengthOf(b, c!, mm) * k >= 3)) this.marks.push(h); this.onMarks?.(); this.touch() }
  drop() { this.half = undefined; this.touch() }
  say(t: Ruled): string {
    const m = this.data!.meta, mm = this.mm(t.plane), a = AX[t.plane], [p, q, r] = t.p as [P2, P2, P2?]
    if (t.kind === 'length') return big(lengthOf(p, q, mm), 'mm')
    if (t.kind === 'angle') return r ? `${angleOf(p, q, r, mm).toFixed(1)}°` : ''
    return wide(ovalOf(p, q, mm), true) + spread(inOval(p, q, m.dim[a.u], m.dim[a.v], (x, y) => this.seen(t.plane, t.at, x, y)), m.mod === 'CT')
  }
  /** CSS pixels per millimetre. */
  private fit(p: Plane, r: { w: number; h: number }) { const m = this.data!.meta, a = AX[p]; return Math.min((r.w * 0.96) / (m.dim[a.u] * m.zoom[a.u]), (r.h * 0.96) / (m.dim[a.v] * m.zoom[a.v])) * this.z[p] }
  private toScreen(p: Plane, r: { x: number; y: number; w: number; h: number }, v: V3, pan = this.pan[p]): [number, number] { const m = this.data!.meta, a = AX[p], k = this.fit(p, r); return [r.x + r.w / 2 + pan[0] + (m.dim[a.u] / 2 - v[a.u]) * m.zoom[a.u] * k, r.y + r.h / 2 + pan[1] + (m.dim[a.v] / 2 - v[a.v]) * m.zoom[a.v] * k] }
  private toVox(p: Plane, r: Rect, x: number, y: number): V3 { const m = this.data!.meta, a = AX[p], k = this.fit(p, r), o = [...this.cur] as V3; o[a.u] = m.dim[a.u] / 2 - (x - r.x - r.w / 2 - this.pan[p][0]) / (m.zoom[a.u] * k); o[a.v] = m.dim[a.v] / 2 - (y - r.y - r.h / 2 - this.pan[p][1]) / (m.zoom[a.v] * k); return o }

  private tick(dt: number) {
    if (!this.canvas.isConnected) { this.stop = undefined; return false }
    let live = this.dirty; this.dirty = false
    for (const s of [this.all, this.yaw, this.pit, this.vz]) if (s.step(dt)) { live = true; if (s !== this.all) this.busyRay = 6 }
    if (this.jumping) { let m = false; this.jump.forEach((s, i) => { if (s.step(dt)) m = true; this.cur[i] = s.x }); this.jumping = m; live = true; this.pins.clear(); this.onCursor?.() }
    if (!live) { if (this.busyRay > 0) { if (--this.busyRay === 0) this.draw(true) ; return true } this.stop = undefined; return false }
    this.draw(false); return true
  }

  /** Pass on what the 3D pane shows; the engine works out what that changes. */
  private mask() { const v = new Uint8Array(256); for (const l of this.data!.meta.labels) v[l.l] = this.hidden.has(l.l) ? 0 : 255; this.core!.show(v, this.sel, this.fresh); this.fresh = false }

  private draw(final: boolean) {
    const c = this.core, d = this.data
    if (!c || !d || this.gl.isContextLost()) return
    const W = this.canvas.width, H = this.canvas.height, q = this.dpr, f = (v: number[]) => new Float32Array(v)
    c.clear(W, H)
    for (const r of this.rects()) {
      const at = new Int32Array([r.x * q, H - (r.y + r.h) * q, r.w * q, r.h * q].map(Math.round))
      if (r.p !== 'volume') {
        const a = AX[r.p], tl = this.toVox(r.p, r, r.x, r.y + r.h), br = this.toVox(r.p, r, r.x + r.w, r.y), o = [...tl] as V3, du: V3 = [0, 0, 0], dv: V3 = [0, 0, 0]
        o[a.w] = this.cur[a.w] + 0.5; du[a.u] = br[a.u] - tl[a.u]; dv[a.v] = br[a.v] - tl[a.v]
        c.plane(at, f(o), f(du), f(dv), a.w, this.win.c, this.win.w, this.sel || -1, this.hov || -1, this.all.x, this.swipe, clamp(Math.abs(du[a.u]) / at[2]!, 0.02, 0.2), this.deep(r.p).n, { mean: 0, max: 1, min: 2 }[this.slab.by])
      } else {
        this.mask()
        c.volume(at, settings.detail === 'high' ? 0.75 : final ? 0.72 : 0.42, final ? 380 : 200, this.yaw.x, this.pit.x, this.vz.x, this.win.c, this.win.w, this.volMode === 'organs', this.cut ? this.cur[2] + 0.5 : -1)
        if (!final) this.busyRay = Math.max(this.busyRay, 5)
      }
    }
    this.drawOver()
  }

  /** Labels on one slice with a leader to the margin, spread so they never overlap. */
  private pinsFor(r: Rect): Pin[] {
    const p = r.p as Plane, key = `${p}${Math.floor(this.cur[AX[p].w])}|${r.w}x${r.h}|${this.names}|${this.sel}|${this.z[p]}|${this.pan[p]}`
    const hit = this.pins.get(key)
    if (hit) return hit
    const d = this.data!, a = AX[p], s = Math.floor(this.cur[a.w]), raw = this.core!.spots(a.u, a.v, a.w, s), N = new Map<number, number[]>()
    for (let i = 0; i < raw.length; i += 4) N.set(raw[i]!, [raw[i + 1]!, raw[i + 2]!, raw[i + 3]!])
    const size = (l: number) => N.get(l)?.[0] ?? 0
    const out: Pin[] = []
    const lim = Math.floor((r.h - 70) / 19) * 2
    const want = d.meta.labels.filter((l) => size(l.l) > (this.names === 'all' ? 14 : 0) && !this.hidden.has(l.l) && (this.names === 'all' || l.l === this.sel)).sort((x, y) => (y.l === this.sel ? 1e9 : size(y.l)) - (x.l === this.sel ? 1e9 : size(x.l))).slice(0, r.w < 420 ? Math.min(lim, 8) : Math.min(lim, 34))
    for (const l of want) {
      const [, bu, bv] = N.get(l.l) as [number, number, number]
      const q = [0, 0, 0] as V3; q[a.u] = bu + 0.5; q[a.v] = bv + 0.5; q[a.w] = s; const [x, y] = this.toScreen(p, r, q)
      if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue
      out.push({ l: l.l, x, y, side: x < r.x + r.w / 2 + this.pan[p][0] ? -1 : 1, ty: y, text: this.title(l.l) })
    }
    const room = Math.max(1, Math.floor((r.h - 62) / 19))
    for (const side of [-1, 1] as const) { const all = out.filter((o) => o.side === side), g = all.slice(0, room).sort((m, n) => m.y - n.y), top = r.y + 30, bot = r.y + r.h - 34; for (const o of all.slice(room)) out.splice(out.indexOf(o), 1); for (let k = 0; k < g.length; k++) g[k]!.ty = Math.max(k ? g[k - 1]!.ty + 19 : top, g[k]!.y); let max = bot; for (let k = g.length - 1; k >= 0; k--) { g[k]!.ty = Math.min(g[k]!.ty, max); max = g[k]!.ty - 19 } }
    if (this.pins.size > 12) this.pins.clear()
    this.pins.set(key, out)
    return out
  }

  private drawOver() {
    const g = this.g2, q = this.dpr, m = this.data!.meta, css = (c: V3, a = 1) => `rgba(${c.map((v) => Math.round(v * 255)).join()},${a})`
    g.setTransform(q, 0, 0, q, 0, 0); g.clearRect(0, 0, this.w, this.h); g.textBaseline = 'middle'
    const font = getComputedStyle(document.body).fontFamily
    for (const r of this.rects()) {
      g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip()
      if (r.p !== 'volume') {
        const p = r.p, a = AX[p], [cx, cy] = this.toScreen(p, r, [this.cur[0] + 0.5, this.cur[1] + 0.5, this.cur[2] + 0.5]), k = this.fit(p, r)
        if (this.cross) { g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1; g.beginPath(); for (const [x0, y0, x1, y1] of [[r.x, cy, cx - 9, cy], [cx + 9, cy, r.x + r.w, cy], [cx, r.y, cx, cy - 9], [cx, cy + 9, cx, r.y + r.h]] as const) { g.moveTo(Math.round(x0) + 0.5, Math.round(y0) + 0.5); g.lineTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5) } g.stroke() }
        g.fillStyle = 'rgba(255,255,255,.62)'; g.font = `600 11px ${font}`; g.textAlign = 'center'; g.fillText(a.marks[0], r.x + r.w / 2, r.y + 13); g.fillText(a.marks[1], r.x + r.w / 2, r.y + r.h - 12); g.fillText(a.marks[2], r.x + 12, r.y + r.h / 2); g.fillText(a.marks[3], r.x + r.w - 12, r.y + r.h / 2)
        const mm = [10, 20, 50, 100].find((x) => x * k > 46) ?? 100; g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.5; g.beginPath(); const sx = r.x + r.w - 16 - mm * k, sy = r.y + r.h - 14; g.moveTo(sx, sy - 3); g.lineTo(sx, sy); g.lineTo(sx + mm * k, sy); g.lineTo(sx + mm * k, sy - 3); g.stroke(); g.textAlign = 'right'; g.fillText(`${mm / 10} cm`, sx - 6, sy - 2)
        if (this.slab.mm) { g.textAlign = 'left'; g.fillText(`${{ max: 'Brightest', min: 'Darkest', mean: 'Mean' }[this.slab.by]} through ${big(this.deep(p).mm, 'mm')}`, r.x + 14, r.y + 13) }
        if (this.names !== 'off') {
          g.font = `560 12px ${font}`
          for (const n of this.pinsFor(r)) {
            const on = n.l === this.sel, tw = g.measureText(n.text).width, tx = n.side < 0 ? r.x + 26 : r.x + r.w - 26 - tw, ex = n.side < 0 ? tx + tw + 9 : tx - 9
            g.strokeStyle = on ? css(this.accent, 0.95) : 'rgba(255,255,255,.42)'; g.lineWidth = on ? 1.5 : 1; g.beginPath(); g.moveTo(ex, n.ty); g.lineTo(ex + n.side * -10, n.ty); g.lineTo(n.x, n.y); g.stroke()
            g.beginPath(); g.arc(n.x, n.y, on ? 3.4 : 2.2, 0, 7); g.fillStyle = on ? css(this.accent) : '#fff'; g.fill()
            g.fillStyle = on ? css(this.accent) : 'rgba(8,11,17,.74)'; g.beginPath(); g.roundRect(tx - 7, n.ty - 9, tw + 14, 18, 6); g.fill(); g.fillStyle = on ? '#10160a' : 'rgba(255,255,255,.93)'; g.textAlign = 'left'; g.fillText(n.text, tx, n.ty + 0.5)
          }
        }
        for (const s of this.spots) { if (Math.abs(s.vox[a.w] - this.cur[a.w]) > 6 / m.zoom[a.w]) continue; const [x, y] = this.toScreen(p, r, s.vox); g.strokeStyle = s.ok === undefined ? '#fff' : s.ok ? css(this.accent) : '#ff7a66'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fillStyle = g.strokeStyle; g.fill() }
        for (const t of [...this.marks, ...(this.half ? [this.half] : [])]) {
          if (t.plane !== p || Math.abs(t.at - this.cur[a.w]) > 0.6) continue
          const v = (z: P2) => { const o = [...this.cur] as V3; o[a.u] = z[0]; o[a.v] = z[1]; return this.toScreen(p, r, o) }, l = t.p.map(v), [A, C] = t.p as [P2, P2]
          const way = t.kind === 'area' ? Array.from({ length: 73 }, (_, i) => { const k = (i / 72) * 2 * Math.PI; return v([(A[0] + C[0]) / 2 + (Math.abs(A[0] - C[0]) / 2) * Math.cos(k), (A[1] + C[1]) / 2 + (Math.abs(A[1] - C[1]) / 2) * Math.sin(k)]) }) : l
          g.lineJoin = 'round'; g.beginPath(); way.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 3.5; g.stroke(); g.strokeStyle = css(this.accent); g.lineWidth = 1.5; g.stroke()
          for (const e of l) { g.beginPath(); g.arc(e[0], e[1], 3.5, 0, 7); g.fillStyle = css(this.accent); g.fill() }
          const s = this.say(t); if (!s) continue; g.font = `620 12px ${font}`; const w = g.measureText(s).width, c = t.kind === 'angle' ? l[1]! : [(l[0]![0] + l[1]![0]) / 2, Math.min(l[0]![1], l[1]![1])] as P2, mx = clamp(c[0], r.x + w / 2 + 10, r.x + r.w - w / 2 - 10), my = clamp(c[1] - 18, r.y + 14, r.y + r.h - 14)
          g.fillStyle = css(this.accent); g.beginPath(); g.roundRect(mx - w / 2 - 6, my - 9, w + 12, 18, 6); g.fill(); g.fillStyle = '#10160a'; g.textAlign = 'center'; g.fillText(s, mx, my + 0.5)
        }
      }
      g.restore()
    }
  }

  private input() {
    const c = this.canvas, pts = new Map<number, { x: number; y: number }>()
    let r: Rect | undefined, from = { x: 0, y: 0 }, moved = false, mode: Tool | 'turn' = 'browse', pinch = 0, acc = 0
    const at = (e: PointerEvent | WheelEvent) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top } }
    const pane = (p: { x: number; y: number }) => this.rects().find((q) => p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h)
    const flat = (q: Rect, p: { x: number; y: number }): P2 => { const v = this.toVox(q.p as Plane, q, p.x, p.y), a = AX[q.p as Plane]; return [v[a.u], v[a.v]] }
    const put = (p: { x: number; y: number }) => { const v = this.toVox(r!.p as Plane, r!, p.x, p.y), d = this.data!.meta.dim; this.jumping = false; this.cur = v.map((x, i) => clamp(i === AX[r!.p as Plane].w ? this.cur[i]! : Math.floor(x), 0, d[i]! - 1)) as V3; this.touch(); this.onCursor?.() }
    c.addEventListener('pointerdown', (e) => {
      if (!this.data) return
      const p = at(e); pts.set(e.pointerId, p); c.setPointerCapture(e.pointerId)
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y); moved = true; this.half = undefined; return }
      r = pane(p); from = p; moved = false
      mode = r?.p === 'volume' ? 'turn' : e.button === 2 ? 'window' : e.button === 1 ? 'pan' : this.tool
      if (measures(mode) && r && r.p !== 'volume') this.point(r.p, flat(r, p))
      this.onHover?.(0, 0, 0)
    })
    c.addEventListener('pointermove', (e) => {
      const p = at(e), o = pts.get(e.pointerId)
      if (!this.data) return
      if (!o) { if (e.pointerType !== 'mouse') return; const q = pane(p); const l = q && q.p !== 'volume' ? this.labelAt(this.toVox(q.p, q, p.x, p.y)) : 0, s = this.hidden.has(l) ? 0 : l; if (s !== this.hov) { this.hov = s; this.touch() } if (this.half && q?.p === this.half.plane) { this.half.p[this.half.p.length - 1] = flat(q, p); this.touch() } this.onHover?.(s, p.x, p.y); return }
      const dx = p.x - o.x, dy = p.y - o.y
      if (!moved && Math.hypot(p.x - from.x, p.y - from.y) < 4) return
      moved = true; pts.set(e.pointerId, p)
      if (!r) return
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y), k = d / (pinch || d); pinch = d; if (r.p === 'volume') this.vz.to = clamp(this.vz.to * k, 0.4, 5); else { this.z[r.p] = clamp(this.z[r.p] * k, 0.6, 12); this.pan[r.p][0] = this.pan[r.p][0] * k + dx / 2; this.pan[r.p][1] = this.pan[r.p][1] * k + dy / 2 } this.touch(); return }
      if (mode === 'turn') { this.yaw.to += dx * 0.009; this.pit.to = clamp(this.pit.to + dy * 0.009, -1.4, 1.4); this.touch() }
      else if (mode === 'window') { this.win.w = clamp(this.win.w + dx * (this.data.meta.mod === 'CT' ? 3 : 0.7), 2, 3000); this.win.c = clamp(this.win.c - dy * (this.data.meta.mod === 'CT' ? 2 : 0.5), -1000, 2000); this.onWindow?.(); this.touch() }
      else if (mode === 'pan') { this.pan[r.p as Plane][0] += dx; this.pan[r.p as Plane][1] += dy; this.touch() }
      else if (measures(mode)) { if (this.half) { this.half.p[this.half.p.length - 1] = flat(r, p); this.touch() } }
      else if (!this.lock) put(p)
    })
    const up = (e: PointerEvent) => {
      const had = pts.delete(e.pointerId), p = at(e)
      if (pts.size) return
      // a drag places the second point where it ends; without one the next tap does
      if (had && measures(mode)) { const h = this.half; if (moved && h && e.type === 'pointerup') { if (h.p.length >= NEED[h.kind]) this.done(); else { h.p.push(h.p.at(-1)!); this.touch() } } }
      else if (had && !moved && e.type === 'pointerup' && r && r.p !== 'volume' && this.data) { const v = this.toVox(r.p, r, p.x, p.y), l = this.labelAt(v); if (!this.lock) put(p); this.onTap?.({ vox: v, label: this.hidden.has(l) ? 0 : l, plane: r.p }) }
    }
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up)
    c.addEventListener('pointerleave', () => { if (this.hov) { this.hov = 0; this.touch() } this.onHover?.(0, 0, 0) })
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    c.addEventListener('wheel', (e) => {
      const p = at(e), q = pane(p); if (!q || !this.data) return
      e.preventDefault()
      if (q.p === 'volume') { this.vz.to = clamp(this.vz.to * Math.exp(-e.deltaY * 0.001), 0.4, 5); this.touch(); return }
      if (e.ctrlKey || e.metaKey) { const k = Math.exp(-e.deltaY * 0.004), was = this.z[q.p]; this.z[q.p] = clamp(was * k, 0.6, 12); const f = this.z[q.p] / was, cx = p.x - q.x - q.w / 2, cy = p.y - q.y - q.h / 2; this.pan[q.p] = [cx - (cx - this.pan[q.p][0]) * f, cy - (cy - this.pan[q.p][1]) * f]; this.touch(); return }
      acc += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY; const n = Math.trunc(acc / 34); if (n) { acc -= n * 34; this.slice(q.p, -clamp(n, -6, 6)) }
    }, { passive: false })
  }
}
