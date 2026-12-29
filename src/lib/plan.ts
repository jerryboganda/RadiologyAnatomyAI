import type { Region } from './body'
import { modeOf } from './exams'
import { early, levelOf, targetOf } from './level'
export type PlanTask = { id: string; kind: 'review' | 'learn' | 'scan' | 'plate' | 'physio' | 'test' | 'case' | 'exam'; title: string; minutes: number; region: Region; href: string; done: boolean; count?: number; /** what it is about, when that is not a part of the body */ note?: string }
/** A case the plan may use: checked, open to this person and not read yet. */
export type PlanCase = { id: string; title: string; region: Region; specialty: string; modality: string; level: string; minutes: number }
export type PlanDay = { date: string; tasks: PlanTask[] }
export type PlanInput = { today: Date; days: number; exam: string; minutes: number; restDays: number[]; focus: Region[]; mastery: Record<Region, number>; dueByDay: number[] }
export type ReadInput = PlanInput & { stage: string; subs: string[]; target?: string; shelf: PlanCase[] }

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

const cardsOf = (due: number, m: number, date: string, region: Region): PlanTask | undefined => (due > 0 ? { id: `${date}-review`, kind: 'review', title: `Review ${due} ${due === 1 ? 'card' : 'cards'}`, minutes: Math.min(m, Math.max(3, Math.round(due * 0.25))), region, href: '/practice/cards', done: false, count: due } : undefined)

/** In which order somebody meets the cases: two from their own fields, then one from another. Beginners start with the core, consultants with the hard ones. */
export function caseOrder(l: PlanCase[], stage: string, subs: string[]): PlanCase[] {
  const hard = levelOf(stage) === 'consultant', easy = early(stage), rank = (c: PlanCase) => { const k = ['Core', 'Advanced', 'Expert'].indexOf(c.level); return hard ? -k : easy ? k : 0 }
  // the fields take turns, so that one full shelf does not fill two weeks
  const turns = (x: PlanCase[]) => { const by = new Map<string, PlanCase[]>(); for (const c of x) by.set(c.specialty, [...(by.get(c.specialty) ?? []), c]); const rows = [...by.values()].map((r) => r.sort((a, b) => rank(a) - rank(b))), out: PlanCase[] = []; for (let i = 0; rows.some((r) => r[i]); i++) for (const r of rows) if (r[i]) out.push(r[i]!); return out }
  const own = turns(l.filter((c) => subs.includes(c.specialty))), rest = turns(l.filter((c) => !subs.includes(c.specialty))), out: PlanCase[] = []
  while (own.length || rest.length) { out.push(...own.splice(0, own.length ? 2 : 0)); const n = rest.shift(); if (n) out.push(n) }
  return out
}
/** Days for somebody who reads pictures: cards that are due, a case, practice close to their exam, and the body as support. */
export function readingPlan(p: ReadInput): PlanDay[] {
  const path = levelOf(p.stage), aim = targetOf(p.target, path), left = aim.id === 'none' ? p.days : Math.max(1, daysUntil(p.exam, p.today)), out: PlanDay[] = [], queue = caseOrder(p.shelf, p.stage, p.subs); let turn = 0, n = 0
  for (let i = 0; i < Math.min(p.days, left); i++) {
    const d = addDays(p.today, i), date = iso(d), tasks: PlanTask[] = []; if (p.restDays.includes(d.getDay())) { out.push({ date, tasks }); continue }
    const c = queue[n], region = c?.region ?? p.focus[i % Math.max(1, p.focus.length)] ?? 'thorax'; let m = p.minutes; const put = (t: PlanTask | undefined) => { if (t) { tasks.push(t); m -= t.minutes } }
    put({ id: `${date}-five`, kind: 'exam', title: 'Five for today', minutes: 5, region, href: '/practice/exams?mode=daily', done: false, note: 'Mixed pictures' }); put(cardsOf(p.dueByDay[i] ?? 0, Math.max(3, m), date, region))
    if (c && m >= 4) { put({ id: `${date}-case`, kind: 'case', title: c.title, minutes: Math.min(Math.max(4, m), Math.max(4, c.minutes)), region, href: `/cases/${c.id}`, done: false, note: `${c.specialty}, ${c.modality}` }); n++ }
    if (m >= 8) {
      // as many questions as fit, in a size the exam screen offers; a field of their own every other time
      const k = modeOf(aim.modes[turn % aim.modes.length]!), one = (k.secs || 45) / 60, size = [...k.n].reverse().find((x) => x * one <= m) ?? k.n[0]!, sub = p.subs.length && turn % 2 ? p.subs[(turn >> 1) % p.subs.length]! : ''; turn++
      put({ id: `${date}-exam`, kind: 'exam', title: `${k.t}: ${size} ${k.unit[size === 1 ? 0 : 1]}`, minutes: Math.max(4, Math.round(size * one)), region, href: `/practice/exams?mode=${k.id}&n=${size}${sub && k.id !== 'spot' ? `&part=${encodeURIComponent(sub)}` : ''}`, done: false, note: sub && k.id !== 'spot' ? sub : 'All of radiology' })
    }
    if (m >= 6 && path !== 'consultant' && (early(p.stage) || i % 3 === 0)) put({ id: `${date}-learn`, kind: 'learn', title: LEARN[region][0], minutes: Math.min(m, 10), region, href: LEARN[region][1], done: false })
    out.push({ date, tasks })
  }
  return out
}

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
    const t0 = cardsOf(p.dueByDay[i] ?? 8, m, date, r); if (t0) { tasks.push(t0); m -= t0.minutes }
    if (left - i <= 3 || (i + 1) % 7 === 0) { if (m >= 8) { const t = Math.min(m, 20); tasks.push({ id: id('test'), kind: 'test', title: 'Mixed test, all focus regions', minutes: t, region: r, href: '/practice/build?mode=mixed', done: false }); m -= t } }
    else if (m >= 8) { const t = Math.min(m, Math.max(8, Math.round(p.minutes * 0.45))); tasks.push({ id: id('learn'), kind: 'learn', title: LEARN[r][0], minutes: t, region: r, href: LEARN[r][1], done: false }); m -= t }
    if (m >= 5) { const t = Math.min(m, 12), scan = i % 3 !== 2; tasks.push({ id: id('img'), kind: scan ? 'scan' : 'physio', title: scan ? `Find ${r.replace('-', ' ')} structures on a scan` : 'One physiology lesson', minutes: t, region: r, href: scan ? `/practice/run?mode=scan&scan=${SCAN[r]}` : '/physiology', done: false }) }
    out.push({ date, tasks })
  }
  return out
}
