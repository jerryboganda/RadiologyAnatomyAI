import { describe, expect, it } from 'vitest'
import { LESSONS } from '../src/content/lessons'
import { defaults, glom, heart, MODELS, place, readGas, type P } from '../src/content/models'

const go = (id: string, set: P = {}) => MODELS[id]!.run({ ...defaults(MODELS[id]!), ...set })
describe('physiology models', () => {
  it('has a model for every lesson, and finite numbers for every preset', () => {
    for (const l of LESSONS) {
      const m = MODELS[l.id]!; expect(m, l.id).toBeTruthy()
      for (const s of [{}, ...m.presets.map((p) => p.set)]) for (const q of go(l.id, s as P).plots) for (const r of q.series) { expect(r.x.length, l.id).toBe(r.y.length); expect(r.y.every(Number.isFinite), `${l.id} ${r.label}`).toBe(true) }
    }
  })
  it('keeps every control inside its own range', () => { for (const [id, m] of Object.entries(MODELS)) for (const s of [defaults(m), ...m.presets.map((p) => p.set)]) for (const [k, v] of Object.entries(s)) { const p = m.params.find((x) => x.id === k)!; expect(p, `${id} ${k}`).toBeTruthy(); expect(v >= p.min && v <= p.max, `${id} ${k}=${v}`).toBe(true) } })
  it('starts each task unsolved', () => { for (const [id, m] of Object.entries(MODELS)) { const p = defaults(m), o = m.run(p); m.steps.forEach((s, i) => { if (s.done) expect(s.done(o, p), `${id} step ${i + 1}`).toBe(false) }) } })
  it('fires a nerve only above threshold, and never when sodium channels are blocked', () => {
    expect(go('action-potential', { i: 3 }).v.spikes).toBe(0); expect(go('action-potential', { i: 20 }).v.spikes).toBe(1); expect(go('action-potential', { i: 20 }).v.peak).toBeGreaterThan(30); expect(go('action-potential', { i: 25, na: 95 }).v.spikes).toBe(0)
    expect(go('action-potential', { i: 15, gap: 6 }).v.spikes).toBe(1); expect(go('action-potential', { i: 15, gap: 20 }).v.spikes).toBe(2)
  })
  it('gives a believable resting heart that answers the right way', () => {
    const b = heart({ hr: 72, e: 2.4, r: 1.05, f: 9, c: 1.5 }), sv = b.edv - b.esv
    expect(sv).toBeGreaterThan(60); expect(sv).toBeLessThan(95); expect(b.sys).toBeGreaterThan(105); expect(b.sys).toBeLessThan(135); expect(b.dia).toBeGreaterThan(62); expect(b.dia).toBeLessThan(90)
    const more = heart({ hr: 72, e: 2.4, r: 1.05, f: 14, c: 1.5 }); expect(more.edv - more.esv).toBeGreaterThan(sv)
    const tight = heart({ hr: 72, e: 2.4, r: 2, f: 9, c: 1.5 }); expect(tight.edv - tight.esv).toBeLessThan(sv); expect(tight.sys).toBeGreaterThan(b.sys)
    const weak = heart({ hr: 88, e: 0.95, r: 1.25, f: 20, c: 1.5 }); expect((weak.edv - weak.esv) / weak.edv).toBeLessThan(0.42)
  })
  it('matches known values', () => {
    expect(go('resting-potential').v.V).toBeCloseTo(-80.6, 0); expect(go('oxygen-curve').v.S).toBeCloseTo(0.75, 1); expect(go('oxygen-curve').v.p50).toBeCloseTo(26.8, 1)
    expect(readGas(40, 24).ph).toBeCloseTo(7.39, 1); expect(readGas(40, 24).t).toBe('Normal'); expect(readGas(21, 9).t).toMatch(/^Metabolic acidosis, comp/); expect(readGas(62, 33).t).toMatch(/hronic respiratory acidosis/); expect(readGas(24, 22).t).toBe('Acute respiratory alkalosis'); expect(readGas(47, 37).t).toBe('Metabolic alkalosis')
    const g = glom({ m: 100, a: 1, e: 1, o: 25, b: 15 }); expect(g.g).toBeGreaterThan(110); expect(g.g).toBeLessThan(140); expect(g.ff).toBeCloseTo(0.2, 1)
    expect(place(20000)).toBeLessThan(1.5); expect(place(20)).toBeGreaterThan(33); expect(place(1000)).toBeGreaterThan(20); expect(go('vessel-flow', { r: 1 }).v.k).toBeCloseTo(1 / 16, 4)
    expect(go('glucose').v.two).toBeLessThan(7.8); expect(go('glucose', { s: 25, b: 35, g: 8.5 }).v.two).toBeGreaterThan(11.1); expect(go('spirometry').v.ratio).toBeGreaterThan(0.75); expect(go('spirometry', { o: 70 }).v.ratio).toBeLessThan(0.7)
  })
  it('can solve every task', () => {
    const answers: Record<string, (P | null)[]> = {
      'action-potential': [{ i: 20 }, { i: 40 }, { i: 15, gap: 6 }, { i: 20, na: 90 }], 'resting-potential': [{ ko: 9 }, { a: 1500 }], synapse: [{ n: 12, s: 0 }, { n: 10, s: 30 }, { n: 12, s: 0, inh: 12 }], 'length-tension': [{ L: 2.1 }, { L: 3.5 }, null], twitch: [{ f: 20 }, { f: 90 }, { t: 1, f: 30 }],
      'cardiac-cycle': [null, { hr: 140 }, { c: 0.6 }], 'pv-loop': [null, { f: 14 }, { r: 2 }, { e: 4.6 }], ecg: [{ ax: 150 }, { ax: -45 }, { st: 0.3 }, { rh: 3 }], baroreflex: [{ l: 25 }, { g: 0 }, { l: 45 }], 'vessel-flow': [{ r: 1 }, { r: 4, p: 20 }], spirometry: [{ o: 60 }, { r: 40 }, null],
      'lung-mechanics': [{ r: 45 }, { r: 45, c: 60, p: 20, f: 24 }, { r: 40, f: 8, c: 30 }], 'oxygen-curve': [{ po: 60 }, { ph: 7.1, t: 40 }, { hb: 7 }], shunt: [{ fi: 80 }, { fi: 100, s: 45 }, { co: 85, s: 2 }], gfr: [{ a: 2 }, { e: 2 }, { a: 2, e: 0.6 }], countercurrent: [{ k: 50 }, { k: 80, n: 18 }, { g: 0 }],
      'acid-base': [{ co: 60 }, { co: 62, hc: 33 }, { co: 50, hc: 14 }], cochlea: [{ f: 60 }, { f: 10000 }, { h: 10 }], accommodation: [{ d: 8 }, { d: 35, age: 60 }, { d: 35, age: 55, gl: 2 }], glucose: [null, { s: 30 }, { s: 25, b: 35, g: 8.5 }], 'menstrual-cycle': [{ d: 14 }, { n: 34 }, { p: 1 }],
    }
    for (const [id, m] of Object.entries(MODELS)) m.steps.forEach((s, i) => { const a = answers[id]![i]; if (!s.done) { expect(a, id).toBeNull(); return } const p = { ...defaults(m), ...a! }; expect(s.done(m.run(p), p), `${id} step ${i + 1}`).toBe(true) })
  })
})
