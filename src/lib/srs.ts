/** Spaced repetition scheduler: the published FSRS-4.5 formulas with their default weights. */
export type Grade = 1 | 2 | 3 | 4
export type Memory = { s: number; d: number; last: number; due: number; reps: number; lapses: number }
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755]
export const DAY = 86_400_000
const F = 19 / 81
const cl = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
/** Chance of recalling a card `t` days after its last review. */
export const recall = (t: number, s: number) => Math.pow(1 + (F * Math.max(0, t)) / s, -0.5)
export const interval = (s: number, keep = 0.9) => cl(Math.round((s / F) * (Math.pow(keep, -2) - 1)), 1, 3650)
const d0 = (g: number) => cl(W[4]! - (g - 3) * W[5]!, 1, 10)
export function review(m: Memory | undefined, g: Grade, now: number): Memory {
  if (!m) { const s = W[g - 1]!; return { s, d: d0(g), last: now, due: now + (g === 1 ? 10 * 60_000 : interval(s) * DAY), reps: 1, lapses: g === 1 ? 1 : 0 } }
  const r = recall((now - m.last) / DAY, m.s)
  const d = cl(W[7]! * d0(3) + (1 - W[7]!) * (m.d - W[6]! * (g - 3)), 1, 10)
  const s = g === 1
    ? Math.min(m.s, W[11]! * Math.pow(m.d, -W[12]!) * (Math.pow(m.s + 1, W[13]!) - 1) * Math.exp(W[14]! * (1 - r)))
    : m.s * (Math.exp(W[8]!) * (11 - m.d) * Math.pow(m.s, -W[9]!) * (Math.exp(W[10]! * (1 - r)) - 1) * (g === 2 ? W[15]! : 1) * (g === 4 ? W[16]! : 1) + 1)
  return { s: Math.max(0.1, s), d, last: now, due: now + (g === 1 ? 10 * 60_000 : interval(s) * DAY), reps: m.reps + 1, lapses: m.lapses + (g === 1 ? 1 : 0) }
}
export const nextLabel = (m: Memory | undefined, g: Grade, now: number) => { const d = (review(m, g, now).due - now) / DAY; return d < 0.04 ? '10 min' : d < 30 ? `${Math.round(d)} d` : d < 365 ? `${Math.round(d / 30)} mo` : `${(d / 365).toFixed(1)} y` }
