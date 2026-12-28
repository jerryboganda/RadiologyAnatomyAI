import type { Region } from './body'
export type PlanTask = { id: string; kind: 'review' | 'learn' | 'scan' | 'plate' | 'physio' | 'test'; title: string; minutes: number; region: Region; href: string; done: boolean; count?: number }
export type PlanDay = { date: string; tasks: PlanTask[] }
export type PlanInput = { today: Date; days: number; exam: string; minutes: number; restDays: number[]; focus: Region[]; mastery: Record<Region, number>; dueByDay: number[] }

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() + n); return x }
export const daysUntil = (s: string, from = new Date()) => Math.round((addDays(new Date(`${s}T12:00:00`), 0).getTime() - addDays(from, 0).getTime()) / 86_400_000)

/** Study days in a row up to today. Today may still be ahead, and a planned day off does not break the run. */
export function streak(active: string[], rest: number[], today = new Date()): number {
  const on = new Set(active); let n = 0
  for (let k = 0; ; k++) { const d = addDays(today, -k); if (on.has(iso(d))) n++; else if (k && !rest.includes(d.getDay())) return n }
}
/** Put what was just missed on the next study day, once, and say which day that is. */
export function followUp(days: PlanDay[], missed: number, region: Region, today: string): string | undefined {
  const d = missed ? days.find((x) => x.date > today && x.tasks.length) : undefined; if (!d) return
  const id = `${d.date}-fix`, old = d.tasks.find((t) => t.id === id), n = missed + (old?.count ?? 0), t: PlanTask = { id, kind: 'test', title: `Go over ${n} you missed`, minutes: Math.max(3, Math.ceil(n * 0.5)), region, href: '/practice/run?mode=mistakes', done: false, count: n }
  if (old) Object.assign(old, t); else d.tasks.push(t)
  return d.date
}

const LEARN: Record<Region, [string, string]> = {
  head: ['Muscles of facial expression', '/atlas?region=head'], neck: ['Triangles of the neck', '/atlas?region=neck'], thorax: ['Heart and great vessels', '/atlas?region=thorax'], back: ['Vertebral column', '/atlas?region=back'],
  abdomen: ['Coeliac trunk and its branches', '/atlas?region=abdomen'], pelvis: ['Pelvic floor', '/atlas?region=pelvis'], 'upper-limb': ['Brachial plexus', '/atlas?region=upper-limb'], 'lower-limb': ['Femoral triangle', '/atlas?region=lower-limb'],
}
const SCAN: Record<Region, string> = { head: 'brain-lobes', neck: 'head-neck', thorax: 'thorax', back: 'spine', abdomen: 'abdomen', pelvis: 'pelvis', 'upper-limb': 'thorax', 'lower-limb': 'pelvis' }

/**
 * Fill each study day: due reviews first (they decay), then the weakest focus region, then image practice.
 * Regions rotate by need, where need grows with low mastery and with days since the region was last scheduled.
 */
export function buildPlan(p: PlanInput): PlanDay[] {
  const left = Math.max(1, daysUntil(p.exam, p.today)), out: PlanDay[] = []
  const since = Object.fromEntries(p.focus.map((r) => [r, 3])) as Record<Region, number>
  for (let i = 0; i < Math.min(p.days, left); i++) {
    const d = addDays(p.today, i), date = iso(d), tasks: PlanTask[] = []
    if (p.restDays.includes(d.getDay())) { out.push({ date, tasks }); continue }
    const id = (k: string) => `${date}-${k}`
    let m = p.minutes
    const r = [...p.focus].sort((a, b) => (1 - p.mastery[b]!) * (1 + since[b]! * 0.35) - (1 - p.mastery[a]!) * (1 + since[a]! * 0.35))[0] ?? 'thorax'
    for (const k of p.focus) since[k]!++
    since[r] = 0
    const due = p.dueByDay[i] ?? 8
    if (due > 0) { const t = Math.min(m, Math.max(3, Math.round(due * 0.25))); tasks.push({ id: id('review'), kind: 'review', title: `Review ${due} ${due === 1 ? 'card' : 'cards'}`, minutes: t, region: r, href: '/practice/cards', done: false, count: due }); m -= t }
    if (left - i <= 3 || (i + 1) % 7 === 0) { if (m >= 8) { const t = Math.min(m, 20); tasks.push({ id: id('test'), kind: 'test', title: 'Mixed test, all focus regions', minutes: t, region: r, href: '/practice/build?mode=mixed', done: false }); m -= t } }
    else if (m >= 8) { const t = Math.min(m, Math.max(8, Math.round(p.minutes * 0.45))); tasks.push({ id: id('learn'), kind: 'learn', title: LEARN[r][0], minutes: t, region: r, href: LEARN[r][1], done: false }); m -= t }
    if (m >= 5) { const t = Math.min(m, 12), scan = i % 3 !== 2; tasks.push({ id: id('img'), kind: scan ? 'scan' : 'physio', title: scan ? `Find ${r.replace('-', ' ')} structures on a scan` : 'One physiology lesson', minutes: t, region: r, href: scan ? `/practice/run?mode=scan&scan=${SCAN[r]}` : '/physiology', done: false }) }
    out.push({ date, tasks })
  }
  return out
}
