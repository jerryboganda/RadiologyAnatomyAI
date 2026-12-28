import { describe, expect, it } from 'vitest'
import { addDays, buildPlan, daysUntil, followUp, iso, type PlanDay } from '../src/lib/plan'
import { from3d, fromPlate, fromScan, grade, mistakes, options, refOf, shift } from '../src/lib/quiz'
import { labelTitle, nameLabel } from '../src/lib/scans'
import { interval, recall, review } from '../src/lib/srs'
import { caseScore, nearest } from '../src/lib/score'
import type { Region } from '../src/lib/body'

const rng = (a: number) => () => { a = (a * 16807) % 2147483647; return a / 2147483647 }, DAY = 86_400_000, now = new Date(2026, 11, 28, 9).getTime()
const mastery = { head: 0.42, neck: 0.31, thorax: 0.66, back: 0.38, abdomen: 0.54, pelvis: 0.22, 'upper-limb': 0.71, 'lower-limb': 0.47 } as Record<Region, number>

describe('spaced repetition', () => {
  it('waits longer after an easier answer', () => { const d = ([1, 2, 3, 4] as const).map((g) => review(undefined, g, now).due); expect(d).toEqual([...d].sort((a, b) => a - b)); expect(new Set(d).size).toBeGreaterThan(2) })
  it('stretches the gap with every success and shortens it after a miss', () => { let m = review(undefined, 3, now); const g: number[] = [m.due - now]; for (let i = 0; i < 5; i++) { const t = m.due; m = review(m, 3, t); g.push(m.due - t) } expect(g).toEqual([...g].sort((a, b) => a - b)); const t = m.due, miss = review(m, 1, t); expect(miss.due - t).toBeLessThan(DAY); expect(miss.lapses).toBe(m.lapses + 1); expect(miss.s).toBeLessThan(m.s) })
  it('predicts about 90 % recall when a card comes due', () => { expect(interval(10)).toBeCloseTo(10, 0); expect(recall(10, 10)).toBeCloseTo(0.9, 2); expect(recall(0, 10)).toBe(1) })
})
describe('study plan', () => {
  const base = { today: new Date(2026, 11, 28), days: 14, exam: '2027-02-12', minutes: 35, restDays: [0], focus: ['neck', 'thorax', 'abdomen'] as Region[], mastery, dueByDay: Array(14).fill(8) as number[] }
  it('keeps rest days free, stays inside the time and visits every focus region', () => { const p = buildPlan(base); expect(p.length).toBe(14); for (const d of p) { if (new Date(`${d.date}T12:00`).getDay() === 0) expect(d.tasks).toEqual([]); else expect(d.tasks.reduce((s, t) => s + t.minutes, 0)).toBeLessThanOrEqual(35) } expect(new Set(p.flatMap((d) => d.tasks.filter((t) => t.kind === 'learn').map((t) => t.region)))).toEqual(new Set(base.focus)) })
  it('stops at the exam and never plans a negative day', () => { expect(buildPlan({ ...base, exam: '2027-01-02' }).length).toBe(5); expect(buildPlan({ ...base, exam: '2020-01-01' }).length).toBe(1) })
  it('counts days across a clock change and a year end', () => { expect(daysUntil('2027-01-01', new Date(2026, 11, 31, 23))).toBe(1); expect(iso(addDays(new Date(2027, 2, 27), 2))).toBe('2027-03-29') })
  it('adds missed questions to the next study day, once', () => { const days: PlanDay[] = [{ date: '2026-12-28', tasks: [] }, { date: '2026-12-29', tasks: [] }, ...buildPlan({ ...base, today: new Date(2026, 11, 30), days: 1 })]; expect(followUp(days, 0, 'neck', '2026-12-28')).toBeUndefined(); expect(followUp(days, 2, 'neck', '2026-12-28')).toBe('2026-12-30'); followUp(days, 3, 'neck', '2026-12-28'); const f = days[2]!.tasks.filter((t) => t.id.endsWith('fix')); expect(f.length).toBe(1); expect(f[0]!.title).toBe('Go over 5 you missed') })
})
describe('questions', () => {
  it('offers four different options with the right one among them', () => { for (let i = 1; i < 60; i++) { const o = options('A', [['A', 'b'], ['B', 'c', 'd', 'e']], rng(i)); expect(o.length).toBe(4); expect(o).toContain('A'); expect(new Set(o.map((x) => x.toLowerCase())).size).toBe(4) } })
  const list = Array.from({ length: 20 }, (_, i) => ({ slug: `m${i}`, name: `Muscle ${i}`, sys: 'muscle' as const, reg: (i % 2 ? 'neck' : 'thorax') as Region }))
  it('puts weak spots in first and repeats for the same seed', () => { const o = { regions: ['neck'] as Region[], n: 5, way: 'both' as const, weak: ['m7'], written: () => undefined }, a = from3d(list, o, rng(9)); expect(a.length).toBe(5); expect(a.some((q) => q.ref === 'm7')).toBe(true); expect(a.every((q) => q.region === 'neck')).toBe(true); expect(from3d(list, o, rng(9))).toEqual(a) })
  it('asks about scan labels and plate pins', () => { const s = fromScan('thorax', 'thorax', [1, 2, 3, 4, 5].map((l) => ({ l, title: `L${l}, left`, name: `L${l}`, ml: l === 1 ? 0.1 : 5 })), { n: 4, way: 'name' }, rng(3)); expect(s.map((q) => q.at)).not.toContain(1); expect(s.every((q) => q.options.includes(q.name))).toBe(true); expect(fromPlate({ id: 'p', region: 'head', pins: [{ n: 'x', x: 1, y: 1 }, { n: 'y', x: 2, y: 2 }] }, { n: 9, way: 'find' }, rng(2), () => undefined).length).toBe(2) })
  it('forgets a mistake once it is answered right', () => { const q = from3d(list, { regions: ['neck'], n: 2, way: 'name', written: () => undefined }, rng(4)), bad = grade('s1', 't', '3d', q, [{ ok: false, given: 'z' }, { ok: false, given: 'z' }], 9, now), good = grade('s2', 't', '3d', q, [{ ok: true, given: q[0]!.name }], 9, now + 5); expect(mistakes([bad]).length).toBe(2); expect(mistakes([good, bad]).map((m) => m.answer)).toEqual([q[1]!.name]); expect(good.total).toBe(1) })
  it('moves mastery towards the score, within bounds', () => { const up = shift(mastery, Array(12).fill({ ok: true, region: 'pelvis' })); expect(up.pelvis).toBeGreaterThan(mastery.pelvis); expect(up.head).toBe(mastery.head); let m = mastery; for (let i = 0; i < 60; i++) m = shift(m, Array(20).fill({ ok: true, region: 'pelvis' })); expect(m.pelvis).toBeLessThanOrEqual(0.99) })
  it('reads stored references', () => { expect(refOf('liver')).toMatchObject({ kind: '3d', href: '/atlas?s=liver' }); expect(refOf('scan:thorax:12:left-atrium')).toMatchObject({ kind: 'scan', at: 12, slug: 'left-atrium', href: '/scans/thorax?l=12' }); expect(refOf('plate:37-1:4')).toMatchObject({ kind: 'plate', key: 'plate:37-1:4' }) })
})
describe('scan names', () => {
  it('reads sides, ribs, vertebrae and lobes', () => { expect(labelTitle('kidney_left')).toBe('Kidney, left'); expect(nameLabel('lung_middle_lobe_right')).toMatchObject({ side: 'r' }); expect(nameLabel('lung_middle_lobe_right').name.toLowerCase()).toContain('middle lobe'); expect(labelTitle('rib_left_11').toLowerCase()).toContain('eleventh rib'); expect(labelTitle('vertebrae_L4')).toMatch(/L4/) })
})
describe('case scoring', () => {
  it('finds the nearest voxel of a wanted label and gives up outside the window', () => { const dim: [number, number, number] = [10, 10, 10], lab = new Uint8Array(1000); lab[5 + 5 * 10 + 5 * 100] = 3; expect(nearest(lab, dim, [1, 1, 1], [5, 5, 5], [3], 6)).toBe(0); expect(nearest(lab, dim, [1, 1, 1], [5, 8, 5], [3], 6)).toBeCloseTo(3, 1); expect(nearest(lab, dim, [1, 1, 1], [0, 0, 0], [3], 3)).toBeGreaterThan(3) })
  it('is a function', () => { expect(typeof caseScore).toBe('function') })
})
