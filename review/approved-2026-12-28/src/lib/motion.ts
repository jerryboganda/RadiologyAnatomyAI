import { isReduced } from './settings'

/** One shared frame loop. A subscriber stays on it while it returns true. */
type Tick = (dt: number, now: number) => boolean
const subs = new Set<Tick>()
let raf = 0
let last = 0
const loop = (now: number) => {
  const dt = Math.min(0.05, (now - last) / 1000 || 1 / 60)
  last = now
  for (const f of [...subs]) if (!f(dt, now)) subs.delete(f)
  raf = subs.size ? requestAnimationFrame(loop) : 0
}
export function run(f: Tick) {
  subs.add(f)
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop) }
  return () => subs.delete(f)
}

/** Damped spring. Interruptible: change `to` at any time and velocity carries over. */
export class Spring {
  v = 0
  constructor(public x = 0, public to = x, public k = 320, public c = 34) {}
  step(dt: number) {
    if (isReduced()) { this.x = this.to; this.v = 0; return false }
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n
    for (let i = 0; i < n; i++) { this.v += (this.k * (this.to - this.x) - this.c * this.v) * h; this.x += this.v * h }
    if (Math.abs(this.to - this.x) < 1e-3 * Math.max(1, Math.abs(this.to)) && Math.abs(this.v) < 1e-2 * Math.max(1, Math.abs(this.to))) { this.x = this.to; this.v = 0; return false }
    return true
  }
  jump(x: number) { this.x = this.to = x; this.v = 0 }
}

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }

type VT = { finished: Promise<void>; ready: Promise<void>; skipTransition(): void }
let current: VT | undefined
/** Shared-element transition. A new pointer press skips whatever is still playing. */
export async function morph(update: () => unknown, el?: HTMLElement | null, name = 'hero') {
  const start = (document as unknown as { startViewTransition?: (f: () => unknown) => VT }).startViewTransition
  if (!start || isReduced()) { await update(); return }
  current?.skipTransition()
  if (el) el.style.viewTransitionName = name
  const vt = start.call(document, async () => { if (el) el.style.viewTransitionName = ''; await update() })
  current = vt
  const skip = () => vt.skipTransition()
  addEventListener('pointerdown', skip, { once: true, capture: true })
  try { await vt.finished } catch { /* skipped */ } finally {
    removeEventListener('pointerdown', skip, true)
    if (el) el.style.viewTransitionName = ''
    if (current === vt) current = undefined
  }
}
export const frame = () => new Promise<void>((r) => setTimeout(r, 0))
