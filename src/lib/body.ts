import { createSignal } from 'solid-js'

export type Sys = 'artery' | 'attachment' | 'bone' | 'brain' | 'digestive' | 'endocrine' | 'fascia' | 'genital' | 'heart' | 'joint' | 'lymph' | 'muscle' | 'nerve' | 'respiratory' | 'sense' | 'skin' | 'urinary' | 'vein'
export type Region = 'head' | 'neck' | 'thorax' | 'back' | 'abdomen' | 'pelvis' | 'upper-limb' | 'lower-limb'
export type Side = '' | 'l' | 'r'
export type Structure = {
  i: number; name: string; side: Side; kind: string; sys: Sys; reg: Region; path: string[]; variant: boolean
  ta: string; latin: string; actions: string[]; corrected: boolean; nerves: string[]
  bb: [number, number, number, number, number, number]; depth: number; ch: string; first: number; count: number; c: [number, number, number]
  slug: string; band: number; peel: number
}
/** One named thing in the library: usually a left and right mesh, sometimes a single midline one. */
export type Topic = { slug: string; name: string; latin: string; sys: Sys; reg: Region; ids: number[]; path: string[]; nerves: string[]; actions: string[] }

export let B: Structure[] = []
export const topics = new Map<string, Topic>()
export const topicList: Topic[] = []
const [ready, setReady] = createSignal(false)
const [failed, setFailed] = createSignal<string>()
export { ready as bodyReady, failed as bodyError }

export const BANDS = [
  { id: 'skin', label: 'Skin', token: '--tissue-skin' },
  { id: 'fascia', label: 'Fascia', token: '--tissue-fascia' },
  { id: 'superficial', label: 'Superficial muscles', token: '--tissue-muscle' },
  { id: 'deep', label: 'Deep muscles', token: '--tissue-deep' },
  { id: 'vessels', label: 'Vessels', token: '--tissue-artery' },
  { id: 'nerves', label: 'Nerves', token: '--tissue-nerve' },
  { id: 'organs', label: 'Organs', token: '--tissue-organ' },
  { id: 'bone', label: 'Skeleton', token: '--tissue-bone' },
] as const
export const PEEL_MAX = 7
/** The layer the scrubber stands on: a whole number is the middle of its block. */
export const bandAt = (peel: number) => Math.min(PEEL_MAX, Math.max(0, Math.floor(peel + 0.5)))

export const SYSTEMS: { id: string; label: string; sys: Sys[]; token: string }[] = [
  { id: 'skeleton', label: 'Bones', sys: ['bone'], token: '--tissue-bone' },
  { id: 'joints', label: 'Joints and ligaments', sys: ['joint'], token: '--tissue-fascia' },
  { id: 'muscles', label: 'Muscles', sys: ['muscle'], token: '--tissue-muscle' },
  { id: 'fascia', label: 'Fascia', sys: ['fascia'], token: '--tissue-fascia' },
  { id: 'arteries', label: 'Arteries and heart', sys: ['artery', 'heart'], token: '--tissue-artery' },
  { id: 'veins', label: 'Veins', sys: ['vein'], token: '--tissue-vein' },
  { id: 'lymph', label: 'Lymph nodes', sys: ['lymph'], token: '--c3' },
  { id: 'nerves', label: 'Nerves and senses', sys: ['nerve', 'sense'], token: '--tissue-nerve' },
  { id: 'brain', label: 'Brain', sys: ['brain'], token: '--tissue-skin' },
  { id: 'organs', label: 'Organs', sys: ['respiratory', 'digestive', 'urinary', 'genital', 'endocrine'], token: '--tissue-organ' },
  { id: 'skin', label: 'Skin', sys: ['skin'], token: '--tissue-skin' },
]
export const REGIONS: { id: Region; label: string }[] = [
  { id: 'head', label: 'Head' }, { id: 'neck', label: 'Neck' }, { id: 'thorax', label: 'Thorax' }, { id: 'back', label: 'Back' },
  { id: 'abdomen', label: 'Abdomen' }, { id: 'pelvis', label: 'Pelvis' }, { id: 'upper-limb', label: 'Upper limb' }, { id: 'lower-limb', label: 'Lower limb' },
]
export const SYS_LABEL: Record<Sys, string> = { artery: 'Artery', attachment: 'Attachment', bone: 'Bone', brain: 'Brain', digestive: 'Digestive organ', endocrine: 'Endocrine gland', fascia: 'Fascia', genital: 'Reproductive organ', heart: 'Heart', joint: 'Joint', lymph: 'Lymph node', muscle: 'Muscle', nerve: 'Nerve', respiratory: 'Airway and lung', sense: 'Sense organ', skin: 'Surface region', urinary: 'Urinary organ', vein: 'Vein' }
export const regionLabel = (r: Region) => REGIONS.find((x) => x.id === r)!.label

export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

type Raw = { S: string[]; SYS: Sys[]; REG: Region[]; CH: string[]; R: [string, number, string, number, number, number[], number, string, string, number[], number, number[], number[], number, number, number, number, [number, number, number]][] }

const ORGAN = new Set<Sys>(['respiratory', 'digestive', 'urinary', 'genital', 'endocrine', 'heart'])
const bandOf = (s: Sys): number => s === 'skin' ? 0 : s === 'fascia' ? 1 : s === 'muscle' ? 2 : s === 'artery' || s === 'vein' || s === 'lymph' ? 4 : s === 'nerve' || s === 'sense' ? 5 : ORGAN.has(s) ? 6 : 7

export function ingest(d: Raw) {
  B = d.R.map((r, i) => ({
    i, name: r[0], side: (['', 'l', 'r'] as const)[r[1]]!, kind: r[2], sys: d.SYS[r[3]] === 'brain' && /^nerve |\bnerve$/i.test(r[0]) ? 'nerve' : d.SYS[r[3]]!, reg: d.REG[r[4]]!, path: r[5].map((x) => d.S[x]!).reverse(), variant: !!r[6],
    ta: r[7], latin: r[8] || r[0], actions: r[9].map((x) => d.S[x]!), corrected: !!r[10], nerves: r[11].map((x) => d.S[x]!),
    bb: r[12].map((v) => v / 1000) as Structure['bb'], depth: r[13], ch: d.CH[r[14]]!, first: r[15], count: r[16], c: r[17], slug: slugify(r[0]), band: bandOf(d.SYS[r[3]]!), peel: 0,
  }))
  // split muscles into superficial and deep inside each region, then rank every band by depth so it peels as a wave
  const med = new Map<Region, number>()
  for (const g of REGIONS) { const v = B.filter((s) => s.sys === 'muscle' && s.reg === g.id).map((s) => s.depth).sort((a, b) => a - b); med.set(g.id, v[Math.floor(v.length * 0.45)] ?? 10) }
  for (const s of B) if (s.sys === 'muscle' && s.depth > med.get(s.reg)!) s.band = 3
  for (let b = 0; b < 8; b++) {
    const v = B.filter((s) => s.band === b)
    // depth leads, height gives the wave a direction
    const key = (s: Structure) => s.depth * 0.7 + (1.8 - s.c[2]) * 14
    v.sort((a, z) => key(a) - key(z)).forEach((s, k) => { s.peel = b + 0.72 * (k / Math.max(1, v.length - 1)) })
  }
  topics.clear(); topicList.length = 0
  for (const s of B) {
    if (s.kind) continue
    let t = topics.get(s.slug)
    if (!t) { t = { slug: s.slug, name: s.name, latin: s.latin, sys: s.sys, reg: s.reg, ids: [], path: s.path, nerves: s.nerves, actions: s.actions }; topics.set(s.slug, t); topicList.push(t) }
    t.ids.push(s.i)
  }
  topicList.sort((a, b) => a.name.localeCompare(b.name))
}

let pending: Promise<void> | undefined
export const loadBody = () => (pending ??= fetch('/data/body/structures.json').then((r) => { if (!r.ok) throw new Error(`structure list: ${r.status}`); return r.json() as Promise<Raw> }).then((d) => { ingest(d); setReady(true) }).catch((e) => { pending = undefined; setFailed(String(e)); throw e }))

/** Learner-friendly forms: drop trailing "muscle", unify spelling. */
const NORM: [RegExp, string][] = [[/\bmuscles?\b/g, ''], [/oesoph/g, 'esoph'], [/coeliac/g, 'celiac'], [/haem/g, 'hem'], [/fibular(is)?/g, 'peroneal'], [/peroneus/g, 'peroneal'], [/scalenus/g, 'scalene'], [/anterior\b/g, 'ant'], [/posterior\b/g, 'post']]
export const normal = (s: string) => { let x = s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); for (const [a, b] of NORM) x = x.replace(a, b); return x.replace(/[^a-z0-9]+/g, ' ').trim() }

const cache = new WeakMap<object, string>()
const key = (t: Topic) => { let k = cache.get(t); if (!k) cache.set(t, (k = `${normal(t.name)}|${normal(t.latin)}`)); return k }
/** Lower is better; Infinity means no match. */
export function score(hay: string, q: string) {
  if (!q) return Infinity
  const parts = hay.split('|')
  let best = Infinity
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!, pen = i * 2
    if (p === q) best = Math.min(best, pen)
    else if (p.startsWith(q)) best = Math.min(best, 1 + pen + p.length / 100)
    else if (` ${p}`.includes(` ${q}`)) best = Math.min(best, 3 + pen + p.length / 100)
    else if (p.includes(q)) best = Math.min(best, 6 + pen + p.length / 100)
    else if (q.split(' ').every((w) => p.includes(w))) best = Math.min(best, 8 + pen + p.length / 100)
  }
  return best
}
const WEIGHT: Partial<Record<Sys, number>> = { skin: 2.4, lymph: 1.2, fascia: 1, joint: 0.6 }
export function searchTopics(query: string, limit = 20, boost?: (t: Topic) => boolean) {
  const q = normal(query)
  if (!q) return []
  const out: [number, Topic][] = []
  for (const t of topicList) { const s = score(key(t), q); if (s < Infinity) out.push([s + (WEIGHT[t.sys] ?? 0) - (boost?.(t) ? 1.5 : 0), t]) }
  return out.sort((a, b) => a[0] - b[0]).slice(0, limit).map((x) => x[1])
}
export const byName = (n: string) => topics.get(slugify(n))
export const topicOf = (id: number) => topics.get(B[id]!.slug)
export const sideName = (s: Side) => (s === 'l' ? 'Left' : s === 'r' ? 'Right' : '')
export const fullName = (s: Structure) => (s.side ? `${s.name}, ${s.side === 'l' ? 'left' : 'right'}` : s.name)
/** Attachment meshes that belong to a muscle. */
export const attachmentsOf = (t: Topic) => B.filter((s) => s.kind && s.sys === 'attachment' && (s.slug === t.slug || t.slug.includes(s.slug) || s.slug.includes(t.slug.replace(/-muscle$/, ''))))
export function boundsOf(ids: Iterable<number>) {
  const o = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (const i of ids) { const b = B[i]!.bb; for (let k = 0; k < 3; k++) { o[k] = Math.min(o[k]!, b[k]!); o[k + 3] = Math.max(o[k + 3]!, b[k + 3]!) } }
  return o as Structure['bb']
}
/** Structures whose boxes sit closest to this one; a cheap, honest neighbour list. */
export function neighbours(t: Topic, n = 8) {
  const a = B[t.ids.find((i) => B[i]!.side === 'r') ?? t.ids[0]!]!
  const gap = (b: Structure) => { let d = 0; for (let k = 0; k < 3; k++) d += Math.max(0, b.bb[k]! - a.bb[k + 3]!, a.bb[k]! - b.bb[k + 3]!) ** 2; return Math.sqrt(d) + 0.18 * Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]) }
  const seen = new Set([t.slug]), out: Topic[] = []
  for (const s of B.filter((b) => !b.kind && !b.variant && b.side !== (a.side === 'r' ? 'l' : 'r') && !['skin', 'fascia', 'lymph'].includes(b.sys)).map((b) => [gap(b), b] as const).sort((x, y) => x[0] - y[0])) {
    if (seen.has(s[1].slug)) continue
    seen.add(s[1].slug); out.push(topics.get(s[1].slug)!)
    if (out.length >= n) break
  }
  return out
}
