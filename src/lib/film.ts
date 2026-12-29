/** Pictures and series as the server prepares them, and the sums behind measuring. Kept apart from the drawing so that they can be tested. */
export type P2 = [number, number]
export type Win = { c: number; w: number }
export type FilmMeta = {
  w: number; h: number; n: number; ch: 1 | 3; ext: 'webp' | 'jpg' | 'gz'; /** what a stored number stands for: (stored + base) * k */ base: number; k: number; win: Win; /** dark means bright in the file */ inv: boolean; rev?: string
  /** size before it was made smaller */ was?: [number, number]; lossy?: boolean; mod?: string
  /** millimetres per point across and down; `detector` when they were measured at the plate and not in the body */ mm?: P2; detector?: boolean; dz?: number; fps?: number
}
export const fileOf = (id: string, m: FilmMeta, f: number) => `/api/media/${id}/f${f}.${m.ext}${m.rev ? `?r=${m.rev}` : ''}`
export const thumbOf = (id: string) => `/api/media/${id}/t.jpg`

/** Puts 16-bit points back together: high bytes, then low bytes, each a step from its left neighbour. */
export function undelta(b: Uint8Array, w: number, h: number): Uint16Array<ArrayBuffer> {
  const n = w * h; if (b.length !== 2 * n) throw new Error('The picture arrived incomplete.')
  const o = new Uint16Array(n)
  for (let y = 0, i = 0; y < h; y++) { let v = y ? o[i - w]! : 0; for (let x = 0; x < w; x++, i++) { v = (v + ((b[i]! << 8) | b[n + i]!)) & 0xffff; o[i] = v } }
  return o
}

const step = (a: P2, b: P2, mm: P2): P2 => [(b[0] - a[0]) * mm[0], (b[1] - a[1]) * mm[1]]
export const lengthOf = (a: P2, b: P2, mm: P2 = [1, 1]) => Math.hypot(...step(a, b, mm))
/** The angle at `v`, 0 to 180 degrees. */
export function angleOf(a: P2, v: P2, b: P2, mm: P2 = [1, 1]) { const p = step(v, a, mm), q = step(v, b, mm); return Math.abs((Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]) * 180) / Math.PI) }
/** The oval that fits in the box between two corners. */
export const ovalOf = (a: P2, b: P2, mm: P2 = [1, 1]) => { const [x, y] = step(a, b, mm); return (Math.PI * Math.abs(x * y)) / 4 }
/** Mean, spread and ends of the values inside an oval. */
export function inOval(a: P2, b: P2, w: number, h: number, at: (x: number, y: number) => number) {
  const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(a[0] - b[0]) / 2, ry = Math.abs(a[1] - b[1]) / 2; let n = 0, s = 0, q = 0, lo = Infinity, hi = -Infinity; if (rx < 0.5 || ry < 0.5) return
  for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(h, cy + ry); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(w, cx + rx); x++) { if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 > 1) continue; const v = at(x, y); n++; s += v; q += v * v; lo = Math.min(lo, v); hi = Math.max(hi, v) }
  return n ? { n, mean: s / n, sd: Math.sqrt(Math.max(0, q / n - (s / n) ** 2)), lo, hi } : undefined
}
/** The words a measurement carries. Without a scale lengths are in points. */
export const big = (v: number, u: string) => `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${u}`
export const wide = (v: number, mm: boolean) => (mm ? (v >= 100 ? `${(v / 100).toFixed(2)} cm²` : `${v.toFixed(1)} mm²`) : `${Math.round(v)} points²`)
export const spread = (s: { mean: number; sd: number } | undefined, ct: boolean) => (s ? `, mean ${Math.round(s.mean)}${ct ? ' HU' : ''}, spread ${Math.round(s.sd)}` : '')
export const NEED = { length: 2, angle: 3, area: 2 } as const
export type Ruler = keyof typeof NEED
export const measures = (t: string): t is Ruler => t in NEED
/** The last measurement in words, for those who do not see it on the picture. */
export const told = <T extends { kind: Ruler }>(e: { marks: T[]; say: (t: T) => string }) => { const t = e.marks.at(-1); return t ? `${{ length: 'Length', angle: 'Angle', area: 'Area' }[t.kind]} ${e.say(t)}` : '' }
export const inside = (p: P2[], [x, y]: P2) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i]!, b = p[j]!; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c } return c }
export const middle = (p: P2[]): P2 => { const x = p.map((q) => q[0]), y = p.map((q) => q[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2] }

/** Only a series keeps the numbers of the scanner. A CT saved as a picture has 256 shades of grey, and those are not Hounsfield units. */
export const inHU = (m: Pick<FilmMeta, 'mod' | 'ext'>) => m.mod === 'CT' && m.ext === 'gz'
/** Windows worth having on a picture. A CT series keeps its usual ones; anything else is seen from its own starting point. */
export function windowsOf(m: FilmMeta, start: Win = m.win, ct: { label: string; c: number; w: number }[] = []): { label: string; c: number; w: number }[] {
  const { c, w } = start, own = [{ label: 'Standard', c, w }]
  return inHU(m) && ct.length ? [...own, ...ct] : [...own, { label: 'High contrast', c, w: w * 0.55 }, { label: 'Low contrast', c, w: w * 1.6 }, { label: 'Dark areas', c: c - w * 0.27, w: w * 0.5 }, { label: 'Bright areas', c: c + w * 0.27, w: w * 0.5 }]
}
