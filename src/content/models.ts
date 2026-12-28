/**
 * The mathematics behind each lesson. Every curve on screen is solved from these equations when a control moves;
 * nothing is a stored picture. Sources are named in `basis` so a reviewer can check them.
 */
import { clamp } from '../lib/num'
import type { PlotSpec, Series } from '../ui/plot'

export type P = Record<string, number>
export type Param = { id: string; label: string; min: number; max: number; step?: number; unit?: string; v: number; log?: boolean; opts?: string[] }
export type Read = { label: string; value: string; unit?: string; tone?: 'good' | 'warn' | 'bad' }
export type Fig = { kind: 'membrane' | 'heart' | 'sarcomere' | 'eye' | 'lungs' | 'nephron'; at: (f: number) => Record<string, number> }
export type Out = { plots: PlotSpec[]; grid?: PlotSpec[]; reads: Read[]; fig?: Fig; paper?: boolean; v: P }
export type Step = { title: string; text: string; task?: string; done?: (o: Out, p: P) => boolean }
export type Model = { params: Param[]; presets: { label: string; set: P; say: string }[]; run: (p: P) => Out; seconds?: number; drag?: string; basis: string; steps: Step[] }
export const defaults = (m: Model): P => Object.fromEntries(m.params.map((p) => [p.id, p.v]))

const seq = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1))
const f0 = (x: number) => x.toFixed(0), f1 = (x: number) => x.toFixed(1), f2 = (x: number) => x.toFixed(2)
const pick = (y: number[], x: number[], f: number) => y[Math.round(clamp(f) * (x.length - 1))] ?? 0

/* 1. Hodgkin-Huxley squid axon, 1952 constants shifted to a resting potential of -65 mV */
const hh: Model = {
  seconds: 5, basis: 'Hodgkin and Huxley 1952, squid axon at 6.3 °C, solved every 0.01 ms.',
  params: [{ id: 'i', label: 'Stimulus strength', min: 0, max: 60, step: 0.5, unit: 'µA/cm²', v: 5 }, { id: 'd', label: 'Stimulus length', min: 0.2, max: 4, step: 0.1, unit: 'ms', v: 1 }, { id: 'gap', label: 'Second stimulus after', min: 0, max: 22, step: 0.5, unit: 'ms', v: 0 }, { id: 'na', label: 'Sodium channels blocked', min: 0, max: 100, step: 1, unit: '%', v: 0 }, { id: 'k', label: 'Potassium channels blocked', min: 0, max: 95, step: 1, unit: '%', v: 0 }],
  presets: [{ label: 'Tetrodotoxin', set: { i: 25, na: 95, k: 0, gap: 0 }, say: 'With sodium channels blocked, no stimulus starts a spike.' }, { label: 'Potassium block', set: { i: 25, na: 0, k: 80, gap: 0 }, say: 'Without potassium current the cell takes far longer to recover.' }, { label: 'Two shocks, 6 ms apart', set: { i: 15, na: 0, k: 0, gap: 6 }, say: 'The second shock lands in the refractory period.' }],
  run(p) {
    const dt = 0.01, T = 30, n = T / dt, keep = 10
    const vt = (a: number, V: number, s: number) => (Math.abs(V) < 1e-6 ? a * s : (a * V) / (1 - Math.exp(-V / s)))
    let V = -65, m = 0.0529, h = 0.5961, q = 0.3177
    const x: number[] = [], y: number[] = [], na: number[] = [], k: number[] = []
    const gN = 120 * (1 - p.na! / 100), gK = 36 * (1 - p.k! / 100)
    let peak = -65, spikes = 0, up = false, peak2 = -99
    for (let i = 0; i <= n; i++) {
      const t = i * dt, on = (t >= 2 && t < 2 + p.d!) || (p.gap! > 0 && t >= 2 + p.gap! && t < 2 + p.gap! + p.d!)
      const am = vt(0.1, V + 40, 10), bm = 4 * Math.exp(-(V + 65) / 18), ah = 0.07 * Math.exp(-(V + 65) / 20), bh = 1 / (1 + Math.exp(-(V + 35) / 10)), an = vt(0.01, V + 55, 10), bn = 0.125 * Math.exp(-(V + 65) / 80)
      const a = gN * m ** 3 * h, b = gK * q ** 4
      if (i % keep === 0) { x.push(t); y.push(V); na.push(a); k.push(b) }
      V += dt * ((on ? p.i! : 0) - a * (V - 50) - b * (V + 77) - 0.3 * (V + 54.387))
      m += dt * (am * (1 - m) - bm * m); h += dt * (ah * (1 - h) - bh * h); q += dt * (an * (1 - q) - bn * q)
      peak = Math.max(peak, V); if (p.gap! > 0 && t > 2 + p.gap!) peak2 = Math.max(peak2, V)
      if (V > 0 && !up) { spikes++; up = true } else if (V < -30) up = false
    }
    return {
      plots: [{ title: 'Membrane potential', x: 'Time (ms)', y: 'Millivolts, inside compared with outside', xd: [0, T], yd: [-90, 60], series: [{ label: 'Voltage', x, y, c: 1 }], zones: [{ x: [2, 2 + p.d!], label: '' }, ...(p.gap! > 0 ? [{ x: [2 + p.gap!, 2 + p.gap! + p.d!] as [number, number] }] : [])], marks: [{ y: -55, label: 'Near threshold' }] },
        { title: 'Channels open', x: 'Time (ms)', y: 'Conductance (mS/cm²)', xd: [0, T], yd: [0, 45], series: [{ label: 'Sodium', x, y: na, c: 2 }, { label: 'Potassium', x, y: k, c: 1 }] }],
      reads: [{ label: 'Spikes', value: String(spikes), tone: spikes ? 'good' : undefined }, { label: 'Highest voltage', value: f0(peak), unit: 'mV' }, ...(p.gap! > 0 ? [{ label: 'After second shock', value: f0(peak2), unit: 'mV' }] : [])],
      fig: { kind: 'membrane', at: (f) => ({ v: pick(y, x, f), na: pick(na, x, f) / 36, k: pick(k, x, f) / 14 }) }, v: { spikes, peak, peak2 },
    }
  },
  steps: [
    { title: 'Below threshold', text: 'A small push opens a few sodium channels, but potassium leaks out faster and the voltage slides back.', task: 'Raise the stimulus until the nerve fires.', done: (o) => o.v.spikes! >= 1 },
    { title: 'All or nothing', text: 'Once it fires, more current hardly changes the height. Sodium entry now drives itself.', task: 'Double the stimulus and compare the peak.', done: (o, p) => p.i! >= 24 && o.v.spikes! >= 1 },
    { title: 'Refractory period', text: 'After a spike the sodium channels are shut and will not reopen for a few milliseconds.', task: 'Add a second stimulus early enough that it fails.', done: (o, p) => p.gap! > 0 && o.v.spikes! === 1 && p.na! < 10 },
    { title: 'Block a channel', text: 'Local anaesthetics block sodium channels. Block enough of them and the message stops.', task: 'Block sodium channels until the spike disappears.', done: (o, p) => p.na! > 20 && o.v.spikes! === 0 && p.i! >= 10 },
  ],
}

/* 2. Goldman-Hodgkin-Katz voltage for K and Na */
const ghk = (Ko: number, a: number) => 61.5 * Math.log10((Ko + a * 145) / (140 + a * 12))
const rest: Model = {
  basis: 'Goldman equation for potassium and sodium at 37 °C. Inside: 140 mmol/L potassium, 12 mmol/L sodium.', drag: 'ko',
  params: [{ id: 'ko', label: 'Potassium outside', min: 1, max: 100, unit: 'mmol/L', v: 4, log: true }, { id: 'a', label: 'Sodium leak, compared with potassium', min: 0.1, max: 2000, unit: '%', v: 2, log: true }],
  presets: [{ label: 'High potassium', set: { ko: 8, a: 2 }, say: 'Less negative at rest: heart muscle becomes irritable, then cannot fire at all.' }, { label: 'Low potassium', set: { ko: 2.5, a: 2 }, say: 'More negative at rest: weak muscles.' }, { label: 'Sodium channels open', set: { ko: 4, a: 1500 }, say: 'When sodium leak wins, the voltage swings positive. This is the peak of a spike.' }],
  run(p) {
    const x = Array.from({ length: 90 }, (_, i) => 10 ** ((i / 89) * 2)), a = p.a! / 100, V = ghk(p.ko!, a), E = 61.5 * Math.log10(p.ko! / 140)
    return { plots: [{ title: 'Resting voltage against potassium', x: 'Potassium outside (mmol/L)', y: 'Millivolts', xd: [1, 100], yd: [-140, 70], log: true, series: [{ label: 'This cell', x, y: x.map((k) => ghk(k, a)), c: 1 }, { label: 'Only potassium leaks', x, y: x.map((k) => 61.5 * Math.log10(k / 140)), c: 2, dash: true }], zones: [{ x: [3.5, 5], label: 'Normal' }], marks: [{ x: p.ko!, y: V, dot: true, label: `${f0(V)} mV` }] }], reads: [{ label: 'This cell', value: f0(V), unit: 'mV' }, { label: 'Potassium balance point', value: f0(E), unit: 'mV' }, { label: 'Pull on potassium', value: f0(V - E), unit: 'mV outwards' }], v: { V, E } }
  },
  steps: [
    { title: 'Potassium sets the voltage', text: 'At rest the cell leaks potassium far more than sodium. Potassium leaves until the inside is negative enough to hold it back.', task: 'Raise outside potassium to 8 or more.', done: (_, p) => p.ko! >= 8 },
    { title: 'Sodium pulls the other way', text: 'A little sodium leak keeps the resting cell slightly less negative than potassium alone would.', task: 'Raise the sodium leak until the voltage passes zero.', done: (o) => o.v.V! > 0 },
  ],
}

/* 3. Leaky integrate-and-fire neuron with conductance synapses */
const syn: Model = {
  seconds: 4, basis: 'Leaky integrate-and-fire neuron, membrane time constant 15 ms, threshold -55 mV.',
  params: [{ id: 'n', label: 'Excitatory inputs', min: 0, max: 24, step: 1, v: 6 }, { id: 's', label: 'Spread in time', min: 0, max: 30, step: 0.5, unit: 'ms', v: 12 }, { id: 'inh', label: 'Inhibitory inputs', min: 0, max: 12, step: 1, v: 0 }],
  presets: [{ label: 'All at once', set: { n: 12, s: 0, inh: 0 }, say: 'Together they add up before any of them fades.' }, { label: 'Same inputs, spread out', set: { n: 12, s: 30, inh: 0 }, say: 'The first inputs have faded before the last arrive.' }, { label: 'Add inhibition', set: { n: 12, s: 0, inh: 10 }, say: 'Inhibition opens a leak that soaks up the excitation.' }],
  run(p) {
    const dt = 0.05, T = 80; let V = -70, ge = 0, gi = 0, ref = 0, spikes = 0, peak = -70; const x: number[] = [], y: number[] = []
    const ex = Array.from({ length: p.n! }, (_, i) => 10 + (p.n! > 1 ? (p.s! * i) / (p.n! - 1) : 0)), ih = Array.from({ length: p.inh! }, () => 9)
    for (let i = 0; i <= T / dt; i++) {
      const t = i * dt
      for (const e of ex) if (Math.abs(e - t) <= dt / 2) ge += 0.165
      for (const e of ih) if (Math.abs(e - t) <= dt / 2) gi += 0.42
      ge -= (dt * ge) / 3; gi -= (dt * gi) / 8
      let show = V
      if (ref > 0) { ref -= dt; V = -73; show = ref > 2.2 ? 25 : -73 } else { V += (dt / 15) * (-(V + 70) - ge * V - gi * (V + 72)); peak = Math.max(peak, V); if (V >= -55) { spikes++; ref = 3; V = -73 } show = ref > 0 ? 25 : V }
      if (i % 4 === 0) { x.push(t); y.push(show) }
    }
    return { plots: [{ title: 'Voltage at the cell body', x: 'Time (ms)', y: 'Millivolts', xd: [0, T], yd: [-80, 35], series: [{ label: 'Voltage', x, y, c: 1 }], marks: [{ y: -55, label: 'Threshold' }], zones: p.n! ? [{ x: [10, 10.4 + p.s!], label: 'Inputs arrive' }] : [] }], reads: [{ label: 'Spikes', value: String(spikes), tone: spikes ? 'good' : undefined }, { label: 'Closest to threshold', value: spikes ? 'reached' : f1(-55 - peak), unit: spikes ? '' : 'mV short' }], v: { spikes, peak } }
  },
  steps: [
    { title: 'One input is not enough', text: 'Each synapse lifts the voltage by a millivolt or two, and the lift fades within milliseconds.', task: 'Make the neuron fire by adding inputs.', done: (o) => o.v.spikes! > 0 },
    { title: 'Timing counts', text: 'Inputs that arrive together add up. The same inputs spread out may never reach threshold.', task: 'Keep at least 8 inputs but spread them until the neuron stays quiet.', done: (o, p) => p.n! >= 8 && p.inh === 0 && o.v.spikes === 0 },
    { title: 'Inhibition', text: 'Inhibitory synapses hold the voltage near rest.', task: 'Silence 12 simultaneous inputs with inhibition.', done: (o, p) => p.n! >= 12 && p.s! <= 1 && p.inh! > 0 && o.v.spikes === 0 },
  ],
}

/* 4. Sarcomere length-tension, Gordon Huxley Julian 1966 */
const act = (L: number) => { const k: [number, number][] = [[1.27, 0], [1.67, 0.84], [2.0, 1], [2.25, 1], [3.65, 0]]; if (L <= 1.27 || L >= 3.65) return 0; for (let i = 1; i < k.length; i++) if (L <= k[i]![0]) { const [a, b] = [k[i - 1]!, k[i]!]; return a[1] + ((L - a[0]) / (b[0] - a[0])) * (b[1] - a[1]) } return 0 }
const pas = (L: number) => (L > 2.3 ? 0.0354 * (Math.exp(2.5 * (L - 2.3)) - 1) : 0)
const lt: Model = {
  basis: 'Gordon, Huxley and Julian 1966, frog muscle. The passive curve is a simple exponential.', drag: 'L',
  params: [{ id: 'L', label: 'Sarcomere length', min: 1.3, max: 3.7, step: 0.01, unit: 'µm', v: 2.9 }, { id: 'a', label: 'Activation', min: 0, max: 100, step: 1, unit: '%', v: 100 }],
  presets: [{ label: 'Best overlap', set: { L: 2.1 }, say: 'Every myosin head can reach actin.' }, { label: 'Overstretched', set: { L: 3.5 }, say: 'The filaments barely overlap. Only passive tension is left.' }, { label: 'Squashed', set: { L: 1.45 }, say: 'Thin filaments collide and thick filaments hit the Z lines.' }],
  run(p) {
    const x = seq(120, 1.2, 3.75), k = p.a! / 100, a = act(p.L!) * k, b = pas(p.L!)
    return { plots: [{ title: 'Force at each length', x: 'Sarcomere length (µm)', y: 'Force, as a share of the greatest active force', xd: [1.2, 3.75], yd: [0, 1.4], series: [{ label: 'Total', x, y: x.map((l) => act(l) * k + pas(l)), c: 1 }, { label: 'Active', x, y: x.map((l) => act(l) * k), c: 2 }, { label: 'Passive', x, y: x.map(pas), c: 3, dash: true }], marks: [{ x: p.L!, y: a + b, dot: true }] }], reads: [{ label: 'Active force', value: f0(a * 100), unit: '%' }, { label: 'Passive force', value: f0(b * 100), unit: '%' }, { label: 'Total', value: f0((a + b) * 100), unit: '%' }], fig: { kind: 'sarcomere', at: () => ({ L: p.L!, a: k }) }, v: { a, b } }
  },
  steps: [{ title: 'Find the peak', text: 'Force depends on how many myosin heads can reach actin.', task: 'Set the length that gives full active force.', done: (o) => o.v.a! >= 0.99 }, { title: 'Too long', text: 'Stretch pulls the filaments apart. Passive force from titin rises as active force falls.', task: 'Stretch until passive force beats active force.', done: (o) => o.v.b! > o.v.a! }, { title: 'Heart muscle', text: 'The heart normally works on the rising side of this curve, so more filling gives more force. That is the Frank-Starling law.' }],
}

/* 5. Twitch summation */
const tw: Model = {
  seconds: 5, basis: 'Each stimulus adds a critically damped twitch; the sum passes through a saturating calcium-force curve.',
  params: [{ id: 'f', label: 'Stimuli each second', min: 1, max: 100, step: 1, unit: 'Hz', v: 4 }, { id: 't', label: 'Fibre type', min: 0, max: 1, v: 0, opts: ['Fast', 'Slow'] }],
  presets: [{ label: 'Slow fibre at 20 Hz', set: { f: 20, t: 1 }, say: 'Slow fibres fuse at a low rate, which suits posture.' }, { label: 'Fast fibre at 20 Hz', set: { f: 20, t: 0 }, say: 'The same rate still shows ripples in a fast fibre.' }],
  run(p) {
    const tau = p.t ? 75 : 28, T = 1500, x = seq(500, 0, T), stim: number[] = []
    for (let t = 50; t < 1150; t += 1000 / p.f!) stim.push(t)
    const y = x.map((t) => { let s = 0; for (const u of stim) if (t > u) s += ((t - u) / tau) * Math.exp(1 - (t - u) / tau); return (100 * s ** 1.6) / (s ** 1.6 + 2.4) })
    const late = y.filter((_, i) => x[i]! > 750 && x[i]! < 1120), hi = Math.max(...late), lo = Math.min(...late), ripple = hi > 0 ? (hi - lo) / hi : 1
    return { plots: [{ title: 'Force', x: 'Time (ms)', y: 'Share of maximum force (%)', xd: [0, T], yd: [0, 105], series: [{ label: 'Force', x, y, c: 2 }] }], reads: [{ label: 'Peak force', value: f0(Math.max(...y)), unit: '%' }, { label: 'Ripple', value: f0(ripple * 100), unit: '%' }, { label: 'State', value: ripple < 0.02 ? 'Fused tetanus' : ripple < 0.6 ? 'Partly fused' : 'Single twitches' }], v: { ripple, hi } }
  },
  steps: [{ title: 'Single twitches', text: 'Calcium is pumped away before the next stimulus arrives, so each twitch stands alone.', task: 'Raise the rate until the twitches start to climb on each other.', done: (o) => o.v.ripple! < 0.6 }, { title: 'Tetanus', text: 'With no time to relax, force becomes smooth and several times stronger.', task: 'Reach a fused tetanus.', done: (o) => o.v.ripple! < 0.02 }, { title: 'Fibre type', text: 'Slow fibres hold on to calcium longer.', task: 'Fuse a slow fibre at 30 Hz or less.', done: (o, p) => p.t === 1 && p.f! <= 30 && o.v.ripple! < 0.02 }],
}

/* 6, 7. Left ventricle: time-varying elastance with a three-element windkessel */
type Beat = { t: number[]; lv: number[]; ao: number[]; la: number[]; vol: number[]; edv: number; esv: number; rr: number; map: number; sys: number; dia: number; ed: number; open: number; shut: number; mo: number; mc: number }
export function heart(p: { hr: number; e: number; r: number; f: number; c: number }): Beat {
  const rr = 60 / p.hr, ts = Math.min(0.37, 0.378 * rr ** 0.75), dt = 0.0005, N = Math.round(rr / dt), pr = Math.min(0.16, rr * 0.22)
  let V = 110, Pa = 80, o: Beat | null = null
  const act = (t: number) => (t < 0 ? 0 : t < ts ? (0.5 * (1 - Math.cos((Math.PI * t) / ts))) ** 0.72 : t < 1.5 * ts ? 0.5 * (1 + Math.cos((2 * Math.PI * (t - ts)) / ts)) : 0)
  for (let b = 0; b < 26; b++) {
    const last = b === 25, t: number[] = [], lv: number[] = [], ao: number[] = [], la: number[] = [], vol: number[] = []
    let hi = 0, lo = 999, sum = 0, big = 0, small = 999, ed = 0, open = 0, shut = 0, mo = 0, mc = 0, wasA = false, wasM = true
    for (let i = 0; i < N; i++) {
      const s = i * dt, e = act(s - pr), P = e * p.e * (V - 5) + (1 - e) * 1.0 * (Math.exp(0.0225 * (V - 5)) - 1)
      const L = p.f + p.f * 0.55 * Math.exp(-(((s - pr * 0.86) / 0.05) ** 2)) + p.f * 0.22 * Math.exp(-(((s - pr - ts * 1.12) / 0.07) ** 2))
      const qm = L > P ? (L - P) / 0.012 : 0, qa = P > Pa ? (P - Pa) / 0.06 : 0
      if (qa > 0 && !wasA) open = s; if (qa === 0 && wasA) shut = s; if (qm > 0 && !wasM && s > pr) mo = s; if (qm === 0 && wasM) { mc = s; ed = P } wasA = qa > 0; wasM = qm > 0
      V += dt * (qm - qa); Pa += (dt * (qa - Pa / p.r)) / p.c
      const root = Pa + qa * 0.035; hi = Math.max(hi, root); lo = Math.min(lo, root); sum += root; big = Math.max(big, V); small = Math.min(small, V)
      if (last && i % 4 === 0) { t.push(s * 1000); lv.push(P); ao.push(root); la.push(L); vol.push(V) }
    }
    if (last) o = { t, lv, ao, la, vol, edv: big, esv: small, rr, map: sum / N, sys: hi, dia: lo, ed, open: open * 1000, shut: shut * 1000, mo: mo * 1000, mc: mc * 1000 }
  }
  return o!
}
const HP: Param[] = [{ id: 'hr', label: 'Heart rate', min: 40, max: 170, step: 1, unit: '/min', v: 72 }, { id: 'f', label: 'Filling pressure', min: 3, max: 25, step: 0.5, unit: 'mmHg', v: 9 }, { id: 'e', label: 'Strength of contraction', min: 0.5, max: 5, step: 0.05, unit: 'mmHg/mL', v: 2.4 }, { id: 'r', label: 'Resistance of the arteries', min: 0.4, max: 2.6, step: 0.05, unit: 'mmHg·s/mL', v: 1.05 }, { id: 'c', label: 'Give in the aorta', min: 0.4, max: 3, step: 0.05, unit: 'mL/mmHg', v: 1.5 }]
const HPRE = [{ label: 'Bleeding', set: { hr: 110, f: 4, e: 2.8, r: 1.5, c: 1.5 }, say: 'Little filling, so little to pump. Rate and resistance rise to protect the pressure.' }, { label: 'Failing heart', set: { hr: 88, f: 20, e: 0.95, r: 1.25, c: 1.5 }, say: 'Weak contraction empties poorly. Filling pressure climbs and backs up into the lungs.' }, { label: 'Hypertension', set: { hr: 72, f: 11, e: 3.2, r: 1.85, c: 0.9 }, say: 'High resistance and a stiff aorta: tall, narrow loop.' }, { label: 'Exercise', set: { hr: 145, f: 12, e: 4.2, r: 0.55, c: 1.6 }, say: 'Strong, fast and with wide open arteries: output more than doubles.' }]
const heartReads = (b: Beat): Read[] => { const sv = b.edv - b.esv, ef = (100 * sv) / b.edv, co = (sv * 60) / b.rr / 1000; return [{ label: 'Stroke volume', value: f0(sv), unit: 'mL' }, { label: 'Ejection fraction', value: f0(ef), unit: '%', tone: ef < 40 ? 'bad' : ef < 50 ? 'warn' : 'good' }, { label: 'Output', value: f1(co), unit: 'L/min' }, { label: 'Pressure', value: `${f0(b.sys)}/${f0(b.dia)}`, unit: 'mmHg', tone: b.map < 60 ? 'bad' : b.sys > 140 ? 'warn' : undefined }] }
const heartFig = (b: Beat): Fig => ({ kind: 'heart', at: (f) => { const i = Math.round(clamp(f) * (b.t.length - 1)); return { vol: b.vol[i]!, lv: b.lv[i]!, mitral: b.la[i]! > b.lv[i]! ? 1 : 0, aortic: b.lv[i]! > b.ao[i]! - 0.4 && b.t[i]! >= b.open && b.t[i]! <= b.shut ? 1 : 0 } } })
const heartV = (b: Beat): P => ({ sv: b.edv - b.esv, ef: (b.edv - b.esv) / b.edv, map: b.map, edv: b.edv, esv: b.esv, sys: b.sys })
const asHeart = (p: P) => heart({ hr: p.hr!, e: p.e!, r: p.r!, f: p.f!, c: p.c! })
const BASIS = 'Time-varying elastance of the ventricle (Suga and Sagawa) joined to a three-element windkessel. One chamber is modelled; the atrium supplies a set pressure.'
const cyc: Model = {
  seconds: 5, basis: BASIS, params: HP, presets: HPRE,
  run(p) {
    const b = asHeart(p), T = b.rr * 1000
    return { plots: [{ title: 'Pressures', x: 'Time (ms)', y: 'mmHg', xd: [0, T], yd: [0, Math.max(130, Math.ceil((b.sys * 1.08) / 20) * 20)], series: [{ label: 'Left ventricle', x: b.t, y: b.lv, c: 2 }, { label: 'Aorta', x: b.t, y: b.ao, c: 1 }, { label: 'Left atrium', x: b.t, y: b.la, c: 3 }], zones: [{ x: [b.mc, b.open] }, { x: [b.shut, b.mo] }], marks: [{ x: b.mc, label: 'S1' }, { x: b.shut, label: 'S2' }] }, { title: 'Ventricular volume', x: 'Time (ms)', y: 'mL', xd: [0, T], yd: [0, Math.max(160, Math.ceil((b.edv * 1.1) / 20) * 20)], series: [{ label: 'Volume', x: b.t, y: b.vol, c: 2 }] }], reads: heartReads(b), fig: heartFig(b), v: { ...heartV(b), iv: b.open - b.mc } }
  },
  steps: [{ title: 'Four valves, two sounds', text: 'The first sound is the mitral valve closing, the second the aortic valve. In the shaded strips both valves are shut and volume cannot change.', task: 'Play the beat and watch the valves.' }, { title: 'Speed takes from filling', text: 'A faster heart shortens rest much more than contraction.', task: 'Raise the rate above 130 and look at the volume.', done: (_, p) => p.hr! > 130 }, { title: 'The aorta stores a push', text: 'A stiff aorta cannot stretch, so the top pressure rises and the bottom falls.', task: 'Stiffen the aorta below 0.8.', done: (_, p) => p.c! < 0.8 }],
}
const pv: Model = {
  seconds: 5, basis: BASIS, params: HP, presets: HPRE,
  run(p) {
    const b = asHeart(p), g = heart({ hr: 72, e: 2.4, r: 1.05, f: 9, c: 1.5 }), xm = Math.max(180, Math.ceil((b.edv * 1.12) / 20) * 20), v = seq(60, 5, xm), close = <T,>(a: T[]) => [...a, a[0]!]
    const s: Series[] = [{ label: 'Resting loop', x: close(g.vol), y: close(g.lv), ghost: true }, { label: 'Strength line', x: v, y: v.map((x) => p.e! * (x - 5)), c: 2, dash: true }, { label: 'Filling curve', x: v, y: v.map((x) => Math.exp(0.0225 * (x - 5)) - 1), c: 3, dash: true }, { label: 'This heart', x: close(b.vol), y: close(b.lv), c: 1, fill: false }]
    return { plots: [{ title: 'Pressure against volume', x: 'Volume (mL)', y: 'Pressure (mmHg)', xd: [0, xm], yd: [0, Math.max(150, Math.ceil((b.sys * 1.15) / 20) * 20)], loop: true, series: s }], reads: heartReads(b), fig: heartFig(b), v: heartV(b) }
  },
  steps: [{ title: 'Read the loop', text: 'It runs anticlockwise. Bottom: filling. Right side: squeezing with both valves shut. Top: ejection. Left side: relaxing. Its width is the stroke volume.' }, { title: 'Preload', text: 'More filling stretches the wall and the next beat ejects more.', task: 'Raise the filling pressure until stroke volume passes 80 mL.', done: (o, p) => p.f! > 9 && o.v.sv! > 80 }, { title: 'Afterload', text: 'Higher resistance makes the valve open later and close earlier.', task: 'Raise resistance above 1.8 and watch the loop narrow.', done: (_, p) => p.r! > 1.8 }, { title: 'Contractility', text: 'The dashed strength line gets steeper. The heart empties further at the same pressure.', task: 'Reach an ejection fraction above 70 %.', done: (o) => o.v.ef! > 0.7 }],
}

/* 8. ECG from a moving dipole */
const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'], LA = [0, 60, 120, -150, -30, 90]
const ecg: Model = {
  seconds: 6, basis: 'Each wave is a Gaussian heart vector projected on the six limb leads (after McSharry 2003). Shapes are schematic, not from a patient.',
  params: [{ id: 'lead', label: 'Rhythm strip', min: 0, max: 5, v: 1, opts: LEADS }, { id: 'rh', label: 'Rhythm', min: 0, max: 4, v: 0, opts: ['Sinus', 'Fibrillation', 'First degree', 'Wenckebach', 'Complete block'] }, { id: 'hr', label: 'Heart rate', min: 35, max: 160, step: 1, unit: '/min', v: 72 }, { id: 'ax', label: 'Electrical axis', min: -90, max: 180, step: 1, unit: '°', v: 50 }, { id: 'w', label: 'QRS width', min: 80, max: 180, step: 2, unit: 'ms', v: 90 }, { id: 'st', label: 'ST injury, inferior wall', min: 0, max: 0.5, step: 0.01, unit: 'mV', v: 0 }],
  presets: [{ label: 'Inferior infarct', set: { rh: 0, hr: 58, ax: 60, st: 0.35, lead: 5, w: 90 }, say: 'ST rises in II, III and aVF and sinks in I and aVL.' }, { label: 'Left axis', set: { rh: 0, ax: -50, st: 0, lead: 1, w: 100 }, say: 'Lead I stays upright while II turns down.' }, { label: 'Fibrillation', set: { rh: 1, hr: 110, st: 0, ax: 50, lead: 1, w: 90 }, say: 'No P waves and no pattern in the spacing.' }, { label: 'Complete block', set: { rh: 4, hr: 38, w: 140, st: 0, ax: 20, lead: 1 }, say: 'P waves and QRS complexes keep their own time.' }],
  run(p) {
    const T = 6000, dt = 4, R = 60000 / p.hr!, beats: { q: number; rr: number }[] = [], ps: number[] = []; let s = 7
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
    if (p.rh === 1) for (let t = 200; t < T + 400; ) { const rr = R * (0.62 + rnd() * 0.8); beats.push({ q: t, rr }); t += rr }
    else if (p.rh === 3) { const PP = R * 0.8; let k = 0; for (let t = 100; t < T + 400; t += PP) { ps.push(t); const pr = [170, 230, 285, 0][k % 4]!; if (pr) beats.push({ q: t + pr, rr: PP }); k++ } }
    else if (p.rh === 4) { for (let t = 60; t < T + 400; t += 760) ps.push(t); for (let t = 420; t < T + 400; t += 60000 / Math.min(p.hr!, 45)) beats.push({ q: t, rr: 1400 }) }
    else { const pr = p.rh === 2 ? 280 : 160; for (let t = 60; t < T + 400; t += R) { ps.push(t); beats.push({ q: t + pr, rr: R }) } }
    const ws = p.w! / 90, V: [number, number, number, number][] = [] // time, width, magnitude, angle
    for (const t of ps) V.push([t + 45, 20, 0.13, 55])
    for (const b of beats) { V.push([b.q - 18 * ws, 7 * ws, 0.16, p.ax! + 150], [b.q + 8 * ws, 11 * ws, 1.15, p.ax!], [b.q + 34 * ws, 9 * ws, 0.3, p.ax! - 165]); const q = 0.86 * Math.sqrt(b.rr / 1000) + 0.02; V.push([b.q + 300 * q, 48 * Math.sqrt(q), 0.28, p.w! > 125 ? p.ax! + 180 : p.ax! * 0.6 + 12]); if (p.st) V.push([b.q + 135, 62, p.st, 105]) }
    const x = Array.from({ length: T / dt + 1 }, (_, i) => i * dt), sig = (li: number) => { const g = (LA[li]! * Math.PI) / 180, k = li > 2 ? 0.866 : 1, y = x.map((t) => (p.rh === 1 ? 0.035 * Math.sin(t / 26 + Math.sin(t / 170) * 2) + 0.02 * Math.sin(t / 17) : 0)); for (const [m, w, a, d] of V) { const c = a * Math.cos((d * Math.PI) / 180 - g) * k; const lo = Math.max(0, Math.floor((m - 4 * w) / dt)), hi = Math.min(x.length - 1, Math.ceil((m + 4 * w) / dt)); for (let i = lo; i <= hi; i++) y[i]! += c * Math.exp(-(((x[i]! - m) / w) ** 2) / 2) } return y }
    const sx = x.map((t) => t / 1000), net = (li: number) => 1.15 * Math.cos(((p.ax! - LA[li]!) * Math.PI) / 180)
    const axis = p.ax! < -30 ? 'Left axis deviation' : p.ax! > 90 ? 'Right axis deviation' : 'Normal axis'
    return { paper: true, plots: [{ title: `Lead ${LEADS[p.lead!]}`, x: 'Time (s)', y: 'mV. One large square is 0.2 s and 0.5 mV.', xd: [0, 6], yd: [-1.5, 1.7], series: [{ label: LEADS[p.lead!]!, x: sx, y: sig(p.lead!), c: 1 }] }],
      grid: LEADS.map((l, i) => { const y = sig(i), n = Math.round(2000 / dt); return { title: l, x: '', y: '', xd: [0, 2] as [number, number], yd: [-1.5, 1.7] as [number, number], series: [{ label: l, x: sx.slice(0, n), y: y.slice(0, n), c: 1 as const }] } }),
      reads: [{ label: 'Axis', value: `${f0(p.ax!)}°`, unit: axis.replace(' axis', '').replace('Normal', 'normal').toLowerCase(), tone: axis.startsWith('Normal') ? 'good' : 'warn' }, { label: 'QRS', value: p.w! > 120 ? 'wide' : 'narrow', unit: `${f0(p.w!)} ms`, tone: p.w! > 120 ? 'warn' : undefined }, { label: 'Lead I and aVF', value: `${net(0) >= 0 ? 'up' : 'down'}, ${net(5) >= 0 ? 'up' : 'down'}` }], v: { ax: p.ax!, i: net(0), f: net(5), ii: net(1) } }
  },
  steps: [{ title: 'Six views of one arrow', text: 'Each limb lead looks at the same heartbeat from its own angle. A wave is tallest in the lead it points at.', task: 'Turn the axis until lead II is nearly flat.', done: (o) => Math.abs(o.v.ii!) < 0.12 }, { title: 'Axis in two looks', text: 'Upright in I and aVF means a normal axis.', task: 'Find an axis where I is up and aVF is down.', done: (o) => o.v.i! > 0.1 && o.v.f! < -0.1 }, { title: 'Injury', text: 'In an acute inferior infarct the ST segment rises in the leads that face the wall below.', task: 'Raise the injury and find the leads that sink.', done: (_, p) => p.st! >= 0.2 }, { title: 'Dropped beats', text: 'In Wenckebach block the PR interval grows until one beat is missing.', task: 'Show Wenckebach block.', done: (_, p) => p.rh === 3 }],
}

/* 9. Baroreflex */
const baro: Model = {
  seconds: 6, basis: 'Mean pressure = output × resistance, with a first-order reflex acting on rate, strength and resistance. A teaching model with rounded constants.',
  params: [{ id: 'l', label: 'Blood lost', min: 0, max: 45, step: 1, unit: '%', v: 15 }, { id: 'g', label: 'Reflex strength', min: 0, max: 100, step: 1, unit: '%', v: 100 }, { id: 'b', label: 'Beta blocker', min: 0, max: 1, v: 0, opts: ['No', 'Yes'] }],
  presets: [{ label: 'No reflex', set: { l: 15, g: 0, b: 0 }, say: 'The same loss now drops the pressure at once.' }, { label: 'On a beta blocker', set: { l: 25, g: 100, b: 1 }, say: 'The heart rate barely rises, so a normal pulse can hide serious bleeding.' }, { label: 'Severe bleeding', set: { l: 42, g: 100, b: 0 }, say: 'Beyond about 40 % the reflex is at its limit and pressure falls.' }],
  run(p) {
    const dt = 0.05, T = 120, x: number[] = [], m: number[] = [], h: number[] = []; let P = 93, Pf = 93, s = 0
    for (let i = 0; i <= T / dt; i++) {
      const t = i * dt, loss = (p.l! / 100) * clamp((t - 15) / 15), k = p.b ? 0.18 : 1, HR = clamp(70 * (1 + 1.2 * s * k), 35, 178), sv = 72 * Math.max(0.08, 1 - 2.05 * loss) * (1 + 0.22 * s * k), tpr = 93 / (70 * 72) * (1 + 0.75 * s)
      P += dt * (HR * sv * tpr - P) / 1.6; Pf += (dt * (P - Pf)) / 1.2; s += (dt * (clamp((p.g! / 100) * 0.034 * (93 - Pf), -0.4, 1) - s)) / 4
      if (i % 5 === 0) { x.push(t); m.push(P); h.push(HR) }
    }
    const e = m.at(-1)!, r = h.at(-1)!, cls = p.l! < 15 ? 'Class 1' : p.l! < 30 ? 'Class 2' : p.l! < 40 ? 'Class 3' : 'Class 4'
    return { plots: [{ title: 'Mean arterial pressure', x: 'Time (s)', y: 'mmHg', xd: [0, T], yd: [20, 110], series: [{ label: 'Pressure', x, y: m, c: 2 }], zones: [{ x: [15, 30], label: 'Bleeding' }], marks: [{ y: 65, label: 'Organs at risk below 65' }] }, { title: 'Heart rate', x: 'Time (s)', y: 'Beats per minute', xd: [0, T], yd: [30, 180], series: [{ label: 'Heart rate', x, y: h, c: 1 }] }], reads: [{ label: 'Pressure after', value: f0(e), unit: 'mmHg', tone: e < 65 ? 'bad' : e < 80 ? 'warn' : 'good' }, { label: 'Heart rate after', value: f0(r), unit: '/min' }, { label: 'Haemorrhage', value: cls }], v: { e, r } }
  },
  steps: [{ title: 'The reflex holds', text: 'Stretch sensors in the carotid sinus and aortic arch feel the fall and speed up the heart within seconds.', task: 'Lose 25 % and check the pressure.', done: (_, p) => p.l! >= 25 }, { title: 'Without it', text: 'Switch the reflex off to see how much work it was doing.', task: 'Set reflex strength to zero.', done: (_, p) => p.g === 0 && p.l! > 5 }, { title: 'Find the limit', text: 'Rate and resistance can only rise so far.', task: 'With a full reflex, bleed until the pressure drops under 65.', done: (o, p) => p.g! >= 95 && o.v.e! < 65 }],
}

/* 10. Poiseuille */
const flow: Model = {
  basis: 'Poiseuille: flow = π ΔP r⁴ / 8 η L. It assumes smooth, steady flow in a straight tube.', drag: 'r',
  params: [{ id: 'r', label: 'Radius', min: 0.5, max: 4, step: 0.05, unit: 'mm', v: 2 }, { id: 'p', label: 'Pressure drop', min: 1, max: 40, step: 1, unit: 'mmHg', v: 5 }, { id: 'l', label: 'Length', min: 2, max: 40, step: 1, unit: 'cm', v: 20 }, { id: 'n', label: 'Viscosity', min: 1.5, max: 9, step: 0.1, unit: 'mPa·s', v: 3.5 }],
  presets: [{ label: 'Half the radius', set: { r: 1 }, say: 'Flow falls to one sixteenth.' }, { label: 'Thick blood', set: { r: 2, n: 7 }, say: 'Twice as thick, half the flow.' }, { label: 'Anaemia', set: { r: 2, n: 2 }, say: 'Thin blood flows faster, which is why an anaemic patient may have a flow murmur.' }],
  run(p) {
    const Q = (r: number) => ((Math.PI * p.p! * 133.322 * (r / 1000) ** 4) / (8 * p.n! * 1e-3 * (p.l! / 100))) * 6e7, x = seq(80, 0.5, 4), q = Q(p.r!), re = (2 * 1060 * (q / 6e7)) / (Math.PI * (p.r! / 1000) * p.n! * 1e-3), top = Math.max(200, Q(4) * 1.05)
    return { plots: [{ title: 'Flow against radius', x: 'Radius (mm)', y: 'Flow (mL/min)', xd: [0.5, 4], yd: [0, top], series: [{ label: 'Flow', x, y: x.map(Q), c: 2 }], marks: [{ x: p.r!, y: q, dot: true, label: `${fmtQ(q)} mL/min` }] }], reads: [{ label: 'Flow', value: fmtQ(q), unit: 'mL/min' }, { label: 'Compared with 2 mm', value: `${f0((100 * q) / Q(2))}`, unit: '%' }, { label: 'Reynolds number', value: f0(re), unit: re > 2000 ? 'turbulence likely' : 'smooth', tone: re > 2000 ? 'warn' : undefined }], v: { q, k: q / Q(2), re } }
  },
  steps: [{ title: 'Fourth power', text: 'Pressure, length and viscosity change flow in proportion. Radius changes it to the fourth power.', task: 'Shrink the radius until flow is under a tenth of the 2 mm value.', done: (o) => o.v.k! < 0.1 }, { title: 'When the formula breaks', text: 'At high flow the stream becomes turbulent. You hear it as a murmur or bruit.', task: 'Push the Reynolds number above 2000.', done: (o) => o.v.re! > 2000 }],
}
const fmtQ = (q: number) => (q >= 100 ? Math.round(q).toLocaleString('en-GB') : f1(q))

/* 11. Forced expiration */
const spiro: Model = {
  seconds: 6, basis: 'Predicted values: ECSC 1993 for adults of European ancestry. The breath is a fast and a slow lung compartment emptying together.',
  params: [{ id: 'o', label: 'Airway narrowing', min: 0, max: 100, step: 1, unit: '%', v: 0 }, { id: 'r', label: 'Lung stiffness', min: 0, max: 70, step: 1, unit: '%', v: 0 }, { id: 'h', label: 'Height', min: 145, max: 205, step: 1, unit: 'cm', v: 172 }, { id: 'a', label: 'Age', min: 18, max: 70, step: 1, unit: 'years', v: 40 }, { id: 's', label: 'Sex', min: 0, max: 1, v: 0, opts: ['Female', 'Male'] }],
  presets: [{ label: 'COPD', set: { o: 70, r: 0 }, say: 'The curve is scooped and air is still leaving after six seconds.' }, { label: 'Fibrosis', set: { o: 0, r: 45 }, say: 'Small but quick: the ratio stays normal or high.' }, { label: 'Healthy', set: { o: 0, r: 0 }, say: 'Four fifths of the breath is out in the first second.' }],
  run(p) {
    const H = p.h! / 100, fvcP = p.s ? 5.76 * H - 0.026 * p.a! - 4.34 : 4.43 * H - 0.026 * p.a! - 2.89, fevP = p.s ? 4.3 * H - 0.029 * p.a! - 2.49 : 3.95 * H - 0.025 * p.a! - 2.6
    const tau0 = -1 / Math.log(1 - Math.min(0.94, fevP / fvcP)), x = seq(301, 0, 6)
    const blow = (o: number, r: number) => { const F = fvcP * (1 - r) * (1 - 0.12 * o), t1 = tau0 * (1 - 0.45 * r), t2 = t1 * (1 + 9 * o), k = 0.78 * o; let v = 0; const V: number[] = [], Q: number[] = []; for (let i = 0; i < x.length; i++) { const t = x[i]!, e = 1 - Math.exp(-t / 0.045), q = F * (((1 - k) / t1) * Math.exp(-t / t1) + (k / t2) * Math.exp(-t / t2)) * e; V.push(v); Q.push(q); v += q * 0.02 } return { V, Q } }
    const n = blow(0, 0), c = blow(p.o! / 100, p.r! / 100), fvc = c.V.at(-1)!, fev = c.V[50]!, ratio = fev / fvc, pc = (100 * fvc) / fvcP, pat = ratio < 0.7 ? 'Obstructive' : pc < 80 ? 'Restrictive pattern' : 'Normal', yv = Math.ceil(fvcP + 0.6)
    const cut = (z: { V: number[]; Q: number[] }) => ({ x: [...z.V], y: [...z.Q] }), a = cut(c), g = cut(n)
    return { plots: [{ title: 'Volume breathed out', x: 'Time (s)', y: 'Litres', xd: [0, 6], yd: [0, yv], series: [{ label: 'Predicted', x, y: n.V, ghost: true }, { label: 'This breath', x, y: c.V, c: 1 }], marks: [{ x: 1, label: `FEV1 ${f2(fev)} L` }] }, { title: 'Flow against volume', x: 'Volume breathed out (L)', y: 'Flow (L/s)', xd: [0, yv], yd: [0, 14], series: [{ label: 'Predicted', x: g.x, y: g.y, ghost: true }, { label: 'This breath', x: a.x, y: a.y, c: 2 }] }], reads: [{ label: 'FEV1', value: f2(fev), unit: `L, ${f0((100 * fev) / fevP)} %` }, { label: 'FVC', value: f2(fvc), unit: `L, ${f0(pc)} %` }, { label: 'Ratio', value: f2(ratio), tone: ratio < 0.7 ? 'bad' : 'good' }, { label: 'Pattern', value: pat }], v: { ratio, pc, fev } }
  },
  steps: [{ title: 'The first second', text: 'FEV1 is what leaves in one second. FVC is everything.', task: 'Narrow the airways until the ratio is under 0.70.', done: (o) => o.v.ratio! < 0.7 }, { title: 'Small lungs', text: 'Stiff lungs hold less but empty quickly.', task: 'Make a restrictive pattern: FVC under 80 % with a ratio above 0.70.', done: (o) => o.v.pc! < 80 && o.v.ratio! >= 0.7 }, { title: 'Confirm it', text: 'Spirometry only suggests restriction. Total lung capacity proves it.' }],
}

/* 12. Single-compartment ventilation */
const mech: Model = {
  seconds: 6, basis: 'One-compartment lung: airway pressure = flow × resistance + volume ÷ compliance, with pressure-controlled breaths.',
  params: [{ id: 'c', label: 'Compliance', min: 10, max: 110, step: 1, unit: 'mL/cmH₂O', v: 55 }, { id: 'r', label: 'Airway resistance', min: 4, max: 60, step: 1, unit: 'cmH₂O·s/L', v: 10 }, { id: 'p', label: 'Inspiratory pressure', min: 5, max: 35, step: 1, unit: 'cmH₂O', v: 10 }, { id: 'f', label: 'Breaths a minute', min: 8, max: 40, step: 1, unit: '/min', v: 14 }],
  presets: [{ label: 'ARDS', set: { c: 22, r: 12, p: 15, f: 26 }, say: 'Stiff lungs fill fast but hold little. Small, frequent breaths.' }, { label: 'Severe asthma', set: { c: 60, r: 45, p: 20, f: 24 }, say: 'There is no time to breathe out, so air stacks up.' }, { label: 'Asthma, slower rate', set: { c: 60, r: 45, p: 20, f: 10 }, say: 'A slower rate gives the trapped air time to leave.' }],
  run(p) {
    const T = 60 / p.f!, ti = T / 3, R = p.r! / 1000, dt = 0.005; let V = 0; const x: number[] = [], v: number[] = [], q: number[] = []; let trap = 0, top = 0
    const total = Math.ceil(30 / T) * T
    for (let t = 0, i = 0; t < total + 12; t += dt, i++) { const ph = t % T, P = ph < ti ? p.p! : 0, F = (P - V / p.c!) / R; V += F * dt; if (t >= total) { if (i % 4 === 0) { x.push(t - total); v.push(V); q.push((F * 60) / 1000) } top = Math.max(top, V) } if (ph + dt >= T) trap = V }
    const vt = top - trap, auto = trap / p.c!
    return { plots: [{ title: 'Volume in the lungs above rest', x: 'Time (s)', y: 'mL', xd: [0, 12], yd: [0, Math.max(700, Math.ceil(top / 100) * 100 + 100)], series: [{ label: 'Volume', x, y: v, c: 1 }], marks: trap > 40 ? [{ y: trap, label: 'Trapped air' }] : [] }, { title: 'Flow', x: 'Time (s)', y: 'L/min. Above zero is breathing in.', xd: [0, 12], yd: [-90, 90], series: [{ label: 'Flow', x, y: q, c: 2 }] }], reads: [{ label: 'Tidal volume', value: f0(vt), unit: 'mL', tone: vt > 560 ? 'warn' : vt < 280 ? 'warn' : 'good' }, { label: 'Minute volume', value: f1((vt * p.f!) / 1000), unit: 'L/min' }, { label: 'Trapped pressure', value: f1(auto), unit: 'cmH₂O', tone: auto > 4 ? 'bad' : undefined }, { label: 'Time constant', value: f2(p.r! * p.c! / 1000), unit: 's' }], fig: { kind: 'lungs', at: (f) => ({ v: pick(v, x, f), q: pick(q, x, f), c: p.c! }) }, v: { vt, auto, mv: (vt * p.f!) / 1000 } }
  },
  steps: [{ title: 'Time constant', text: 'Resistance times compliance gives the time constant. A lung needs about three of them to empty.', task: 'Raise resistance to 45 and look at the flow curve.', done: (_, p) => p.r! >= 45 }, { title: 'Trapped air', text: 'If the next breath starts before flow returns to zero, air stacks up and pressure builds.', task: 'Create more than 4 cmH₂O of trapped pressure.', done: (o) => o.v.auto! > 4 }, { title: 'Fix it', text: 'More time to breathe out beats more pressure.', task: 'Keep resistance at 40 or more and bring trapped pressure under 1.', done: (o, p) => p.r! >= 40 && o.v.auto! < 1 }],
}

/* 13. Oxygen dissociation, Severinghaus 1979 */
const sat = (po: number, shift = 0) => { const p = po * 10 ** shift; return p <= 0 ? 0 : 1 / (23400 / (p ** 3 + 150 * p) + 1) }
const shift = (p: P) => 0.48 * (p.ph! - 7.4) - 0.024 * (p.t! - 37) - 0.025 * (p.d! - 5)
const odc: Model = {
  basis: 'Severinghaus 1979 for the curve, with standard shifts for pH and temperature. The 2,3-DPG shift is an approximation.', drag: 'po',
  params: [{ id: 'ph', label: 'pH', min: 6.9, max: 7.7, step: 0.01, v: 7.4 }, { id: 't', label: 'Temperature', min: 30, max: 42, step: 0.1, unit: '°C', v: 37 }, { id: 'd', label: '2,3-DPG', min: 1, max: 10, step: 0.1, unit: 'mmol/L', v: 5 }, { id: 'hb', label: 'Haemoglobin', min: 5, max: 20, step: 0.5, unit: 'g/dL', v: 14 }, { id: 'po', label: 'Oxygen pressure to read', min: 5, max: 130, step: 1, unit: 'mmHg', v: 40 }],
  presets: [{ label: 'Working muscle', set: { ph: 7.15, t: 40, d: 5, po: 25 }, say: 'Heat and acid push the curve right, so blood gives up more.' }, { label: 'Stored blood', set: { ph: 7.4, t: 37, d: 1.2, po: 40 }, say: 'Without 2,3-DPG the curve moves left and holds on to oxygen.' }, { label: 'Anaemia', set: { hb: 7, ph: 7.4, t: 37, d: 6.5, po: 40 }, say: 'Saturation looks normal while the content is halved.' }],
  run(p) {
    const s = shift(p), x = seq(140, 0, 130), at = (po: number) => 1.34 * p.hb! * sat(po, s) + 0.003 * po, p50 = 26.8 / 10 ** s, S = sat(p.po!, s)
    return { plots: [{ title: 'Saturation', x: 'Oxygen pressure (mmHg)', y: 'Haemoglobin carrying oxygen (%)', xd: [0, 130], yd: [0, 100], series: [{ label: 'Normal', x, y: x.map((o) => 100 * sat(o)), ghost: true }, { label: 'Now', x, y: x.map((o) => 100 * sat(o, s)), c: 2 }], marks: [{ x: p.po!, y: 100 * S, dot: true, label: `${f0(100 * S)} %` }, { x: 100, label: 'Lungs' }] }], reads: [{ label: 'P50', value: f1(p50), unit: 'mmHg', tone: Math.abs(p50 - 26.8) < 1.5 ? 'good' : undefined }, { label: `Saturation at ${f0(p.po!)}`, value: f0(100 * S), unit: '%' }, { label: 'Oxygen carried from the lungs', value: f1(at(100)), unit: 'mL/dL' }, { label: 'Given up on the way', value: f1(Math.max(0, at(100) - at(p.po!))), unit: 'mL/dL' }], v: { p50, S, give: at(100) - at(p.po!) } }
  },
  steps: [{ title: 'Why it is S-shaped', text: 'Each oxygen that binds makes the next bind more easily. In the lungs the curve is flat, so small drops in pressure hardly matter.', task: 'Read the saturation at 60 mmHg.', done: (_, p) => Math.abs(p.po! - 60) <= 2 }, { title: 'Shift right', text: 'Hot, acid, busy tissue gets more oxygen from the same blood.', task: 'Move P50 above 32 mmHg.', done: (o) => o.v.p50! > 32 }, { title: 'Saturation is not content', text: 'A pulse oximeter cannot see anaemia.', task: 'Halve the haemoglobin and compare saturation with oxygen carried.', done: (_, p) => p.hb! <= 7.5 }],
}

/* 14. Shunt equation and alveolar gas equation */
const content = (po: number, hb = 14) => 1.34 * hb * sat(po) + 0.003 * po
const invert = (c: number) => { let a = 0, b = 700; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (content(m) < c) a = m; else b = m } return (a + b) / 2 }
const shunt: Model = {
  basis: 'Alveolar gas equation (R = 0.8) with the shunt equation, a haemoglobin of 14 g/dL and an arteriovenous difference of 5 mL/dL.', drag: 'fi',
  params: [{ id: 's', label: 'Blood that bypasses the lungs', min: 0, max: 55, step: 1, unit: '%', v: 5 }, { id: 'fi', label: 'Inspired oxygen', min: 21, max: 100, step: 1, unit: '%', v: 21 }, { id: 'co', label: 'Arterial carbon dioxide', min: 20, max: 90, step: 1, unit: 'mmHg', v: 40 }, { id: 'alt', label: 'Altitude', min: 0, max: 5500, step: 50, unit: 'm', v: 0 }],
  presets: [{ label: 'Pneumonia', set: { s: 25, fi: 40, co: 36, alt: 0 }, say: 'Extra oxygen helps a little.' }, { label: 'ARDS', set: { s: 45, fi: 90, co: 45, alt: 0 }, say: 'Even nearly pure oxygen fails. The lung must be opened.' }, { label: 'Opioid overdose', set: { s: 5, fi: 21, co: 80, alt: 0 }, say: 'Carbon dioxide crowds out oxygen. A little extra oxygen fixes the number but not the cause.' }, { label: 'High mountain', set: { s: 4, fi: 21, co: 28, alt: 4800 }, say: 'Same share of oxygen, less of it.' }],
  run(p) {
    const pb = 760 * Math.exp(-p.alt! / 7990), pao = (f: number, s: number) => { const A = Math.max(5, (f / 100) * (pb - 47) - p.co! / 0.8 + (f / 100) * p.co! * 0.25); return { A, a: invert(Math.max(0.5, content(A) - (s / (100 - s)) * 5)) } }
    const x = seq(60, 21, 100), z = pao(p.fi!, p.s!), pf = z.a / (p.fi! / 100)
    return { plots: [{ title: 'Arterial oxygen against inspired oxygen', x: 'Inspired oxygen (%)', y: 'Arterial oxygen pressure (mmHg)', xd: [21, 100], yd: [0, 600], series: [...[0, 10, 20, 30, 50].map((s) => ({ label: `${s} %`, x, y: x.map((f) => pao(f, s).a), ghost: true })), { label: 'This lung', x, y: x.map((f) => pao(f, p.s!).a), c: 1 }], zones: [{ y: [0, 60], label: 'Too low' }], marks: [{ x: p.fi!, y: z.a, dot: true, label: `${f0(z.a)} mmHg` }] }], reads: [{ label: 'Arterial oxygen', value: f0(z.a), unit: 'mmHg', tone: z.a < 60 ? 'bad' : z.a < 80 ? 'warn' : 'good' }, { label: 'Saturation', value: f0(100 * sat(z.a)), unit: '%' }, { label: 'Lung to artery gap', value: f0(z.A - z.a), unit: 'mmHg' }, { label: 'P/F ratio', value: f0(pf), tone: pf < 200 ? 'bad' : pf < 300 ? 'warn' : undefined }], v: { a: z.a, gap: z.A - z.a } }
  },
  steps: [{ title: 'A healthy lung answers', text: 'With almost no shunt, arterial oxygen climbs steeply as you add oxygen.', task: 'Raise inspired oxygen to 60 % or more.', done: (_, p) => p.fi! >= 60 }, { title: 'Shunt does not', text: 'Blood that never meets air cannot be helped by richer air. The grey lines show 0, 10, 20, 30 and 50 %.', task: 'Set the shunt so that pure oxygen gives less than 100 mmHg.', done: (o, p) => p.fi! >= 98 && o.v.a! < 100 }, { title: 'Look at the gap', text: 'Shallow breathing lowers oxygen without widening the gap between lung and artery.', task: 'Bring arterial oxygen under 60 with a gap under 25.', done: (o) => o.v.a! < 60 && o.v.gap! < 25 }],
}

/* 15. Glomerular filtration */
export function glom(p: { m: number; a: number; e: number; o: number; b: number }) { const Ra = 0.03636 * p.a, Re = 0.03636 * p.e, Q = Math.max(0, p.m - 20) / (Ra + Re), Pg = 15 + Q * Re, rpf = Q * 0.55; let g = 125; for (let i = 0; i < 60; i++) { const ff = clamp(g / Math.max(1, rpf), 0, 0.6), n = 12.5 * Math.max(0, Pg - p.b - p.o * (1 + ff)); g += (n - g) * 0.25 } return { Q, Pg, rpf, g, ff: g / Math.max(1, rpf) } }
const gfr: Model = {
  basis: 'Starling forces across the glomerulus with two resistors in series. Autoregulation is switched off so each change is visible.', drag: 'e',
  params: [{ id: 'a', label: 'Afferent tone, vessel in', min: 0.4, max: 4, step: 0.05, unit: '×', v: 1 }, { id: 'e', label: 'Efferent tone, vessel out', min: 0.3, max: 5, step: 0.05, unit: '×', v: 1 }, { id: 'm', label: 'Arterial pressure', min: 50, max: 160, step: 1, unit: 'mmHg', v: 100 }, { id: 'o', label: 'Protein pull in plasma', min: 12, max: 38, step: 1, unit: 'mmHg', v: 25 }, { id: 'b', label: 'Pressure in Bowman space', min: 8, max: 40, step: 1, unit: 'mmHg', v: 15 }],
  presets: [{ label: 'ACE inhibitor', set: { a: 1, e: 0.65, m: 95 }, say: 'The way out relaxes, pressure in the filter falls, and it is protected.' }, { label: 'NSAID', set: { a: 1.8, e: 1, m: 100 }, say: 'The way in tightens: less flow and less filtration.' }, { label: 'Blocked ureter', set: { b: 32, a: 1, e: 1, m: 100 }, say: 'Back pressure stops the filter.' }, { label: 'Dehydration', set: { m: 80, a: 1.15, e: 2, o: 29 }, say: 'Angiotensin tightens the way out to defend filtration.' }],
  run(p) {
    const z = glom({ m: p.m!, a: p.a!, e: p.e!, o: p.o!, b: p.b! }), x = seq(70, 0.3, 5), all = x.map((e) => glom({ m: p.m!, a: p.a!, e, o: p.o!, b: p.b! }))
    return { plots: [{ title: 'Filtration', x: 'Efferent tone (× normal)', y: 'GFR (mL/min)', xd: [0.3, 5], yd: [0, Math.max(200, Math.ceil(Math.max(...all.map((r) => r.g)) / 50) * 50)], series: [{ label: 'GFR', x, y: all.map((r) => r.g), c: 1 }], marks: [{ x: p.e!, y: z.g, dot: true, label: `${f0(z.g)}` }] }, { title: 'Plasma flow', x: 'Efferent tone (× normal)', y: 'mL/min', xd: [0.3, 5], yd: [0, Math.max(900, Math.ceil(all[0]!.rpf / 200) * 200)], series: [{ label: 'Plasma flow', x, y: all.map((r) => r.rpf), c: 2 }], marks: [{ x: p.e!, y: z.rpf, dot: true }] }], reads: [{ label: 'GFR', value: f0(z.g), unit: 'mL/min', tone: z.g < 60 ? 'bad' : z.g < 90 ? 'warn' : 'good' }, { label: 'Plasma flow', value: f0(z.rpf), unit: 'mL/min' }, { label: 'Filtration fraction', value: f0(100 * z.ff), unit: '%' }, { label: 'Filter pressure', value: f0(z.Pg), unit: 'mmHg' }], fig: { kind: 'nephron', at: () => ({ a: p.a!, e: p.e!, g: z.g, q: z.rpf, pg: z.Pg }) }, v: { g: z.g, ff: z.ff, rpf: z.rpf } }
  },
  steps: [{ title: 'Squeeze the way in', text: 'Afferent constriction lowers both flow and filtration.', task: 'Bring GFR under 60 with the afferent vessel.', done: (o, p) => p.a! > 1.2 && o.v.g! < 60 }, { title: 'Squeeze the way out', text: 'A little efferent tone raises filter pressure while flow falls, so a larger share is filtered.', task: 'Raise the filtration fraction above 25 %.', done: (o) => o.v.ff! > 0.25 }, { title: 'Two drugs, one kidney', text: 'An NSAID tightens the way in while an ACE inhibitor relaxes the way out. Together they can stop filtration.', task: 'Combine both and watch GFR collapse below 40.', done: (o, p) => p.a! >= 1.4 && p.e! <= 0.75 && o.v.g! < 40 }],
}

/* 16. Countercurrent multiplier */
export function loop(steps: number, grad: number, n: number) {
  const d = new Array<number>(n).fill(300), a = new Array<number>(n).fill(300)
  for (let k = 0; k < steps; k++) {
    for (let i = 0; i < n; i++) { const gap = d[i]! - a[i]!; if (gap < grad) { const m = (grad - gap) / 2; d[i]! += m; a[i]! = Math.max(60, a[i]! - m) } } // the limb pumps salt out until the step is built
    const tip = d[n - 1]!; for (let i = n - 1; i > 0; i--) d[i] = d[i - 1]!; d[0] = 300; for (let i = 0; i < n - 1; i++) a[i] = a[i + 1]!; a[n - 1] = tip // then the fluid moves on by one place
    for (let i = 0; i < n; i++) d[i]! += (300 - d[i]!) * 0.045 // blood in the vasa recta washes a little away
  }
  for (let i = 0; i < n; i++) { const gap = d[i]! - a[i]!; if (gap < grad) { const m = (grad - gap) / 2; d[i]! += m; a[i]! = Math.max(60, a[i]! - m) } }
  return { d, a }
}
const cc: Model = {
  basis: 'The classic step model: pump, then move the fluid on. Urea recycling is left out, so the tip stays below the true maximum of about 1200.',
  params: [{ id: 'k', label: 'Steps', min: 0, max: 80, step: 1, v: 3 }, { id: 'g', label: 'Pump gradient', min: 0, max: 250, step: 5, unit: 'mOsm/kg', v: 200 }, { id: 'n', label: 'Loop length', min: 4, max: 20, step: 1, unit: 'places', v: 10 }],
  presets: [{ label: 'Loop diuretic', set: { g: 0, k: 40 }, say: 'Without the pump there is no gradient, and the urine cannot be concentrated.' }, { label: 'Long loop', set: { n: 18, k: 80, g: 200 }, say: 'A desert rodent has loops like this.' }, { label: 'Steady state', set: { k: 60, g: 200, n: 10 }, say: 'A small sideways step has become a large difference from top to bottom.' }],
  run(p) {
    const n = Math.round(p.n!), z = loop(Math.round(p.k!), p.g!, n), x = seq(n, 0, 100), tip = Math.max(...z.d)
    return { plots: [{ title: 'Concentration along the loop', x: 'Depth, from cortex to tip (%)', y: 'mOsm/kg', xd: [0, 100], yd: [0, Math.max(1000, Math.ceil((tip * 1.1) / 200) * 200)], series: [{ label: 'Going down, and the tissue', x, y: z.d, c: 2 }, { label: 'Coming up', x, y: z.a, c: 1 }], marks: [{ y: 300, label: 'Plasma' }] }], reads: [{ label: 'At the tip', value: f0(tip), unit: 'mOsm/kg', tone: tip > 700 ? 'good' : undefined }, { label: 'Leaving the loop', value: f0(z.a[0]!), unit: 'mOsm/kg' }, { label: 'Sideways step', value: f0(p.g!), unit: 'mOsm/kg' }], v: { tip } }
  },
  steps: [{ title: 'One small step', text: 'At every level the thick limb pumps out salt until it is about 200 below the tissue beside it.', task: 'Run the steps to 40 and watch the gradient grow downwards.', done: (_, p) => p.k! >= 40 }, { title: 'Longer loop, stronger urine', text: 'The same step is multiplied over more places.', task: 'Pass 900 at the tip.', done: (o) => o.v.tip! > 900 }, { title: 'Take away the pump', text: 'Furosemide blocks the transporter.', task: 'Set the pump gradient to zero.', done: (_, p) => p.g === 0 }],
}

/* 17. Acid-base */
export function readGas(co: number, hc: number) {
  const ph = 6.1 + Math.log10(hc / (0.0307 * co)), lowP = ph < 7.35, hiP = ph > 7.45; let t = 'Normal', tone: Read['tone'] = 'good', exp = ''
  const winter = 1.5 * hc + 8, alk = 0.7 * hc + 21
  if (lowP && hc < 22 && co <= 45) { t = co > winter + 3 ? 'Metabolic and respiratory acidosis' : co < winter - 3 ? 'Metabolic acidosis with respiratory alkalosis' : 'Metabolic acidosis, compensated as expected'; exp = `Expected carbon dioxide ${f0(winter - 2)} to ${f0(winter + 2)}` }
  else if (lowP && co > 45) { t = hc < 22 ? 'Metabolic and respiratory acidosis' : hc > 27 ? 'Chronic respiratory acidosis' : 'Acute respiratory acidosis'; exp = `Bicarbonate rises about 1 for each 10 acutely, 4 when chronic` }
  else if (hiP && co < 35) { t = hc > 26 ? 'Mixed alkalosis' : hc < 21 ? 'Chronic respiratory alkalosis' : 'Acute respiratory alkalosis' }
  else if (hiP && hc > 26) { t = 'Metabolic alkalosis'; exp = `Expected carbon dioxide about ${f0(Math.min(55, alk))}` }
  else if (co > 45 && hc > 27) t = 'Compensated: chronic respiratory acidosis or metabolic alkalosis'; else if (co < 35 && hc < 22) t = 'Compensated: chronic respiratory alkalosis or metabolic acidosis'
  if (t !== 'Normal') tone = ph < 7.2 || ph > 7.6 ? 'bad' : 'warn'
  return { ph, t, tone, exp }
}
const ab: Model = {
  basis: 'Henderson-Hasselbalch with a pK of 6.1. Compensation uses Winters formula and the usual bedside rules.',
  params: [{ id: 'co', label: 'Carbon dioxide', min: 12, max: 100, step: 1, unit: 'mmHg', v: 40 }, { id: 'hc', label: 'Bicarbonate', min: 4, max: 48, step: 0.5, unit: 'mmol/L', v: 24 }],
  presets: [{ label: 'Diabetic ketoacidosis', set: { co: 21, hc: 9 }, say: 'Deep, fast breathing blows off acid.' }, { label: 'Vomiting', set: { co: 47, hc: 37 }, say: 'Lost stomach acid leaves bicarbonate behind.' }, { label: 'Panic attack', set: { co: 24, hc: 22 }, say: 'Carbon dioxide falls in minutes. The kidney has not answered yet.' }, { label: 'Long-standing COPD', set: { co: 62, hc: 33 }, say: 'The kidney has had days to hold on to bicarbonate.' }],
  run(p) {
    const r = readGas(p.co!, p.hc!), x = seq(70, 6.9, 7.8), iso = (c: number) => x.map((h) => 0.0307 * c * 10 ** (h - 6.1))
    return { plots: [{ title: 'Bicarbonate against pH', x: 'pH', y: 'Bicarbonate (mmol/L). Each line is one level of carbon dioxide.', xd: [6.9, 7.8], yd: [0, 50], fx: (v) => v.toFixed(1), series: [...[20, 40, 80].map((c) => ({ label: `${c} mmHg`, x, y: iso(c), ghost: true })), { label: `Carbon dioxide ${f0(p.co!)} mmHg`, x, y: iso(p.co!), c: 1 }], zones: [{ x: [7.35, 7.45], label: 'Normal pH' }], marks: [{ x: clamp(r.ph, 6.9, 7.8), y: p.hc!, dot: true, c: 2, label: `pH ${f2(r.ph)}` }] }], reads: [{ label: 'pH', value: f2(r.ph), tone: r.tone }, { label: 'Reading', value: r.t }, ...(r.exp ? [{ label: 'Check', value: r.exp }] : [])], v: { ph: r.ph } }
  },
  steps: [{ title: 'Two controls', text: 'Lungs set carbon dioxide within minutes. Kidneys set bicarbonate over days. pH depends on their ratio.', task: 'Bring the pH under 7.30 using carbon dioxide alone.', done: (o, p) => p.hc! >= 23 && p.hc! <= 26 && o.v.ph! < 7.3 }, { title: 'Compensate', text: 'The other organ moves in the same direction to restore the ratio. It never overshoots.', task: 'Keep carbon dioxide at 60 or more and raise bicarbonate until pH is at least 7.33.', done: (o, p) => p.co! >= 60 && o.v.ph! >= 7.33 }, { title: 'Two problems at once', text: 'If compensation is missing or too strong, there is a second disorder.', task: 'Create a mixed metabolic and respiratory acidosis.', done: (_, p) => readGas(p.co!, p.hc!).t === 'Metabolic and respiratory acidosis' }],
}

/* 18. Cochlea: Greenwood map */
export const place = (f: number) => 35 * (1 - clamp(Math.log10(f / 165.4 + 0.88) / 2.1))
const coch: Model = {
  seconds: 2.4, basis: 'Greenwood 1990 frequency map for a 35 mm human cochlea. The wave shape is schematic.',
  params: [{ id: 'f', label: 'Pitch', min: 20, max: 20000, unit: 'Hz', v: 1000, log: true }, { id: 'l', label: 'Loudness', min: 20, max: 100, step: 1, unit: 'dB', v: 60 }, { id: 'h', label: 'Outer hair cells working', min: 0, max: 100, step: 1, unit: '%', v: 100 }],
  presets: [{ label: 'Lowest piano note', set: { f: 27.5 }, say: 'Deep notes travel all the way to the tip.' }, { label: 'Speech consonants', set: { f: 4000 }, say: 'The region that noise and age damage first.' }, { label: 'Noise damage', set: { f: 4000, h: 15, l: 60 }, say: 'Without the amplifier the wave is small and blurred: harder to hear, and harder to tell apart.' }],
  run(p) {
    const c = place(p.f!), x = seq(240, 0, 35), gain = 10 ** (((p.l! - 60) * 0.35 - (1 - p.h! / 100) * 24) / 20), wide = 1 + (1 - p.h! / 100) * 1.4
    const env = x.map((d) => gain * Math.exp(-0.5 * ((d - c) / ((d < c ? 5.2 : 1.15) * wide)) ** 2)), wave = x.map((d, i) => env[i]! * Math.sin(2 * Math.PI * (2.2 * Math.exp((d - c) / 9) * (d / Math.max(3, c)) * 1.6)))
    return { plots: [{ title: 'Movement of the basilar membrane', x: 'Distance from the oval window (mm)', y: 'Movement, relative', xd: [0, 35], yd: [-2.2, 2.2], series: [{ label: 'Wave now', x, y: wave, c: 1 }, { label: 'Largest movement', x, y: env, c: 2, dash: true }], marks: [{ x: c, label: `${f1(c)} mm` }] }], reads: [{ label: 'Peak at', value: f1(c), unit: 'mm from the oval window' }, { label: 'Turn', value: c < 20 ? 'Basal' : c < 30 ? 'Middle' : 'Apical' }, { label: 'Size of movement', value: f0(gain * 100), unit: '%' }], v: { c, gain } }
  },
  steps: [{ title: 'Pitch becomes place', text: 'The membrane is narrow and stiff at the base, wide and loose at the tip. Each pitch has its own spot.', task: 'Make the wave peak in the last 5 mm.', done: (o) => o.v.c! > 30 }, { title: 'High notes stay near the door', text: 'High sounds peak close to the oval window, where every sound passes. That is one reason they are lost first.', task: 'Go above 8000 Hz.', done: (_, p) => p.f! > 8000 }, { title: 'The amplifier', text: 'Outer hair cells push in time with the wave and sharpen it.', task: 'Switch most of them off.', done: (_, p) => p.h! < 20 }],
}

/* 19. Accommodation */
const eye: Model = {
  basis: 'Thin-lens optics in dioptres. Average focusing range by age: Hofstetter, 18.5 - 0.3 × age.', drag: 'age',
  params: [{ id: 'd', label: 'Distance to the object', min: 7, max: 600, unit: 'cm', v: 40, log: true }, { id: 'age', label: 'Age', min: 8, max: 75, step: 1, unit: 'years', v: 25 }, { id: 'rx', label: 'Eye error', min: -6, max: 5, step: 0.25, unit: 'D', v: 0 }, { id: 'gl', label: 'Glasses', min: -6, max: 5, step: 0.25, unit: 'D', v: 0 }],
  presets: [{ label: 'Reading at 55', set: { age: 55, d: 35, rx: 0, gl: 0 }, say: 'The lens has stiffened. The page is out of reach.' }, { label: 'With reading glasses', set: { age: 55, d: 35, rx: 0, gl: 2 }, say: 'Two dioptres do the work the lens no longer can.' }, { label: 'Short-sighted, looking far', set: { rx: -3, d: 600, age: 25, gl: 0 }, say: 'Light meets in front of the retina.' }, { label: 'Long-sighted child', set: { rx: 3, d: 600, age: 9, gl: 0 }, say: 'A young lens hides the error by working all day.' }],
  run(p) {
    const amp = Math.max(0, 18.5 - 0.3 * p.age!), need = 100 / p.d! + p.rx! - p.gl!, use = clamp(need, 0, amp), blur = need - use, x = seq(60, 8, 75), room = amp - p.rx! + p.gl!, near = room > 0 ? 100 / room : Infinity
    return { plots: [{ title: 'Focusing range left at each age', x: 'Age (years)', y: 'Dioptres', xd: [8, 75], yd: [0, 17], series: [{ label: 'Range', x, y: x.map((a) => Math.max(0, 18.5 - 0.3 * a)), c: 1 }], marks: [{ x: p.age!, y: amp, dot: true }, { y: clamp(need, 0, 17), label: 'Needed now' }] }], reads: [{ label: 'Picture', value: Math.abs(blur) < 0.25 ? 'Sharp' : blur > 0 ? 'Focus behind the retina' : 'Focus in front of the retina', tone: Math.abs(blur) < 0.25 ? 'good' : 'warn' }, { label: 'Lens is adding', value: f1(use), unit: `of ${f1(amp)} D` }, { label: 'Nearest clear point', value: near > 600 ? 'none' : f0(near), unit: near > 600 ? '' : 'cm' }], fig: { kind: 'eye', at: () => ({ d: p.d!, use, blur, gl: p.gl! }) }, v: { blur, use, amp } }
  },
  steps: [{ title: 'Closer costs more', text: 'An object at 25 cm needs 4 dioptres, at 10 cm it needs 10. The ciliary muscle tightens and the lens rounds up.', task: 'At age 25, find a distance that can no longer be focused.', done: (o, p) => p.age! <= 26 && p.rx === 0 && o.v.blur! > 0.25 }, { title: 'The birthday problem', text: 'The lens stiffens a little every year.', task: 'Make a 35 cm page blurred by age alone.', done: (o, p) => p.d! >= 30 && p.d! <= 40 && p.rx === 0 && p.gl === 0 && o.v.blur! > 0.25 }, { title: 'Prescribe', text: 'Glasses add or remove dioptres before light enters the eye.', task: 'Make that page sharp again with glasses.', done: (o, p) => p.age! >= 48 && p.d! <= 40 && p.gl! > 0 && Math.abs(o.v.blur!) < 0.25 }],
}

/* 20. Glucose and insulin: Bergman minimal model with gut absorption */
const glu: Model = {
  seconds: 6, basis: 'Bergman minimal model with a gut absorption curve for 70 kg. For teaching only, not for dosing.',
  params: [{ id: 'c', label: 'Sugar drunk', min: 0, max: 120, step: 5, unit: 'g', v: 75 }, { id: 's', label: 'Insulin sensitivity', min: 10, max: 150, step: 1, unit: '%', v: 100 }, { id: 'b', label: 'Beta cells working', min: 0, max: 150, step: 1, unit: '%', v: 100 }, { id: 'g', label: 'Fasting glucose', min: 3.8, max: 14, step: 0.1, unit: 'mmol/L', v: 5 }],
  presets: [{ label: 'Insulin resistance', set: { s: 30, b: 140, g: 5.6, c: 75 }, say: 'Beta cells work overtime. Glucose is nearly normal, insulin is not.' }, { label: 'Type 2 diabetes', set: { s: 25, b: 35, g: 8.5, c: 75 }, say: 'Resistance plus tired beta cells: glucose stays high after two hours.' }, { label: 'Type 1 diabetes', set: { s: 100, b: 0, g: 11, c: 75 }, say: 'No insulin answer at all.' }],
  run(p) {
    const dt = 0.5, T = 240, x: number[] = [], g: number[] = [], ins: number[] = [], Ib = 7 + 5 * Math.max(0, 100 / p.s! - 1) * (p.b! / 100); let G = p.g!, X = 0, I = Ib, two = 0
    for (let i = 0; i <= T / dt; i++) {
      const t = i * dt; if (i % 4 === 0) { x.push(t); g.push(G); ins.push(I) } if (t === 120) two = G
      const Ra = (p.c! * 5.55 * 0.85 * (t / 32 ** 2) * Math.exp(-t / 32)) / 14
      G += dt * (-(0.022 + X) * (G - p.g!) - X * p.g! * 0.55 + Ra); G = Math.max(2.5, G); X += dt * (-0.03 * X + 0.03 * 4.6e-4 * (p.s! / 100) * Math.max(0, I - Ib)); I += dt * (-0.12 * (I - Ib) + (p.b! / 100) * 2.6 * Math.max(0, G - p.g! * 1.02))
    }
    const peak = Math.max(...g), cls = p.c !== 75 ? 'Use 75 g for the test' : two >= 11.1 || p.g! >= 7 ? 'Diabetes range' : two >= 7.8 ? 'Impaired tolerance' : p.g! >= 6.1 ? 'Impaired fasting glucose' : 'Normal'
    return { plots: [{ title: 'Blood glucose', x: 'Time (min)', y: 'mmol/L', xd: [0, T], yd: [2, Math.max(16, Math.ceil(peak + 1))], series: [{ label: 'Glucose', x, y: g, c: 2 }], zones: [{ y: [4, 7.8], label: 'Normal range after eating' }], marks: [{ x: 120, label: '2 hours' }] }, { title: 'Insulin', x: 'Time (min)', y: 'mU/L', xd: [0, T], yd: [0, Math.max(100, Math.ceil(Math.max(...ins) / 20) * 20)], series: [{ label: 'Insulin', x, y: ins, c: 1 }] }], reads: [{ label: 'Highest', value: f1(peak), unit: 'mmol/L' }, { label: 'At two hours', value: f1(two), unit: 'mmol/L', tone: two >= 11.1 ? 'bad' : two >= 7.8 ? 'warn' : 'good' }, { label: 'Reading', value: cls }], v: { peak, two, ins: Math.max(...ins) } }
  },
  steps: [{ title: 'A healthy answer', text: 'Glucose rises, beta cells answer, muscle and liver take the sugar up. After two hours it is under 7.8.' }, { title: 'Resistance is silent', text: 'When tissues listen less, beta cells shout louder.', task: 'Lower sensitivity to 40 % or less and compare the insulin curve.', done: (_, p) => p.s! <= 40 }, { title: 'Then they tire', text: 'Diabetes appears when beta cells can no longer keep up.', task: 'With 75 g, push the two-hour value above 11.1.', done: (o, p) => p.c === 75 && o.v.two! >= 11.1 }],
}

/* 21. Menstrual cycle, idealised */
const gs = (d: number, m: number, w: number) => Math.exp(-(((d - m) / w) ** 2) / 2)
const men: Model = {
  seconds: 7, basis: 'Idealised curves drawn to textbook timing. Each hormone is a share of its own peak, because their units differ.', drag: 'd',
  params: [{ id: 'd', label: 'Day of the cycle', min: 1, max: 28, step: 1, unit: '', v: 7 }, { id: 'n', label: 'Cycle length', min: 23, max: 35, step: 1, unit: 'days', v: 28 }, { id: 'p', label: 'Pregnancy', min: 0, max: 1, v: 0, opts: ['No', 'Yes'] }],
  presets: [{ label: 'Day before ovulation', set: { d: 13, n: 28, p: 0 }, say: 'High oestradiol switches from holding LH back to setting it off.' }, { label: 'Middle of the luteal phase', set: { d: 21, n: 28, p: 0 }, say: 'Progesterone from the corpus luteum prepares the lining.' }, { label: 'Pregnancy', set: { d: 28, n: 28, p: 1 }, say: 'hCG rescues the corpus luteum, so progesterone does not fall.' }],
  run(p) {
    const n = p.n!, o = n - 14, x = seq(200, 1, n), k = (d: number) => (p.p && d > o + 7 ? 1 : 0)
    const lh = x.map((d) => 100 * Math.min(1, 0.1 + 0.9 * gs(d, o, 0.75) + 0.04 * gs(d, o - 6, 4))), fsh = x.map((d) => 100 * Math.min(1, 0.22 + 0.38 * gs(d, 3, 2.6) + 0.62 * gs(d, o, 0.8) + 0.14 * (p.p ? 0 : gs(d, n, 2)) - 0.1 * gs(d, o + 7, 4)))
    const e2 = x.map((d) => 100 * Math.min(1, 0.1 + 0.9 * gs(d, o - 1, 2.1 * (d < o ? 1.25 : 0.55)) + (k(d) ? 0.52 + 0.012 * (d - o - 7) : 0.52 * gs(d, o + 7, 3)))), pr = x.map((d) => 100 * Math.min(1, 0.03 + (k(d) ? 0.95 : 0.95 * gs(d, o + 7, 3)))), en = x.map((d) => (d < 5 ? 6 - 1.1 * (d - 1) : d < o ? 1.8 + ((d - 5) / Math.max(1, o - 5)) * 7.6 : 9.4 + 2.8 * (1 - Math.exp(-(d - o) / 5)) - (p.p || d < n - 1.4 ? 0 : (d - n + 1.4) * 1.6)))
    const d = Math.min(p.d!, n), ph = d <= 5 ? 'Menstruation' : d < o - 1 ? 'Follicular phase' : d <= o + 1 ? 'Ovulation' : 'Luteal phase', mk = [{ x: d }, { x: o, label: 'Ovulation' }], at = (y: number[]) => y[Math.round(((d - 1) / (n - 1)) * 199)]!
    return { plots: [{ title: 'From the pituitary', x: 'Day', y: 'Share of its own peak (%)', xd: [1, n], yd: [0, 105], series: [{ label: 'LH', x, y: lh, c: 1 }, { label: 'FSH', x, y: fsh, c: 2 }], marks: mk }, { title: 'From the ovary', x: 'Day', y: 'Share of its own peak (%)', xd: [1, n], yd: [0, 105], series: [{ label: 'Oestradiol', x, y: e2, c: 3 }, { label: 'Progesterone', x, y: pr, c: 4 }], marks: [{ x: d }] }, { title: 'Lining of the uterus', x: 'Day', y: 'Thickness (mm)', xd: [1, n], yd: [0, 14], series: [{ label: 'Thickness', x, y: en, c: 5, fill: true }], marks: [{ x: d }] }], reads: [{ label: 'Phase', value: ph }, { label: 'Progesterone', value: f0(at(pr)), unit: '% of peak' }, { label: 'Lining', value: f1(at(en)), unit: 'mm' }], v: { o, d } }
  },
  steps: [{ title: 'Oestradiol climbs', text: 'FSH picks a follicle, and the follicle makes oestradiol. For most of this phase oestradiol holds LH back.', task: 'Move to the day of the LH surge.', done: (o) => Math.abs(o.v.d! - o.v.o!) < 1 }, { title: 'The second half is fixed', text: 'The luteal phase lasts about 14 days in nearly everyone. A long cycle has a long first half.', task: 'Set the cycle to 33 days or more and see which half grows.', done: (_, p) => p.n! >= 33 }, { title: 'If an embryo implants', text: 'hCG acts like LH and keeps the corpus luteum alive.', task: 'Switch pregnancy on.', done: (_, p) => p.p === 1 }],
}

export const MODELS: Record<string, Model> = { 'action-potential': hh, 'resting-potential': rest, synapse: syn, 'length-tension': lt, twitch: tw, 'cardiac-cycle': cyc, 'pv-loop': pv, ecg, baroreflex: baro, 'vessel-flow': flow, spirometry: spiro, 'lung-mechanics': mech, 'oxygen-curve': odc, shunt, gfr, countercurrent: cc, 'acid-base': ab, cochlea: coch, accommodation: eye, glucose: glu, 'menstrual-cycle': men }
