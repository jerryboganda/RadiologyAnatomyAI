import { describe, expect, it } from 'vitest'
import { LESSONS } from '../src/content/lessons'
import { defaults, glom, heart, loop, MODELS, most, place, readGas, type P } from '../src/content/models'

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
    expect(go('action-potential', { i: 3 }).v.spikes).toBe(0); expect(go('action-potential', { i: 12 }).v.spikes).toBe(1); expect(go('action-potential', { i: 20 }).v.spikes).toBe(1); expect(go('action-potential', { i: 20 }).v.peak).toBeGreaterThan(30); expect(go('action-potential', { i: 25, na: 95 }).v.spikes).toBe(0)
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
    expect(readGas(40, 24).ph).toBeCloseTo(7.39, 1); expect(go('resting-potential').v.E).toBeCloseTo(-95, 0)
    expect(place(20000)).toBeLessThan(1.5); expect(place(20)).toBeGreaterThan(33); expect(place(1000)).toBeGreaterThan(20); expect(go('vessel-flow', { r: 1 }).v.k).toBeCloseTo(1 / 16, 4)
    expect(go('glucose').v.two).toBeLessThan(7.8); expect(go('glucose', { s: 25, b: 35, g: 8.5 }).v.two).toBeGreaterThan(11.1); 
  })
  it('reads a blood gas with the bedside rules', () => {
    const t = (co: number, hc: number) => readGas(co, hc).t
    expect(t(40, 24)).toBe('Within reference limits'); expect(t(45, 22)).toMatch(/review$/); expect(t(60, 40)).toBe('Normal pH, abnormal values: review')
    expect(t(21, 9)).toBe('Metabolic acidosis, expected compensation'); expect(t(24, 9)).toBe('Metabolic and respiratory acidosis'); expect(t(17, 9)).toBe('Metabolic acidosis with respiratory alkalosis')
    expect(t(90, 29)).toBe('Respiratory acidosis, acute pattern'); expect(t(62, 33)).toBe('Respiratory acidosis, chronic pattern'); expect(t(80, 22)).toBe('Respiratory and metabolic acidosis'); expect(t(24, 22)).toBe('Respiratory alkalosis, acute pattern'); expect(t(24, 17)).toBe('Respiratory alkalosis, chronic pattern')
    expect(t(47, 37)).toBe('Metabolic alkalosis, expected compensation'); expect(t(55, 48)).toBe('Metabolic alkalosis, expected compensation'); expect(t(56, 48)).toBe('Metabolic alkalosis. Check for additional respiratory acidosis.'); expect(readGas(24, 9).exp).toBe('Expected carbon dioxide 19.5 to 23.5'); expect(t(35, 34)).toBe('Metabolic and respiratory alkalosis')
    for (let co = 12; co <= 100; co += 4) for (let hc = 4; hc <= 48; hc += 2) { const r = readGas(co, hc), xd = go('acid-base', { co, hc }).plots[0]!.xd; expect(r.t === 'Within reference limits').toBe(r.ph >= 7.35 && r.ph <= 7.45 && co >= 35 && co <= 45 && hc >= 22 && hc <= 26); expect(r.ph > xd[0] && r.ph < xd[1]).toBe(true) }
  })
  it('never filters more plasma than flows, and falls again when the way out is squeezed hard', () => {
    const g = glom({ m: 100, a: 1, e: 1, o: 25, b: 15 }); expect(g.g).toBeGreaterThan(110); expect(g.g).toBeLessThan(130); expect(g.ff).toBeCloseTo(0.2, 1)
    for (const a of [0.4, 1, 4]) for (const e of [0.3, 1, 2, 5]) for (const m of [50, 100, 160]) for (const o of [12, 25, 38]) for (const b of [8, 40]) { const z = glom({ m, a, e, o, b }); expect(z.g).toBeGreaterThanOrEqual(0); expect(z.g).toBeLessThan(z.rpf) }
    expect(glom({ m: 100, a: 1, e: 5, o: 25, b: 15 }).g).toBeLessThan(glom({ m: 100, a: 1, e: 2, o: 25, b: 15 }).g)
  })
  it('breathes out what the reference values predict, and judges by lower limits', () => {
    for (const s of [{}, { s: 1, h: 180 }, { a: 65 }] as P[]) { const v = go('spirometry', s).v, r = go('spirometry', s).reads[0]!; expect(r.unit).toBe('L, 100 %'); expect(v.slow! + v.small!).toBe(0) }
    expect(go('spirometry', { o: 70 }).v).toMatchObject({ slow: 1 }); expect(go('spirometry', { r: 45 }).v).toMatchObject({ slow: 0, small: 1 }); expect(go('spirometry', { a: 18 }).v.fev).toBe(go('spirometry', { a: 25 }).v.fev); expect(go('spirometry', { h: 200 }).reads.at(-1)!.value).toMatch(/Outside/)
    const long = go('spirometry', { o: 100 }), end = long.plots[0]!.series[1]!.y.at(-1)!; expect(end / long.v.fvc!).toBeGreaterThan(0.97) // the curve reaches its plateau on screen
  })
  it('counts each synaptic input once and keeps salt in balance', () => {
    const p = (n: number) => go('synapse', { n, s: 0 }).v.peak! + 70; expect(p(1)).toBeGreaterThan(1); expect(p(1)).toBeLessThan(2); for (const s of [0, 0.5, 7, 30]) expect(go('synapse', { n: 9, s }).v.peak).toBeLessThanOrEqual(go('synapse', { n: 9, s: 0 }).v.peak! + 1e-9)
    expect(loop(0, 200, 10)).toEqual({ d: Array(10).fill(300), a: Array(10).fill(300) }); const one = loop(1, 200, 10); expect(one.d[0]! + one.a[0]!).toBeCloseTo(600); expect(Math.min(...loop(80, 250, 20).a)).toBeGreaterThanOrEqual(60 - 1e-9)
  })
  it('says so when a combination cannot exist, and never colours a guess as healthy', () => {
    const bad = go('shunt', { fi: 21, alt: 5500, co: 90 }); expect(bad.reads[0]!.value).toBe('Not possible'); expect(bad.v.a).toBeNaN(); expect(bad.plots[0]!.marks).toEqual([])
    for (let s = 0; s <= 55; s += 5) for (let fi = 21; fi <= 100; fi += 10) { const v = go('shunt', { s, fi }).v; if (Number.isFinite(v.a)) expect(v.gap).toBeGreaterThan(-0.01) }
    expect(go('glucose', { b: 0 }).plots[1]!.series[0]!.y.every((x) => x === 0)).toBe(true); expect(go('glucose', { g: 6.5 }).reads[2]!.value).toBe('Impaired fasting glucose'); expect(go('glucose', { c: 50 }).reads[2]!.value).toBe('Use 75 g for the test')
    expect(go('ecg', { rh: 3 }).v.hz).toBe(72); expect(go('ecg', { rh: 4 }).v.hz).toBe(45); expect(go('ecg', { ax: 90 }).reads[2]!.value).toBe('balanced, up'); expect(go('ecg', { w: 120 }).reads[1]!.value).toBe('wide')
    expect(go('accommodation', { age: 70 }).reads[2]!.value).toBe('Infinity only'); expect(go('accommodation', { age: 70, rx: 2 }).reads[2]!.value).toBe('No exact focus')
    const d = MODELS['menstrual-cycle']!.params[0]!; expect(most(d, { n: 33 })).toBe(33); expect(most(d, { n: 24 })).toBe(24)
  })
  it('keeps every curve and point inside its picture', () => {
    for (const [id, m] of Object.entries(MODELS)) for (const q of m.params) for (const x of [q.min, q.max]) for (const g of go(id, { [q.id]: x }).plots) { for (const k of g.marks ?? []) if (k.dot) { expect(k.x! >= g.xd[0] - 1e-6 && k.x! <= g.xd[1] + 1e-6, `${id} ${q.id}=${x} point`).toBe(true); expect(k.y! >= g.yd[0] - 1e-6 && k.y! <= g.yd[1] + 1e-6, `${id} ${q.id}=${x} point ${k.y}`).toBe(true) } for (const s of g.series) if (id !== 'acid-base' && !s.ghost && !s.dash && s.y.length) { const hi = Math.max(...s.y.filter(Number.isFinite)), lo = Math.min(...s.y.filter(Number.isFinite)); expect(hi, `${id} ${q.id}=${x} ${g.title} ${s.label}`).toBeLessThanOrEqual(g.yd[1] + 1e-6); expect(lo, `${id} ${q.id}=${x} ${g.title} ${s.label}`).toBeGreaterThanOrEqual(g.yd[0] - 1e-6) } } // lines of equal carbon dioxide are a map and may leave the frame
  })
  it('does not accept the wrong way to solve a task', () => {
    const no = (id: string, step: number, set: P) => { const m = MODELS[id]!, p = { ...defaults(m), ...set }; expect(m.steps[step]!.done!(m.run(p), p), `${id} step ${step + 1} ${JSON.stringify(set)}`).toBe(false) }
    no('action-potential', 2, { i: 15, gap: 0.5, d: 1 }); no('synapse', 1, { n: 8, s: 0 }); no('synapse', 1, { n: 8, s: 30 }); no('pv-loop', 3, { r: 0.4 }); no('spirometry', 1, { o: 100, r: 60 }); no('lung-mechanics', 2, { c: 20, r: 45, p: 20, f: 24 }); no('acid-base', 1, { co: 60, hc: 48 }); no('accommodation', 0, { age: 25, gl: -6, d: 20 }); no('action-potential', 1, { i: 40 }); no('action-potential', 3, { i: 10, d: 0.2, na: 21 }); no('synapse', 2, { n: 13, s: 1, inh: 10 }); no('pv-loop', 3, { e: 3.95 }); no('baroreflex', 0, { l: 42, g: 0 }); no('baroreflex', 2, { l: 45, b: 1 }); no('spirometry', 0, { o: 52 }); no('lung-mechanics', 1, { c: 60, r: 45, p: 20, f: 17 })
    no('shunt', 0, { s: 45, fi: 90 }); no('shunt', 1, { s: 30, co: 25, fi: 98 }); no('gfr', 1, { a: 0.7 }); no('countercurrent', 0, { g: 0, k: 40 }); no('countercurrent', 1, { k: 40, g: 250 }); no('acid-base', 1, { co: 59, hc: 31 }); no('accommodation', 1, { age: 52, d: 30 }); no('accommodation', 2, { d: 35, age: 25, rx: 5, gl: 3 }); no('cardiac-cycle', 2, { hr: 40, c: 0.4 }); no('action-potential', 0, { gap: 1.5 }); no('action-potential', 0, { d: 4 }); no('pv-loop', 1, { hr: 67, f: 11.5 }); no('oxygen-curve', 0, { po: 61 }); no('oxygen-curve', 1, { t: 36.9, d: 8.2 }); no('shunt', 2, { s: 4, co: 28, alt: 4800 }); no('shunt', 2, { co: 72 }); no('gfr', 2, { a: 1.2, e: 0.85, m: 95, o: 26 }); no('countercurrent', 1, { n: 11, k: 50, g: 210 }); no('acid-base', 0, { co: 50, hc: 23 }); no('accommodation', 2, { d: 35, age: 25, gl: 1 })
  })
  it('shows a heartbeat only when its valves open and close once, in turn', () => {
    for (const id of ['cardiac-cycle', 'pv-loop']) { const x = go(id, { hr: 40, c: 0.4 }); expect(x.reads.map((r) => r.unit)).toEqual(['These settings fall outside the four-phase model. Adjust the controls.']); expect(x.fig).toBeUndefined(); expect(x.v.sv).toBeNaN(); expect(x.plots[0]!.series.at(-1)!.y.some(Number.isFinite)).toBe(false); for (const m of MODELS[id]!.presets) expect(go(id, m.set).v.sv, m.label).toBeGreaterThan(0) }
    for (const hr of [40, 72, 170]) for (const f of [3, 9, 25]) for (const e of [0.5, 2.4, 5]) for (const c of [0.4, 1.5, 3]) { const b = heart({ hr, f, e, r: 1.05, c }); if (b.ok) expect(b.mc < b.open && b.open < b.shut && b.shut < b.mo, JSON.stringify({ hr, f, e, c })).toBe(true) }
    expect(go('twitch', { t: 1, f: 20 }).reads[1]!.value).toBe('<2'); expect(MODELS['acid-base']!.steps[1]!.done!(go('acid-base', { co: 62, hc: 32.5 }), { co: 62, hc: 32.5 }), 'the COPD example').toBe(true)
  })
  it('can solve every task', () => {
    const answers: Record<string, (P | null)[]> = {
      'action-potential': [{ i: 20 }, { i: 24 }, { i: 15, gap: 6 }, { i: 20, na: 90 }], 'resting-potential': [{ ko: 9 }, { a: 1500 }], synapse: [{ n: 12, s: 0 }, { n: 12, s: 30 }, { n: 12, s: 0, inh: 12 }], 'length-tension': [{ L: 2.1 }, { L: 3.5 }, null], twitch: [{ f: 20 }, { f: 90 }, { t: 1, f: 30 }],
      'cardiac-cycle': [null, { hr: 140 }, { c: 0.6 }], 'pv-loop': [null, { f: 14 }, { r: 2 }, { e: 4.6 }], ecg: [{ ax: 150 }, { ax: -45 }, { st: 0.3 }, { rh: 3 }], baroreflex: [{ l: 25 }, { g: 0 }, { l: 45 }], 'vessel-flow': [{ r: 1 }, { r: 4, p: 20 }], spirometry: [{ o: 60 }, { r: 40 }, null],
      'lung-mechanics': [{ r: 45 }, { r: 45, c: 60, p: 20, f: 24 }, { r: 45, c: 60, p: 20, f: 10 }], 'oxygen-curve': [{ po: 60 }, { ph: 7.1, t: 40 }, { hb: 7 }], shunt: [{ fi: 80 }, { fi: 100, s: 45 }, { co: 85, s: 2 }], gfr: [{ a: 2 }, { e: 2 }, { a: 2, e: 0.6 }], countercurrent: [{ k: 50 }, { k: 80, n: 18 }, { g: 0 }],
      'acid-base': [{ co: 60 }, { co: 60, hc: 32 }, { co: 50, hc: 14 }], cochlea: [{ f: 60 }, { f: 10000 }, { h: 10 }], accommodation: [{ d: 8 }, { d: 35, age: 60 }, { d: 35, age: 55, gl: 2 }], glucose: [null, { s: 30 }, { s: 25, b: 35, g: 8.5 }], 'menstrual-cycle': [{ d: 14 }, { n: 34 }, { p: 1 }],
    }
    for (const [id, m] of Object.entries(MODELS)) m.steps.forEach((s, i) => { const a = answers[id]![i]; if (!s.done) { expect(a, id).toBeNull(); return } const p = { ...defaults(m), ...a! }; expect(s.done(m.run(p), p), `${id} step ${i + 1}`).toBe(true) })
  })
})
