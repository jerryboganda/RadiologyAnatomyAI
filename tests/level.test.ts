import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { early, kindOf, levelOf, regionsFor, SPECIALTIES, stageOf, targetOf, TARGETS, yearOf, YEARS } from '../src/lib/level'
import { caseOrder, iso, type PlanCase, readingPlan } from '../src/lib/plan'
import { REGION_IDS } from '../src/lib/shapes'

const c = (id: string, specialty: string, level = 'Core'): PlanCase => ({ id, title: id, region: 'thorax', specialty, modality: 'X-ray', level, minutes: 6 })
const shelf = [c('c1', 'Chest'), c('c2', 'Chest', 'Expert'), c('c3', 'Chest', 'Advanced'), c('b1', 'Breast'), c('b2', 'Breast', 'Advanced'), c('h1', 'Brain and spine', 'Advanced'), c('h2', 'Brain and spine')]
const base = { today: new Date(2026, 11, 29), days: 14, exam: '2027-03-01', minutes: 40, restDays: [0], focus: ['thorax' as const], mastery: Object.fromEntries(REGION_IDS.map((r) => [r, 0])) as never, dueByDay: [4], shelf, subs: ['Chest'], target: 'frcr2b' }

describe('who somebody is', () => {
  it('knows the level, also of people who joined before the years existed', () => { expect(['Medical student', 'Resident or fellow', 'Radiology trainee, year 3', 'Radiology fellow', 'Consultant radiologist', 'Radiographer', ''].map(levelOf)).toEqual(['student', 'trainee', 'trainee', 'trainee', 'consultant', 'student', 'student']) })
  it('keeps the year on its way through the form', () => { for (const y of YEARS) { const s = stageOf('Radiology trainee', y); expect([kindOf(s), yearOf(s)]).toEqual(['Radiology trainee', y]) } expect(early(stageOf('Radiology trainee', 'Year 2'))).toBe(true); expect(early('Radiology fellow')).toBe(false) })
  it('has a target for everybody', () => { expect([targetOf(undefined).id, targetOf(undefined, 'consultant').id, targetOf('edir').id]).toEqual(['other', 'none', 'edir']); expect(regionsFor(['Breast', 'Chest'])).toEqual(['thorax']); expect(regionsFor([]).length).toBe(3) })
})
it('the server knows the same fields and exams', () => { const l = (f: string, n: string) => [...readFileSync(`server/src/${f}`, 'utf8').split(`const ${n}:`)[1]!.split('];')[0]!.split('= [')[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]); expect(l('casedoc.rs', 'SPECIALTIES')).toEqual(SPECIALTIES); expect(l('shape.rs', 'TARGETS')).toEqual(TARGETS.map((t) => t.id)) })
describe('a plan for somebody who reads pictures', () => {
  it('takes two cases from their own fields, then one from another', () => { expect(caseOrder(shelf, 'Radiology trainee, year 1', ['Chest']).map((x) => x.id)).toEqual(['c1', 'c3', 'b1', 'c2', 'h2', 'b2', 'h1']) })
  it('gives consultants the hard ones first', () => { expect(caseOrder(shelf, 'Consultant radiologist', ['Chest']).map((x) => x.id).slice(0, 3)).toEqual(['c2', 'c3', 'b2']) })
  it('has a new case on every study day, stays near the time and keeps days off free', () => {
    const p = readingPlan({ ...base, stage: 'Radiology trainee, year 1' }), seen = p.flatMap((d) => d.tasks.filter((t) => t.kind === 'case').map((t) => t.href)); expect(p.length).toBe(14); expect(new Set(seen).size).toBe(seen.length); expect(seen.length).toBe(shelf.length)
    for (const d of p) { if (new Date(`${d.date}T12:00`).getDay() === 0) expect(d.tasks).toEqual([]); else { expect(d.tasks[0]!.title).toBe('Five for today'); expect(d.tasks.reduce((s, t) => s + t.minutes, 0)).toBeLessThanOrEqual(46) } }
    expect(p[0]!.date).toBe(iso(base.today)); expect(p.some((d) => d.tasks.some((t) => t.kind === 'learn'))).toBe(true); expect(p.flatMap((d) => d.tasks).filter((t) => t.kind === 'exam' && t.title.startsWith('Short reports')).length).toBeGreaterThan(1)
  })
  it('goes on without an exam date for a consultant, and leaves the atlas out', () => { const p = readingPlan({ ...base, stage: 'Consultant radiologist', target: undefined, exam: '2020-01-01' }); expect(p.length).toBe(14); expect(p.flatMap((d) => d.tasks).some((t) => t.kind === 'learn')).toBe(false); expect(p[0]!.tasks[1]!.kind === 'review' && p[0]!.tasks[2]!.href).toBe('/cases/c2') })
  it('ends at the exam', () => { expect(readingPlan({ ...base, stage: 'Radiology fellow', exam: '2027-01-02' }).length).toBe(4) })
})
