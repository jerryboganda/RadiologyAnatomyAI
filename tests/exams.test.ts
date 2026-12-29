import { describe, expect, it } from 'vitest'
import { answered, clockText, minutes, modeOf, MODES, reading, trust } from '../src/lib/exams'
import { hrefOf, taskHref, whatOf } from '../src/lib/teach'

describe('practice exams', () => {
  it('knows when a question is answered', () => {
    expect(answered('read', {})).toBe(false); expect(answered('read', { normal: false })).toBe(true); expect(answered('read', { normal: true })).toBe(true)
    expect(answered('dx', { pick: 0 })).toBe(true); expect(answered('spot', { sure: 3 })).toBe(false)
    expect(answered('report', { said: [{ text: 'x', ticks: [] }] })).toBe(false); expect(answered('report', { said: [{ text: 'x', ticks: [] }], pick: 2 })).toBe(true)
    expect(answered('oral', { said: [{ text: 'x', ticks: [] }] }, 4)).toBe(false); expect(answered('oral', { said: Array.from({ length: 4 }, () => ({ text: '', ticks: [] })) }, 4)).toBe(true)
  })
  it('tells the time', () => { expect([245_000, 4_500_000, 0, -5, 59_001].map(clockText)).toEqual(['4:05', '1:15:00', '0:00', '0:00', '1:00']); expect([54 * 20, 60, 20].map(minutes)).toEqual(['18 minutes', '1 minute', '1 minute']) })
  it('gives the time that the public formats give', () => { const t = (m: string, n: number) => (modeOf(m).secs * n) / 60; expect([t('spot', 100), t('best', 120), t('short', 25), t('long', 6)]).toEqual([90, 180, 120, 75]); expect(MODES.filter((m) => m.like).every((m) => /^In the style of/.test(m.like!))).toBe(true) })
  it('reads sensitivity and specificity, and nothing where nothing was called', () => { expect(reading({ tp: 8, fn: 2, tn: 9, fp: 3, placed: 6 })).toEqual({ sens: 80, spec: 75, placed: 60 }); expect(reading({ tp: 0, fn: 0, tn: 3, fp: 0, placed: 0 })).toEqual({ sens: null, spec: 100, placed: null }) })
  it('says what certainty is worth only after five answers', () => { expect(trust([{ sure: 3, n: 4, ok: 0 }])).toMatch(/Say how sure/); expect(trust([{ sure: 3, n: 10, ok: 5 }])).toMatch(/wrong more often/); expect(trust([{ sure: 1, n: 10, ok: 8 }])).toMatch(/know more/); expect(trust([{ sure: 3, n: 10, ok: 9 }])).toMatch(/mostly right/) })
})
it('work a teacher sets leads to the right place', () => {
  const a = { id: 'a1', title: 't', mode: 'exam', ref: 'rapid', regions: [], count: 20, due: '', status: 'open' as const, results: {} }, c = { ...a, mode: 'case', ref: 'cxr-001', count: 1 }
  expect([hrefOf(a), taskHref('k1', a), hrefOf(c), taskHref('k1', c)]).toEqual(['/practice/exams?mode=rapid', '/practice/exams?task=k1.a1', '/cases/cxr-001', '/cases/cxr-001'])
  expect([whatOf(a), whatOf(c), whatOf({ mode: 'mixed', count: 5 }, ', neck')]).toEqual(['Rapid reading, 20 examinations', 'One case', 'Mixed, neck, 5 questions'])
})
