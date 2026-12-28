/** Builds practice questions. Everything here is seeded, so a refreshed page rebuilds the same session. */
import type { Plate } from '../content/plates'
import type { Region, Sys } from './body'
import type { QItem, Session } from './db'

export type Way = 'find' | 'name'
export type Q = { id: string; kind: '3d' | 'scan' | 'plate'; way: Way; name: string; region: Region; options: string[]
  /** structure slug, scan id or plate id */ ref: string; /** scan label or plate pin */ at?: number; /** related 3D structure */ slug?: string }
export type Answer = { ok: boolean; given: string; skipped?: boolean }
type Rnd = () => number

export const shuffle = <T,>(l: readonly T[], r: Rnd) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [a[i], a[k]] = [a[k]!, a[i]!] } return a }
/** Three believable wrong answers: the closest pool first, then wider ones, never a duplicate of the right one. */
export function options(right: string, pools: string[][], r: Rnd, n = 4) {
  const seen = new Set([right.toLowerCase()]), out: string[] = []
  for (const p of pools) for (const x of shuffle(p, r)) { if (out.length >= n - 1) break; const k = x.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(x) } }
  return shuffle([right, ...out], r)
}
const wayOf = (w: Way | 'both', i: number): Way => (w === 'both' ? (i % 2 ? 'name' : 'find') : w)

type T = { slug: string; name: string; sys: Sys; reg: Region }
const ASK = new Set<Sys>(['muscle', 'bone', 'nerve', 'artery', 'vein', 'respiratory', 'digestive', 'urinary', 'endocrine', 'heart', 'brain', 'joint'])
/** Weak spots come first, then structures with a written entry, then the rest of the region. */
export function from3d(list: T[], o: { regions: Region[]; n: number; way: Way | 'both'; weak?: string[]; written: (slug: string) => string | undefined }, r: Rnd): Q[] {
  const pool = list.filter((t) => o.regions.includes(t.reg) && ASK.has(t.sys)), weak = new Set(o.weak), nm = (t: T) => o.written(t.slug) ?? t.name, seen = new Set<string>()
  const rank = shuffle(pool, r).sort((a, b) => +weak.has(b.slug) - +weak.has(a.slug) || +!!o.written(b.slug) - +!!o.written(a.slug)).filter((t) => { const k = nm(t); return !seen.has(k) && !!seen.add(k) }).slice(0, o.n)
  return shuffle(rank, r).map((t, i) => ({ id: `3d-${t.slug}`, kind: '3d', way: wayOf(o.way, i), name: nm(t), region: t.reg, ref: t.slug, slug: t.slug, options: options(nm(t), [pool.filter((x) => x.sys === t.sys && x.reg === t.reg && o.written(x.slug)).map(nm), pool.filter((x) => x.sys === t.sys && x.reg === t.reg).map(nm), pool.filter((x) => x.sys === t.sys).map(nm), pool.map(nm)], r) }))
}
type L = { l: number; title: string; name: string; slug?: string; ml: number }
export function fromScan(scan: string, region: Region, labels: L[], o: { n: number; way: Way | 'both' }, r: Rnd): Q[] {
  // very small labels are unfair to hit with a finger
  const big = labels.filter((l) => l.ml >= 0.6), use = big.length >= o.n ? big : labels
  return shuffle(use, r).slice(0, o.n).map((l, i) => { const w = wayOf(o.way, i); return { id: `scan-${scan}-${l.l}`, kind: 'scan', way: w, name: w === 'find' ? l.title : l.name, region, ref: scan, at: l.l, slug: l.slug, options: options(l.name, [use.map((x) => x.name)], r) } })
}
export function fromPlate(p: Pick<Plate, 'id' | 'region' | 'pins'>, o: { n: number; way: Way | 'both' }, r: Rnd, slug: (n: string) => string | undefined): Q[] {
  return shuffle(p.pins.map((x, i) => ({ n: x.n, i })), r).slice(0, o.n).map((x, k) => ({ id: `plate-${p.id}-${x.i}`, kind: 'plate', way: wayOf(o.way, k), name: x.n, region: p.region, ref: p.id, at: x.i, slug: slug(x.n), options: options(x.n, [p.pins.map((q) => q.n)], r) }))
}
/** Keep questions about the same scan or plate together, so the picture loads once. */
export const group = (q: Q[]) => { const k = [...new Set(q.map((x) => (x.kind === '3d' ? '3d' : x.ref)))]; return [...q].sort((a, b) => k.indexOf(a.kind === '3d' ? '3d' : a.ref) - k.indexOf(b.kind === '3d' ? '3d' : b.ref)) }

export function grade(id: string, title: string, mode: string, qs: Q[], as: Answer[], seconds: number, now: number): Session {
  const items: QItem[] = qs.slice(0, as.length).map((q, i) => ({ prompt: q.name, ref: q.kind === '3d' ? q.ref : `${q.kind}:${q.ref}:${q.at}${q.slug ? `:${q.slug}` : ''}`, answer: q.name, given: as[i]!.given, ok: as[i]!.ok, kind: q.kind, region: q.region }))
  return { id, at: now, mode, title, total: items.length, correct: items.filter((x) => x.ok).length, seconds: Math.round(seconds), items }
}
/** Mastery moves towards the session score; long sessions move it further, one lucky answer barely does. */
export function shift(m: Record<Region, number>, items: Pick<QItem, 'ok' | 'region'>[]) {
  const o = { ...m }
  for (const r of new Set(items.map((x) => x.region))) { const l = items.filter((x) => x.region === r), s = l.filter((x) => x.ok).length / l.length, k = l.length / (l.length + 18); o[r] = Math.min(0.99, Math.max(0.02, (o[r] ?? 0.3) * (1 - k) + s * k)) }
  return o
}
/** What is still being missed: wrong answers with no later right answer to the same thing. */
export function mistakes(sessions: Session[]) {
  const m = new Map<string, QItem & { times: number; at: number }>()
  for (const s of [...sessions].sort((a, b) => a.at - b.at)) for (const x of s.items) { const k = refOf(x.ref).key; if (x.ok) m.delete(k); else m.set(k, { ...x, times: (m.get(k)?.times ?? 0) + 1, at: s.at }) }
  return [...m.values()].sort((a, b) => b.times - a.times || b.at - a.at)
}
/** Where a stored answer points: `slug`, or `scan:id:label:slug`, or `plate:id:pin:slug`. */
export function refOf(ref: string) {
  const p = ref.split(':'); if (p.length < 3) return { kind: '3d' as const, slug: ref, key: ref, href: `/atlas?s=${ref}` }
  const [kind, id, at, slug] = p as [string, string, string, string?]
  return { kind: kind as 'scan' | 'plate', id, at: +at, slug, key: slug ?? `${kind}:${id}:${at}`, href: kind === 'scan' ? `/scans/${id}?l=${at}` : `/plates/${id}` }
}
