/**
 * The mathematics behind each lesson. Every curve on screen is solved from these equations when a control moves;
 * nothing is a stored picture. Sources are named in `basis` so a reviewer can check them.
 */
import { clamp } from '../lib/num'
import type { PlotSpec, Series } from '../ui/plot'

export type P = Record<string, number>
/** `top` names another control whose value is the highest this one may take, such as the last day of a cycle. */
export type Param = { id: string; label: string; min: number; max: number; top?: string; step?: number; unit?: string; v: number; log?: boolean; opts?: string[] }
export type Read = { label: string; value: string; unit?: string; tone?: 'good' | 'warn' | 'bad' }
export type Fig = { kind: 'membrane' | 'heart' | 'sarcomere' | 'eye' | 'lungs' | 'nephron'; at: (f: number) => Record<string, number> }
export type Out = { plots: PlotSpec[]; grid?: PlotSpec[]; reads: Read[]; fig?: Fig; paper?: boolean; v: P }
export type Step = { title: string; text: string; task?: string; done?: (o: Out, p: P) => boolean }
export type Model = { params: Param[]; presets: { label: string; set: P; say: string }[]; run: (p: P) => Out; seconds?: number; drag?: string; basis: string; steps: Step[] }
export const defaults = (m: Model): P => Object.fromEntries(m.params.map((p) => [p.id, p.v]))
/** Highest value a control may take now. */
export const most = (q: Param, v: P) => (q.top ? Math.min(q.max, v[q.top]!) : q.max)

const seq = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1))
const f0 = (x: number) => x.toFixed(0), f1 = (x: number) => x.toFixed(1), f2 = (x: number) => x.toFixed(2)
const pick = (y: number[], x: number[], f: number) => y[Math.round(clamp(f) * (x.length - 1))] ?? 0

/* 1. Hodgkin-Huxley squid axon, 1952 constants shifted to a resting potential of -65 mV */
const hh: Model = {
  seconds: 5, basis: 'Hodgkin and Huxley 1952, squid axon at 6.3 °C, solved every 0.01 ms.',
  params: [{ id: 'i', label: 'Stimulus strength', min: 0, max: 60, step: 0.5, unit: 'µA/cm²', v: 5 }, { id: 'd', label: 'Stimulus length', min: 0.2, max: 4, step: 0.1, unit: 'ms', v: 1 }, { id: 'gap', label: 'Second stimulus after', min: 0, max: 22, step: 0.5, unit: 'ms', v: 0 }, { id: 'na', label: 'Sodium channels blocked', min: 0, max: 100, step: 1, unit: '%', v: 0 }, { id: 'k', label: 'Potassium channels blocked', min: 0, max: 95, step: 1, unit: '%', v: 0 }],
  presets: [{ label: 'Tetrodotoxin', set: { i: 25, na: 95, k: 0, gap: 0 }, say: 'With most sodium channels blocked, this pulse no longer triggers a normal spike.' }, { label: 'Potassium block', set: { i: 25, na: 0, k: 80, gap: 0 }, say: 'Less outward potassium current slows repolarisation.' }, { label: 'Two shocks, 6 ms apart', set: { i: 15, na: 0, k: 0, gap: 6 }, say: 'The second shock lands in the refractory period.' }],
  run(p) {
    const dt = 0.01, T = 30, n = T / dt, keep = 10
    const vt = (a: number, V: number, s: number) => (Math.abs(V) < 1e-6 ? a * s : (a * V) / (1 - Math.exp(-V / s)))
    let V = -65, m = 0.0529, h = 0.5961, q = 0.3177
    const x: number[] = [], y: number[] = [], na: number[] = [], k: number[] = []
    const gN = 120 * (1 - p.na! / 100), gK = 36 * (1 - p.k! / 100)
    let peak = -65, spikes = 0, first = 0, up = false, peak2 = -99
    for (let i = 0; i <= n; i++) {
      const t = i * dt, on = (t >= 2 && t < 2 + p.d!) || (p.gap! > 0 && t >= 2 + p.gap! && t < 2 + p.gap! + p.d!)
      const am = vt(0.1, V + 40, 10), bm = 4 * Math.exp(-(V + 65) / 18), ah = 0.07 * Math.exp(-(V + 65) / 20), bh = 1 / (1 + Math.exp(-(V + 35) / 10)), an = vt(0.01, V + 55, 10), bn = 0.125 * Math.exp(-(V + 65) / 80)
      const a = gN * m ** 3 * h, b = gK * q ** 4
      if (i % keep === 0) { x.push(t); y.push(V); na.push(a); k.push(b) }
      V += dt * ((on ? p.i! : 0) - a * (V - 50) - b * (V + 77) - 0.3 * (V + 54.387))
      m += dt * (am * (1 - m) - bm * m); h += dt * (ah * (1 - h) - bh * h); q += dt * (an * (1 - q) - bn * q)
      peak = Math.max(peak, V); if (p.gap! > 0 && t > 2 + p.gap!) peak2 = Math.max(peak2, V)
      if (V > 0 && !up) { spikes++; up = true; if (!p.gap || t < 2 + p.gap) first++ } else if (V < -30) up = false
    }
    return {
      plots: [{ title: 'Membrane potential', x: 'Time (ms)', y: 'Millivolts, inside compared with outside', xd: [0, T], yd: [-90, 60], series: [{ label: 'Voltage', x, y, c: 1 }], zones: [{ x: [2, 2 + p.d!], label: '' }, ...(p.gap! > 0 ? [{ x: [2 + p.gap!, 2 + p.gap! + p.d!] as [number, number] }] : [])], marks: [{ y: -55, label: 'Near threshold' }] },
        { title: 'Channels open', x: 'Time (ms)', y: 'Conductance (mS/cm²)', xd: [0, T], yd: [0, 45], series: [{ label: 'Sodium', x, y: na, c: 2 }, { label: 'Potassium', x, y: k, c: 1 }] }],
      reads: [{ label: 'Upward crossings of 0 mV', value: String(spikes) }, { label: 'Highest voltage', value: f0(peak), unit: 'mV' }, ...(p.gap! > 0 ? [{ label: 'After second shock', value: f0(peak2), unit: 'mV' }] : [])],
      fig: { kind: 'membrane', at: (f) => ({ v: pick(y, x, f), na: pick(na, x, f) / 36, k: pick(k, x, f) / 14 }) }, v: { spikes, first, peak, peak2 },
    }
  },
  steps: [
    { title: 'Below threshold', text: 'A small push opens a few sodium channels, but potassium leaks out faster and the voltage slides back.', task: 'With both channels unblocked, use one 1 ms pulse. Raise its strength from 5 µA/cm² until it fires.', done: (o, p) => !p.na && !p.k && !p.gap && Math.abs(p.d! - 1) < 0.05 && p.i! > 5 && o.v.spikes! >= 1 },
    { title: 'All or nothing', text: 'Once it fires, more current hardly changes the height. Sodium entry now drives itself.', task: 'Use one 1 ms pulse with channels unblocked. Try 12 µA/cm², then finish at 24 µA/cm² and compare the peaks.', done: (o, p) => p.i === 24 && Math.abs(p.d! - 1) < 0.05 && !p.na && !p.k && !p.gap && o.v.spikes === 1 && hh.run({ ...p, i: 12 }).v.spikes === 1 },
    { title: 'Refractory period', text: 'Many sodium channels are inactivated after a spike. As they recover and potassium conductance falls, another spike becomes easier.', task: 'Keep both channels unblocked. Give a separate second pulse after the first spike crosses 0 mV, early enough that no second spike occurs.', done: (o, p) => p.gap! > p.d! && o.v.first === 1 && o.v.spikes === 1 && !p.na && !p.k },
    { title: 'Block a channel', text: 'Local anaesthetics block sodium channels. Block enough of them and the message stops.', task: 'Start with a single pulse that fires with both channels unblocked. Block sodium channels alone until the spike disappears.', done: (o, p) => p.na! > 0 && !p.k && !p.gap && o.v.spikes === 0 && hh.run({ ...p, na: 0 }).v.spikes === 1 },
  ],
}

/* 2. Goldman-Hodgkin-Katz voltage for K and Na */
const ghk = (Ko: number, a: number) => 61.5 * Math.log10((Ko + a * 145) / (140 + a * 12))
const rest: Model = {
  basis: 'Goldman equation for potassium and sodium at 37 °C. Inside: 140 mmol/L potassium, 12 mmol/L sodium.', drag: 'ko',
  params: [{ id: 'ko', label: 'Potassium outside', min: 1, max: 100, unit: 'mmol/L', v: 4, log: true }, { id: 'a', label: 'Sodium leak, compared with potassium', min: 0.1, max: 2000, unit: '%', v: 2, log: true }],
  presets: [{ label: 'High potassium', set: { ko: 8, a: 2 }, say: 'High potassium makes resting voltage less negative. Severe hyperkalaemia can inactivate sodium channels and cause dangerous arrhythmias.' }, { label: 'Low potassium', set: { ko: 2.5, a: 2 }, say: 'More negative at rest: weak muscles.' }, { label: 'Sodium channels open', set: { ko: 4, a: 1500 }, say: 'High sodium permeability drives voltage towards the positive sodium equilibrium potential, as during the upstroke.' }],
  run(p) {
    const x = Array.from({ length: 90 }, (_, i) => 10 ** ((i / 89) * 2)), a = p.a! / 100, V = ghk(p.ko!, a), E = 61.5 * Math.log10(p.ko! / 140)
    return { plots: [{ title: 'Resting voltage against potassium', x: 'Potassium outside (mmol/L)', y: 'Millivolts', xd: [1, 100], yd: [-140, 70], log: true, series: [{ label: 'This cell', x, y: x.map((k) => ghk(k, a)), c: 1 }, { label: 'Only potassium leaks', x, y: x.map((k) => 61.5 * Math.log10(k / 140)), c: 2, dash: true }], zones: [{ x: [3.5, 5], label: 'Normal' }], marks: [{ x: p.ko!, y: V, dot: true, label: `${f0(V)} mV` }] }], reads: [{ label: 'This cell', value: f0(V), unit: 'mV' }, { label: 'Potassium balance point', value: f0(E), unit: 'mV' }, { label: 'Pull on potassium', value: f0(V - E), unit: 'mV outwards' }], v: { V, E } }
  },
  steps: [
    { title: 'Potassium sets the voltage', text: 'Potassium tends to leave, making the inside negative. Electrical attraction opposes its loss. With a sodium leak, some potassium still flows out at rest.', task: 'Raise outside potassium to 8 or more.', done: (_, p) => p.ko! >= 8 },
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
    const at = (ms: number) => Math.round(ms / dt), ex = Array.from({ length: p.n! }, (_, i) => at(10 + (p.n! > 1 ? (p.s! * i) / (p.n! - 1) : 0))), ih = Array.from({ length: p.inh! }, () => at(9)) // whole steps, so each input counts exactly once
    for (let i = 0; i <= T / dt; i++) {
      const t = i * dt
      for (const e of ex) if (e === i) ge += 0.165
      for (const e of ih) if (e === i) gi += 0.42
      ge -= (dt * ge) / 3; gi -= (dt * gi) / 8
      let show = V
      if (ref > 0) { ref -= dt; V = -73; show = ref > 2.2 ? 25 : -73 } else { V += (dt / 15) * (-(V + 70) - ge * V - gi * (V + 72)); peak = Math.max(peak, V); if (V >= -55) { spikes++; ref = 3; V = -73 } show = ref > 0 ? 25 : V }
      if (i % 4 === 0) { x.push(t); y.push(show) }
    }
    return { plots: [{ title: 'Voltage at the cell body', x: 'Time (ms)', y: 'Millivolts', xd: [0, T], yd: [-80, 35], series: [{ label: 'Voltage', x, y, c: 1 }], marks: [{ y: -55, label: 'Threshold' }], zones: p.n! ? [{ x: [10, 10.4 + (p.n! > 1 ? p.s! : 0)], label: p.n === 1 ? 'Excitatory input' : 'Excitatory inputs' }] : [] }], reads: [{ label: 'Spikes', value: String(spikes), tone: spikes ? 'good' : undefined }, { label: 'Closest to threshold', value: spikes ? 'reached' : -55 - peak < 0.05 ? '<0.1' : f1(-55 - peak), unit: spikes ? '' : 'mV short' }], v: { spikes, peak } }
  },
  steps: [
    { title: 'One input is not enough', text: 'Here one excitatory input raises voltage by about 1–2 mV. Its effect fades over tens of milliseconds.', task: 'Make the neuron fire by adding inputs.', done: (o) => o.v.spikes! > 0 },
    { title: 'Timing counts', text: 'Inputs that arrive together add up. The same inputs spread out may never reach threshold.', task: 'Set inhibition to zero. Choose enough excitatory inputs to fire together, then spread those same inputs until the neuron stays quiet.', done: (o, p) => p.s! > 0 && p.inh === 0 && o.v.spikes === 0 && syn.run({ ...p, s: 0 }).v.spikes! > 0 },
    { title: 'Inhibition', text: 'Inhibitory synapses hold the voltage near rest.', task: 'Silence 12 simultaneous inputs with inhibition.', done: (o, p) => p.n === 12 && p.s === 0 && p.inh! > 0 && o.v.spikes === 0 },
  ],
}

/* 4. Sarcomere length-tension, Gordon Huxley Julian 1966 */
const act = (L: number) => { const k: [number, number][] = [[1.27, 0], [1.67, 0.84], [2.0, 1], [2.25, 1], [3.65, 0]]; if (L <= 1.27 || L >= 3.65) return 0; for (let i = 1; i < k.length; i++) if (L <= k[i]![0]) { const [a, b] = [k[i - 1]!, k[i]!]; return a[1] + ((L - a[0]) / (b[0] - a[0])) * (b[1] - a[1]) } return 0 }
const pas = (L: number) => (L > 2.3 ? 0.0354 * (Math.exp(2.5 * (L - 2.3)) - 1) : 0)
const lt: Model = {
  basis: 'Approximate active force based on Gordon, Huxley and Julian’s frog fibres (1966). The model broadens the plateau slightly and adds an illustrative passive exponential.', drag: 'L',
  params: [{ id: 'L', label: 'Sarcomere length', min: 1.3, max: 3.7, step: 0.01, unit: 'µm', v: 2.9 }, { id: 'a', label: 'Activation', min: 0, max: 100, step: 1, unit: '%', v: 100 }],
  presets: [{ label: 'Best overlap', set: { L: 2.1 }, say: 'Every myosin head can reach actin.' }, { label: 'Overstretched', set: { L: 3.5 }, say: 'The filaments barely overlap. Passive tension dominates, but some active force remains.' }, { label: 'Squashed', set: { L: 1.45 }, say: 'Thin filaments collide and thick filaments hit the Z lines.' }],
  run(p) {
    const x = seq(120, 1.2, 3.75), k = p.a! / 100, a = act(p.L!) * k, b = pas(p.L!)
    return { plots: [{ title: 'Force at each length', x: 'Sarcomere length (µm)', y: 'Force, as a share of the greatest active force', xd: [1.2, 3.75], yd: [0, 1.4], series: [{ label: 'Total', x, y: x.map((l) => act(l) * k + pas(l)), c: 1 }, { label: 'Active', x, y: x.map((l) => act(l) * k), c: 2 }, { label: 'Passive', x, y: x.map(pas), c: 3, dash: true }], marks: [{ x: p.L!, y: a + b, dot: true }] }], reads: [{ label: 'Active force', value: f0(a * 100), unit: '%' }, { label: 'Passive force', value: f0(b * 100), unit: '%' }, { label: 'Total', value: f0((a + b) * 100), unit: '%' }], fig: { kind: 'sarcomere', at: () => ({ L: p.L!, a: k }) }, v: { a, b } }
  },
  steps: [{ title: 'Find the peak', text: 'Force depends on how many myosin heads can reach actin.', task: 'Set the length that gives full active force.', done: (o) => o.v.a! >= 0.99 }, { title: 'Too long', text: 'Stretch pulls the filaments apart. Passive force from titin rises as active force falls.', task: 'Stretch until passive force beats active force.', done: (o) => o.v.b! > o.v.a! }, { title: 'Heart muscle', text: 'Heart muscle normally works on the rising part of its own length–tension curve. More filling increases force at the same contractility.' }],
}

/* 5. Twitch summation */
const tw: Model = {
  seconds: 5, basis: 'Each stimulus adds a pulse peaking after 28 or 75 ms. A saturating curve converts their sum to force. Here less than 2% ripple counts as fused and 2% to under 60% as partly fused.',
  params: [{ id: 'f', label: 'Stimuli each second', min: 1, max: 100, step: 1, unit: 'Hz', v: 4 }, { id: 't', label: 'Fibre type', min: 0, max: 1, v: 0, opts: ['Fast', 'Slow'] }],
  presets: [{ label: 'Slow fibre at 20 Hz', set: { f: 20, t: 1 }, say: 'Slow fibres fuse at a low rate, which suits posture.' }, { label: 'Fast fibre at 20 Hz', set: { f: 20, t: 0 }, say: 'The same rate still shows ripples in a fast fibre.' }],
  run(p) {
    const tau = p.t ? 75 : 28, T = 1500, x = seq(500, 0, T), stim: number[] = []
    for (let t = 50; t < 1150; t += 1000 / p.f!) stim.push(t)
    const y = x.map((t) => { let s = 0; for (const u of stim) if (t > u) s += ((t - u) / tau) * Math.exp(1 - (t - u) / tau); return (100 * s ** 1.6) / (s ** 1.6 + 2.4) })
    const late = y.filter((_, i) => x[i]! > 750 && x[i]! < 1120), hi = Math.max(...late), lo = Math.min(...late), ripple = hi > 0 ? (hi - lo) / hi : 1
    return { plots: [{ title: 'Force', x: 'Time (ms)', y: 'Share of maximum force (%)', xd: [0, T], yd: [0, 105], series: [{ label: 'Force', x, y, c: 2 }] }], reads: [{ label: 'Peak force', value: f0(Math.max(...y)), unit: '%' }, { label: 'Ripple', value: ripple < 0.02 ? '<2' : ripple < 0.6 && f0(ripple * 100) === '60' ? '<60' : f0(ripple * 100), unit: '%' }, { label: 'State', value: ripple < 0.02 ? 'Fused tetanus' : ripple < 0.6 ? 'Partly fused' : 'Single twitches' }], v: { ripple, hi } }
  },
  steps: [{ title: 'Single twitches', text: 'Calcium is pumped away before the next stimulus arrives, so each twitch stands alone.', task: 'Raise the rate until the twitches start to climb on each other.', done: (o) => o.v.ripple! < 0.6 }, { title: 'Tetanus', text: 'With no time to relax, force becomes smooth and several times stronger.', task: 'Reach a fused tetanus.', done: (o) => o.v.ripple! < 0.02 }, { title: 'Fibre type', text: 'Slow fibres hold on to calcium longer.', task: 'Fuse a slow fibre at 30 Hz or less.', done: (o, p) => p.t === 1 && p.f! <= 30 && o.v.ripple! < 0.02 }],
}

/* 6, 7. Left ventricle: time-varying elastance with a three-element windkessel */
type Beat = { t: number[]; lv: number[]; ao: number[]; la: number[]; vol: number[]; edv: number; esv: number; rr: number; map: number; sys: number; dia: number; ed: number; open: number; shut: number; mo: number; mc: number; ok: boolean }
export function heart(p: { hr: number; e: number; r: number; f: number; c: number }): Beat {
  const rr = 60 / p.hr, ts = Math.min(0.37, 0.378 * rr ** 0.75), dt = 0.0005, N = Math.round(rr / dt), pr = Math.min(0.16, rr * 0.22)
  let V = 110, Pa = 80, o: Beat | null = null
  const act = (t: number) => (t < 0 ? 0 : t < ts ? (0.5 * (1 - Math.cos((Math.PI * t) / ts))) ** 0.72 : t < 1.5 * ts ? 0.5 * (1 + Math.cos((2 * Math.PI * (t - ts)) / ts)) : 0)
  for (let b = 0; b < 26; b++) {
    const last = b === 25, t: number[] = [], lv: number[] = [], ao: number[] = [], la: number[] = [], vol: number[] = []
    let hi = 0, lo = 999, sum = 0, big = 0, small = 999, ed = 0, open = 0, shut = 0, mo = 0, mc = 0, wasA = false, wasM = true, order = '', both = false
    for (let i = 0; i < N; i++) {
      const s = i * dt, e = act(s - pr), P = e * p.e * (V - 5) + (1 - e) * 1.0 * (Math.exp(0.0225 * (V - 5)) - 1)
      const L = p.f + p.f * 0.55 * Math.exp(-(((s - pr * 0.86) / 0.05) ** 2)) + p.f * 0.22 * Math.exp(-(((s - pr - ts * 1.12) / 0.07) ** 2))
      const qm = L > P ? (L - P) / 0.012 : 0, qa = P > Pa ? (P - Pa) / 0.06 : 0
      if (qa > 0 !== wasA) order += wasA ? 'a' : 'A'; if (qm > 0 !== wasM) order += wasM ? 'm' : 'M'; both ||= qa > 0 && qm > 0
      if (qa > 0 && !wasA) open = s; if (qa === 0 && wasA) shut = s; if (qm > 0 && !wasM && s > pr) mo = s; if (qm === 0 && wasM) { mc = s; ed = P } wasA = qa > 0; wasM = qm > 0
      V += dt * (qm - qa); Pa += (dt * (qa - Pa / p.r)) / p.c
      const root = Pa + qa * 0.035; hi = Math.max(hi, root); lo = Math.min(lo, root); sum += root; big = Math.max(big, V); small = Math.min(small, V)
      if (last && i % 4 === 0) { t.push(s * 1000); lv.push(P); ao.push(root); la.push(L); vol.push(V) }
    }
    if (last) o = { t, lv, ao, la, vol, edv: big, esv: small, rr, map: sum / N, sys: hi, dia: lo, ed, open: open * 1000, shut: shut * 1000, mo: mo * 1000, mc: mc * 1000, ok: order === 'mAaM' && !both } // mitral shuts, aortic opens, aortic shuts, mitral opens
  }
  return o!
}
const HP: Param[] = [{ id: 'hr', label: 'Heart rate', min: 40, max: 170, step: 1, unit: '/min', v: 72 }, { id: 'f', label: 'Filling pressure', min: 3, max: 25, step: 0.5, unit: 'mmHg', v: 9 }, { id: 'e', label: 'Strength of contraction', min: 0.5, max: 5, step: 0.05, unit: 'mmHg/mL', v: 2.4 }, { id: 'r', label: 'Resistance of the arteries', min: 0.4, max: 2.6, step: 0.05, unit: 'mmHg·s/mL', v: 1.05 }, { id: 'c', label: 'Give in the aorta', min: 0.4, max: 3, step: 0.05, unit: 'mL/mmHg', v: 1.5 }]
const HPRE = [{ label: 'Bleeding', set: { hr: 110, f: 4, e: 2.8, r: 1.5, c: 1.5 }, say: 'Little filling, so little to pump. Rate and resistance rise to protect the pressure.' }, { label: 'Failing heart', set: { hr: 88, f: 20, e: 0.95, r: 1.25, c: 1.5 }, say: 'Weak contraction leaves more blood behind. Here we also set a high filling pressure, which can cause lung congestion.' }, { label: 'Hypertension', set: { hr: 72, f: 11, e: 3.2, r: 1.85, c: 0.9 }, say: 'High resistance and low aortic compliance raise systolic pressure. This example also changes filling and contractility.' }, { label: 'Exercise', set: { hr: 145, f: 12, e: 4.2, r: 0.55, c: 1.6 }, say: 'Strong, fast and with wide open arteries: output more than doubles.' }]
const heartReads = (b: Beat): Read[] => { if (!b.ok) return [{ label: 'This combination', value: 'Not shown', unit: 'These settings fall outside the four-phase model. Adjust the controls.', tone: 'warn' }]; const sv = b.edv - b.esv, ef = (100 * sv) / b.edv, co = (sv * 60) / b.rr / 1000; return [{ label: 'Stroke volume', value: f0(sv), unit: 'mL' }, { label: 'Ejection fraction', value: f0(ef), unit: '%' }, { label: 'Output', value: f1(co), unit: 'L/min' }, { label: 'Pressure', value: `${f0(b.sys)}/${f0(b.dia)}`, unit: 'mmHg', tone: b.map < 60 ? 'bad' : b.sys > 140 ? 'warn' : undefined }] }
const heartFig = (b: Beat): Fig => ({ kind: 'heart', at: (f) => { const i = Math.round(clamp(f) * (b.t.length - 1)); return { vol: b.vol[i]!, lv: b.lv[i]!, mitral: b.la[i]! > b.lv[i]! ? 1 : 0, aortic: b.lv[i]! > b.ao[i]! - 0.4 && b.t[i]! >= b.open && b.t[i]! <= b.shut ? 1 : 0 } } })
const heartV = (b: Beat): P => (b.ok ? { sv: b.edv - b.esv, ef: (b.edv - b.esv) / b.edv, map: b.map, edv: b.edv, esv: b.esv, sys: b.sys } : { sv: NaN, ef: NaN, map: NaN, edv: NaN, esv: NaN, sys: NaN })
/** A beat whose valves overlap or open twice has no four phases, so its curves are left out. */
const drawn = (b: Beat, y: number[]) => (b.ok ? y : y.map(() => NaN))
const asHeart = (p: P) => heart({ hr: p.hr!, e: p.e!, r: p.r!, f: p.f!, c: p.c! })
const BASIS = 'Time-varying elastance of the ventricle (Suga and Sagawa) joined to a three-element windkessel. One chamber is modelled; the atrium supplies a set pressure.'
const cyc: Model = {
  seconds: 5, basis: BASIS, params: HP, presets: HPRE,
  run(p) {
    const b = asHeart(p), T = b.rr * 1000
    return { plots: [{ title: 'Pressures', x: 'Time (ms)', y: 'mmHg', xd: [0, T], yd: [0, Math.max(130, Math.ceil((b.sys * 1.08) / 20) * 20)], series: [{ label: 'Left ventricle', x: b.t, y: drawn(b, b.lv), c: 2 }, { label: 'Aorta', x: b.t, y: drawn(b, b.ao), c: 1 }, { label: 'Left atrium', x: b.t, y: drawn(b, b.la), c: 3 }], zones: b.ok ? [{ x: [b.mc, b.open] }, { x: [b.shut, b.mo] }] : [], marks: b.ok ? [{ x: b.mc, label: 'S1' }, { x: b.shut, label: 'S2' }] : [] }, { title: 'Ventricular volume', x: 'Time (ms)', y: 'mL', xd: [0, T], yd: [0, Math.max(160, Math.ceil((b.edv * 1.1) / 20) * 20)], series: [{ label: 'Volume', x: b.t, y: drawn(b, b.vol), c: 2 }] }], reads: heartReads(b), fig: b.ok ? heartFig(b) : undefined, v: { ...heartV(b), iv: b.open - b.mc } }
  },
  steps: [{ title: 'Four valves, two sounds', text: 'S1 accompanies mitral and tricuspid closure. S2 accompanies aortic and pulmonary closure. Only the left heart is shown. In each shaded interval both left valves are shut and volume is constant.', task: 'Play the beat and watch the valves.' }, { title: 'Speed takes from filling', text: 'A faster heart shortens rest much more than contraction.', task: 'Raise the rate above 130 and look at the volume.', done: (o, p) => p.hr! > 130 && o.v.sv! > 0 }, { title: 'The aorta stores a push', text: 'A stiffer aorta stretches less for a given pressure rise. Here pulse pressure widens as compliance falls.', task: 'Stiffen the aorta below 0.8.', done: (o, p) => p.c! < 0.8 && o.v.sv! > 0 }],
}
const pv: Model = {
  seconds: 5, basis: BASIS, params: HP, presets: HPRE,
  run(p) {
    const b = asHeart(p), g = heart({ hr: 72, e: 2.4, r: 1.05, f: 9, c: 1.5 }), xm = Math.max(180, Math.ceil((b.edv * 1.12) / 20) * 20), v = seq(60, 5, xm), close = <T,>(a: T[]) => [...a, a[0]!]
    const s: Series[] = [{ label: 'Resting loop', x: close(g.vol), y: close(g.lv), ghost: true }, { label: 'Strength line', x: v, y: v.map((x) => p.e! * (x - 5)), c: 2, dash: true }, { label: 'Filling curve', x: v, y: v.map((x) => Math.exp(0.0225 * (x - 5)) - 1), c: 3, dash: true }, { label: 'This heart', x: close(b.vol), y: close(drawn(b, b.lv)), c: 1, fill: false }]
    return { plots: [{ title: 'Pressure against volume', x: 'Volume (mL)', y: 'Pressure (mmHg)', xd: [0, xm], yd: [0, Math.max(150, Math.ceil((b.sys * 1.15) / 20) * 20)], loop: true, series: s }], reads: heartReads(b), fig: b.ok ? heartFig(b) : undefined, v: heartV(b) }
  },
  steps: [{ title: 'Read the loop', text: 'It runs anticlockwise. Bottom: filling. Right side: squeezing with both valves shut. Top: ejection. Left side: relaxing. Its width is the stroke volume.' }, { title: 'Preload', text: 'More filling stretches the wall and the next beat ejects more.', task: 'Raise the filling pressure until stroke volume passes 80 mL.', done: (o, p) => p.f! > 9 && +f0(o.v.sv!) > 80 }, { title: 'Afterload', text: 'With other settings fixed, higher resistance increases afterload. More blood remains after ejection and the loop narrows.', task: 'Raise resistance above 1.8 and watch the loop narrow.', done: (o, p) => p.r! > 1.8 && o.v.sv! > 0 }, { title: 'Contractility', text: 'A steeper strength line means more pressure at the same volume. Stronger contraction usually leaves less blood behind.', task: 'Raise strength of contraction above 2.4 mmHg/mL and reach a displayed ejection fraction above 70%.', done: (o, p) => p.e! > 2.4 && +f0(100 * o.v.ef!) > 70 }],
}

/* 8. ECG from a moving dipole */
const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'], LA = [0, 60, 120, -150, -30, 90]
const ecg: Model = {
  seconds: 6, basis: 'Each wave is a Gaussian heart vector projected on the six limb leads (after McSharry 2003). Shapes are schematic, not from a patient.',
  params: [{ id: 'lead', label: 'Rhythm strip', min: 0, max: 5, v: 1, opts: LEADS }, { id: 'rh', label: 'Rhythm', min: 0, max: 4, v: 0, opts: ['Sinus', 'Atrial fibrillation', 'First degree', 'Wenckebach', 'Complete block'] }, { id: 'hr', label: 'Heart rate', min: 35, max: 160, step: 1, unit: '/min', v: 72 }, { id: 'ax', label: 'Electrical axis', min: -90, max: 180, step: 1, unit: '°', v: 50 }, { id: 'w', label: 'QRS width', min: 80, max: 180, step: 2, unit: 'ms', v: 90 }, { id: 'st', label: 'ST injury, inferior wall', min: 0, max: 0.5, step: 0.01, unit: 'mV', v: 0 }],
  presets: [{ label: 'Inferior infarct', set: { rh: 0, hr: 58, ax: 60, st: 0.35, lead: 5, w: 90 }, say: 'ST rises in II, III and aVF and sinks in I and aVL.' }, { label: 'Left axis', set: { rh: 0, ax: -50, st: 0, lead: 1, w: 100 }, say: 'Lead I stays upright while II turns down.' }, { label: 'Atrial fibrillation', set: { rh: 1, hr: 110, st: 0, ax: 50, lead: 1, w: 90 }, say: 'No P waves and no pattern in the spacing.' }, { label: 'Complete block', set: { rh: 4, hr: 38, w: 140, st: 0, ax: 20, lead: 1 }, say: 'P waves and QRS complexes keep their own time.' }],
  run(p) {
    const T = 6000, dt = 4, R = 60000 / p.hr!, beats: { q: number; rr: number }[] = [], ps: number[] = []; let s = 7
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
    // the rhythm sets the limits: a lower pacemaker is slow, and a tiring AV node cannot follow a fast atrium
    const ws = p.w! / 90, rate = p.rh === 4 ? Math.min(p.hr!, 45) : p.rh === 3 ? Math.min(p.hr!, 80) : p.hr!, qrs = (P: number, pr: number) => P + 5 + pr + 32 * ws // PR runs from the start of P to the start of QRS; q is near the R peak
    if (p.rh === 1) for (let t = 200; t < T + 400; ) { const rr = R * (0.6 + rnd() * 0.8); beats.push({ q: t, rr }); t += rr }
    else if (p.rh === 3) { const PP = (0.75 * 60000) / rate; let k = 0; for (let t = 100; t < T + 400; t += PP) { ps.push(t); const pr = [170, 230, 285, 0][k % 4]!; if (pr) beats.push({ q: qrs(t, pr), rr: PP }); k++ } } // four P waves carry three beats
    else if (p.rh === 4) { for (let t = 60; t < T + 400; t += 760) ps.push(t); for (let t = 420; t < T + 400; t += 60000 / rate) beats.push({ q: t, rr: 1400 }) }
    else { const pr = p.rh === 2 ? 280 : 160; for (let t = 60; t < T + 400; t += R) { ps.push(t); beats.push({ q: qrs(t, pr), rr: R }) } }
    const V: [number, number, number, number][] = [] // time, width, magnitude, angle
    for (const t of ps) V.push([t + 45, 20, 0.13, 55])
    for (const b of beats) { V.push([b.q - 18 * ws, 7 * ws, 0.16, p.ax! + 150], [b.q + 8 * ws, 11 * ws, 1.15, p.ax!], [b.q + 34 * ws, 9 * ws, 0.3, p.ax! - 165]); const q = 0.86 * Math.sqrt(b.rr / 1000) + 0.02; V.push([b.q + 300 * q, 48 * Math.sqrt(q), 0.28, p.w! > 125 ? p.ax! + 180 : p.ax! * 0.6 + 12]); if (p.st) V.push([b.q + 135, 62, p.st, 105]) }
    const x = Array.from({ length: T / dt + 1 }, (_, i) => i * dt), sig = (li: number) => { const g = (LA[li]! * Math.PI) / 180, k = li > 2 ? 0.866 : 1, y = x.map((t) => (p.rh === 1 ? k * (0.035 * Math.sin(t / 26 + Math.sin(t / 170) * 2) * Math.cos(g) + 0.02 * Math.sin(t / 17) * Math.sin(g)) : 0)); for (const [m, w, a, d] of V) { const c = a * Math.cos((d * Math.PI) / 180 - g) * k; const lo = Math.max(0, Math.floor((m - 4 * w) / dt)), hi = Math.min(x.length - 1, Math.ceil((m + 4 * w) / dt)); for (let i = lo; i <= hi; i++) y[i]! += c * Math.exp(-(((x[i]! - m) / w) ** 2) / 2) } return y }
    const sx = x.map((t) => t / 1000), area = (li: number) => { const c = (d: number) => Math.cos(((p.ax! + d - LA[li]!) * Math.PI) / 180); return 0.16 * 7 * c(150) + 1.15 * 11 * c(0) + 0.3 * 9 * c(-165) }, net = (li: number) => area(li) / 9.1 // signed area of the whole QRS, as a share of its greatest
    const way = (n: number) => (Math.abs(n) < 0.1 ? 'balanced' : n > 0 ? 'up' : 'down'), seen = beats.filter((b) => b.q >= 0 && b.q <= T), hz = p.rh === 1 ? ((seen.length - 1) * 60000) / (seen.at(-1)!.q - seen[0]!.q) : rate
    const axis = p.ax! < -30 ? 'Left axis deviation' : p.ax! > 90 ? 'Right axis deviation' : 'Normal axis'
    return { paper: true, plots: [{ title: `Lead ${LEADS[p.lead!]}`, x: 'Time (s)', y: 'Voltage (mV). Use the axis labels for timing and amplitude.', xd: [0, 6], yd: [-1.5, 1.7], series: [{ label: LEADS[p.lead!]!, x: sx, y: sig(p.lead!), c: 1 }] }],
      grid: LEADS.map((l, i) => { const y = sig(i), n = Math.round(2000 / dt); return { title: l, x: '', y: '', xd: [0, 2] as [number, number], yd: [-1.5, 1.7] as [number, number], series: [{ label: l, x: sx.slice(0, n), y: y.slice(0, n), c: 1 as const }] } }),
      reads: [{ label: 'Axis', value: `${f0(p.ax!)}°`, unit: axis.replace(' axis', '').replace('Normal', 'normal').toLowerCase(), tone: axis.startsWith('Normal') ? 'good' : 'warn' }, { label: 'QRS', value: p.w! >= 120 ? 'wide' : 'narrow', unit: `${f0(p.w!)} ms, nominal`, tone: p.w! >= 120 ? 'warn' : undefined }, { label: 'Lead I and aVF', value: `${way(net(0))}, ${way(net(5))}` }, { label: p.rh === 1 ? 'Ventricular rate, average' : 'Ventricular rate', value: f0(hz), unit: rate < p.hr! ? '/min, capped in this model' : '/min' }], v: { ax: p.ax!, i: net(0), f: net(5), ii: net(1), hz } }
  },
  steps: [{ title: 'Six views of one arrow', text: 'Each limb lead records a projection of cardiac electrical activity. A vector pointing along a lead gives its largest positive projection in that lead as the vector turns. Lead scaling also affects the heights you compare.', task: 'Turn the axis until the net QRS in lead II is nearly zero.', done: (o) => Math.abs(o.v.ii!) < 0.12 }, { title: 'Axis in two looks', text: 'Upright in I and aVF means a normal axis.', task: 'Find an axis where I is up and aVF is down.', done: (o) => o.v.i! > 0.1 && o.v.f! < -0.1 }, { title: 'Injury', text: 'In this inferior STEMI example, ST elevation in II, III and aVF may be accompanied by reciprocal depression in I and aVL.', task: 'Use sinus rhythm at 72/min, axis +50° and QRS width 90 ms, or select the Inferior infarct preset. Set inferior ST injury to at least 0.20 mV and look for reciprocal depression in I and aVL.', done: (_, p) => p.st! >= 0.2 && p.rh === 0 && p.w === 90 && ((p.hr === 72 && p.ax === 50) || (p.hr === 58 && p.ax === 60)) }, { title: 'Dropped beats', text: 'In Wenckebach block the PR interval grows until one beat is missing.', task: 'Show Wenckebach block.', done: (_, p) => p.rh === 3 }],
}

/* 9. Baroreflex */
const baro: Model = {
  seconds: 6, basis: 'Mean pressure = output × resistance, with a first-order reflex acting on rate, strength and resistance. A teaching model with rounded constants.',
  params: [{ id: 'l', label: 'Blood lost', min: 0, max: 45, step: 1, unit: '%', v: 15 }, { id: 'g', label: 'Reflex strength', min: 0, max: 100, step: 1, unit: '%', v: 100 }, { id: 'b', label: 'Beta blocker', min: 0, max: 1, v: 0, opts: ['No', 'Yes'] }],
  presets: [{ label: 'No reflex', set: { l: 15, g: 0, b: 0 }, say: 'The same loss now drops the pressure at once.' }, { label: 'On a beta blocker', set: { l: 25, g: 100, b: 1 }, say: 'The heart rate barely rises, so a normal pulse can hide serious bleeding.' }, { label: 'Severe bleeding', set: { l: 42, g: 100, b: 0 }, say: 'With this severe loss the model reaches its reflex limit. Pressure can fall much earlier in a patient.' }],
  run(p) {
    const dt = 0.05, T = 120, x: number[] = [], m: number[] = [], h: number[] = []; let P = 93, Pf = 93, s = 0
    for (let i = 0; i <= T / dt; i++) {
      const t = i * dt, loss = (p.l! / 100) * clamp((t - 15) / 15), k = p.b ? 0.18 : 1, HR = clamp(70 * (1 + 1.2 * s * k), 35, 178), sv = 72 * Math.max(0.08, 1 - 2.05 * loss) * (1 + 0.22 * s * k), tpr = 93 / (70 * 72) * (1 + 0.75 * s)
      P += dt * (HR * sv * tpr - P) / 1.6; Pf += (dt * (P - Pf)) / 1.2; s += (dt * (clamp((p.g! / 100) * 0.034 * (93 - Pf), -0.4, 1) - s)) / 4
      if (i % 5 === 0) { x.push(t); m.push(P); h.push(HR) }
    }
    const e = m.at(-1)!, r = h.at(-1)!, cls = p.l! < 15 ? 'Class 1' : p.l! < 30 ? 'Class 2' : p.l! < 40 ? 'Class 3' : 'Class 4'
    return { plots: [{ title: 'Mean arterial pressure', x: 'Time (s)', y: 'mmHg', xd: [0, T], yd: [0, 110], series: [{ label: 'Pressure', x, y: m, c: 2 }], zones: [{ x: [15, 30], label: 'Bleeding' }], marks: [{ y: 65, label: '65 mmHg reference. Shock can occur above this.' }] }, { title: 'Heart rate', x: 'Time (s)', y: 'Beats per minute', xd: [0, T], yd: [30, 180], series: [{ label: 'Heart rate', x, y: h, c: 1 }] }], reads: [{ label: 'Pressure after', value: f0(e), unit: 'mmHg', tone: e < 65 ? 'bad' : e < 80 ? 'warn' : 'good' }, { label: 'Heart rate after', value: f0(r), unit: '/min' }, { label: 'Approximate blood loss class, by volume only', value: cls }], v: { e, r } }
  },
  steps: [{ title: 'The reflex holds', text: 'Stretch sensors in the carotid sinus and aortic arch feel the fall and speed up the heart within seconds.', task: 'Set reflex strength to 100% and beta blocker to No. Lose 25% and check the pressure.', done: (_, p) => p.l === 25 && p.g === 100 && !p.b }, { title: 'Without it', text: 'Switch the reflex off to see how much work it was doing.', task: 'Keep blood loss above 5% and set reflex strength to zero.', done: (_, p) => p.g === 0 && p.l! > 5 }, { title: 'Find the limit', text: 'Rate and resistance can only rise so far.', task: 'Set reflex strength to 100% and beta blocker to No. Increase blood loss until the pressure at 120 seconds is below 65 mmHg.', done: (o, p) => p.g === 100 && !p.b && o.v.e! < 65 }],
}

/* 10. Poiseuille */
const flow: Model = {
  basis: 'Flow = π ΔP r⁴ / (8 η L) for steady, fully developed laminar flow of a Newtonian fluid in a straight, rigid circular tube.', drag: 'r',
  params: [{ id: 'r', label: 'Radius', min: 0.5, max: 4, step: 0.05, unit: 'mm', v: 2 }, { id: 'p', label: 'Pressure drop', min: 1, max: 40, step: 1, unit: 'mmHg', v: 5 }, { id: 'l', label: 'Length', min: 2, max: 40, step: 1, unit: 'cm', v: 20 }, { id: 'n', label: 'Viscosity', min: 1.5, max: 9, step: 0.1, unit: 'mPa·s', v: 3.5 }],
  presets: [{ label: 'Half the radius', set: { r: 1 }, say: 'Flow falls to one sixteenth.' }, { label: 'Thick blood', set: { r: 2, n: 7 }, say: 'Twice as thick, half the flow.' }, { label: 'Anaemia', set: { r: 2, n: 2 }, say: 'Lower viscosity and higher cardiac output can both contribute to a flow murmur in anaemia.' }],
  run(p) {
    const Q = (r: number) => ((Math.PI * p.p! * 133.322 * (r / 1000) ** 4) / (8 * p.n! * 1e-3 * (p.l! / 100))) * 6e7, x = seq(80, 0.5, 4), q = Q(p.r!), re = (2 * 1060 * (q / 6e7)) / (Math.PI * (p.r! / 1000) * p.n! * 1e-3), top = Math.max(200, Q(4) * 1.05)
    return { plots: [{ title: 'Flow against radius', x: 'Radius (mm)', y: 'Flow (mL/min)', xd: [0.5, 4], yd: [0, top], series: [{ label: 'Flow', x, y: x.map(Q), c: 2 }], marks: [{ x: p.r!, y: q, dot: true, label: `${fmtQ(q)} mL/min` }] }], reads: [{ label: 'Flow', value: fmtQ(q), unit: 'mL/min' }, { label: 'Compared with 2 mm', value: `${f0((100 * q) / Q(2))}`, unit: '%' }, { label: 'Reynolds number', value: f0(re), unit: re > 2000 ? 'transition possible' : 'laminar estimate', tone: re > 2000 ? 'warn' : undefined }], v: { q, k: q / Q(2), re } }
  },
  steps: [{ title: 'Fourth power', text: 'Flow rises with pressure drop and the fourth power of radius. Doubling length or viscosity halves flow.', task: 'Shrink the radius until flow is under a tenth of the 2 mm value.', done: (o) => o.v.k! < 0.1 }, { title: 'When the formula breaks', text: 'As Reynolds number rises, flow may become disturbed and produce a bruit. The laminar estimate then becomes unreliable.', task: 'Push the Reynolds number above 2000.', done: (o) => o.v.re! > 2000 }],
}
const fmtQ = (q: number) => (q >= 100 ? Math.round(q).toLocaleString('en-GB') : f1(q))

/* 11. Forced expiration */
/** Volume out by time t, as a share of what the compartment holds; r is the short time the flow needs to build up. */
const out = (t: number, tau: number, r = 0.045) => { const a = (tau * r) / (tau + r); return ((tau + r) / tau ** 2) * (tau * (1 - Math.exp(-t / tau)) - a * (1 - Math.exp(-t / a))) }
const spiro: Model = {
  seconds: 6, basis: 'Historical ECSC 1993 adult reference values, for illustration only. Ages 18 to 25 use the value for 25. Each lower limit is the predicted value minus 1.64 residual standard deviations. Pattern and low-FVC checks compare unrounded values, so a result just below its limit can look equal to it. Clinical reading needs current reference equations that suit the person.',
  params: [{ id: 'o', label: 'Airway narrowing', min: 0, max: 100, step: 1, unit: '%', v: 0 }, { id: 'r', label: 'Lung stiffness', min: 0, max: 70, step: 1, unit: '%', v: 0 }, { id: 'h', label: 'Height', min: 145, max: 205, step: 1, unit: 'cm', v: 172 }, { id: 'a', label: 'Age', min: 18, max: 70, step: 1, unit: 'years', v: 40 }, { id: 's', label: 'Sex', min: 0, max: 1, v: 0, opts: ['Female', 'Male'] }],
  presets: [{ label: 'COPD', set: { o: 70, r: 0 }, say: 'The curve is scooped and air is still leaving after six seconds.' }, { label: 'Fibrosis', set: { o: 0, r: 45 }, say: 'Small but quick: the ratio stays normal or high.' }, { label: 'Healthy', set: { o: 0, r: 0 }, say: 'With the starting settings, about 87 % comes out in one second.' }],
  run(p) {
    const H = p.h! / 100, A = Math.max(25, p.a!), m = !!p.s, fvcP = m ? 5.76 * H - 0.026 * A - 4.34 : 4.43 * H - 0.026 * A - 2.89, fevP = m ? 4.3 * H - 0.029 * A - 2.49 : 3.95 * H - 0.025 * A - 2.6
    const lowF = fvcP - 1.64 * (m ? 0.61 : 0.43), lowR = ((m ? 87.21 - 0.18 * A : 89.1 - 0.19 * A) - 1.64 * (m ? 7.17 : 6.51)) / 100, far = m ? p.h! < 155 || p.h! > 195 : p.h! < 145 || p.h! > 180
    let lo = 0.05, hi = 5; for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (out(1, k) > fevP / fvcP) lo = k; else hi = k } // healthy lungs empty just fast enough to match the predicted FEV1
    const tau = lo, x = seq(601, 0, 12)
    const blow = (o: number, r: number) => { const F = fvcP * (1 - r) * (1 - 0.12 * o), t1 = tau * (1 - 0.45 * r), t2 = t1 * (1 + 4.5 * o), k = 0.78 * o, vol = (t: number) => F * ((1 - k) * out(t, t1) + k * out(t, t2)), V = x.map(vol); return { F, vol, V, Q: V.map((v, i) => (i ? (v - V[i - 1]!) / 0.02 : 0)) } }
    const n = blow(0, 0), c = blow(p.o! / 100, p.r! / 100), fvc = c.F, fev = c.vol(1), ratio = fev / fvc, slow = ratio < lowR, small = fvc < lowF, yv = Math.ceil(fvcP + 0.6)
    const pat = slow ? (small ? 'Obstructive, with a low FVC' : 'Obstructive') : small ? 'Restrictive pattern' : 'Within reference limits'
    return { plots: [{ title: 'Volume breathed out', x: 'Time (s)', y: 'Litres', xd: [0, 12], yd: [0, yv], series: [{ label: 'Predicted', x, y: n.V, ghost: true }, { label: 'This breath', x, y: c.V, c: 1 }], marks: [{ x: 1, label: `FEV1 ${f2(fev)} L` }] }, { title: 'Flow against volume', x: 'Volume breathed out (L)', y: 'Flow (L/s)', xd: [0, yv], yd: [0, 14], series: [{ label: 'Predicted', x: n.V, y: n.Q, ghost: true }, { label: 'This breath', x: c.V, y: c.Q, c: 2 }] }], reads: [{ label: 'FEV1', value: f2(fev), unit: `L, ${f0((100 * fev) / fevP)} %` }, { label: 'FEV6', value: f2(c.vol(6)), unit: 'L' }, { label: 'FVC', value: f2(fvc), unit: `L, lower limit ${f2(lowF)}` }, { label: 'FEV1/FVC', value: f2(ratio), unit: `lower limit ${f2(lowR)}` }, { label: 'Pattern', value: pat }, ...(far ? [{ label: 'Height', value: 'Outside the reference group', tone: 'warn' as const }] : [])], v: { ratio, fev, fvc, slow: +slow, small: +small } }
  },
  steps: [{ title: 'The first second', text: 'FEV1 is volume exhaled in the first second. FVC is the full forced expiration. Here 0.70 is an exercise target only.', task: 'Narrow the airways until the ratio is under 0.70.', done: (o) => +f2(o.v.ratio!) < 0.7 }, { title: 'Small lungs', text: 'Stiff lungs hold less but empty quickly.', task: 'Remove airway narrowing and increase stiffness. Find a small FVC with a preserved ratio.', done: (o, p) => p.o === 0 && !!o.v.small && !o.v.slow }, { title: 'Confirm it', text: 'Confirm restriction with total lung capacity below its lower limit of normal.' }],
}

/* 12. Single-compartment ventilation */
const mech: Model = {
  seconds: 6, basis: 'Passive single compartment with zero external PEEP. Pressure above baseline equals resistance × flow plus volume above rest ÷ compliance. These are illustrative settings.',
  params: [{ id: 'c', label: 'Compliance', min: 10, max: 110, step: 1, unit: 'mL/cmH₂O', v: 55 }, { id: 'r', label: 'Airway resistance', min: 4, max: 60, step: 1, unit: 'cmH₂O·s/L', v: 10 }, { id: 'p', label: 'Inspiratory pressure', min: 5, max: 35, step: 1, unit: 'cmH₂O', v: 10 }, { id: 'f', label: 'Breaths a minute', min: 8, max: 40, step: 1, unit: '/min', v: 14 }],
  presets: [{ label: 'ARDS', set: { c: 22, r: 12, p: 15, f: 26 }, say: 'Stiff lungs fill fast but hold little. Small, frequent breaths.' }, { label: 'Severe asthma', set: { c: 60, r: 45, p: 20, f: 24 }, say: 'There is no time to breathe out, so air stacks up.' }, { label: 'Asthma, slower rate', set: { c: 60, r: 45, p: 20, f: 10 }, say: 'A slower rate gives the trapped air time to leave.' }],
  run(p) {
    const T = 60 / p.f!, ti = T / 3, R = p.r! / 1000, dt = 0.005; let V = 0; const x: number[] = [], v: number[] = [], q: number[] = []; let trap = 0, top = 0
    const total = Math.ceil(30 / T) * T
    for (let t = 0, i = 0; t < total + 12; t += dt, i++) { const ph = t % T, P = ph < ti ? p.p! : 0, F = (P - V / p.c!) / R; V += F * dt; if (t >= total) { if (i % 4 === 0) { x.push(t - total); v.push(V); q.push((F * 60) / 1000) } top = Math.max(top, V) } if (ph + dt >= T) trap = V }
    const vt = top - trap, auto = trap / p.c!, qm = Math.max(90, Math.ceil(Math.max(...q.map(Math.abs)) / 30) * 30)
    return { plots: [{ title: 'Volume in the lungs above rest', x: 'Time (s)', y: 'mL', xd: [0, 12], yd: [0, Math.max(700, Math.ceil(top / 100) * 100 + 100)], series: [{ label: 'Volume', x, y: v, c: 1 }], marks: trap > 40 ? [{ y: trap, label: 'Trapped air' }] : [] }, { title: 'Flow', x: 'Time (s)', y: 'L/min. Above zero is breathing in.', xd: [0, 12], yd: [-qm, qm], series: [{ label: 'Flow', x, y: q, c: 2 }] }], reads: [{ label: 'Tidal volume', value: f0(vt), unit: 'mL' }, { label: 'Minute volume', value: f1((vt * p.f!) / 1000), unit: 'L/min' }, { label: 'Trapped pressure', value: f1(auto), unit: 'cmH₂O', tone: auto > 4 ? 'bad' : undefined }, { label: 'Time constant', value: f2(p.r! * p.c! / 1000), unit: 's' }], fig: { kind: 'lungs', at: (f) => ({ v: pick(v, x, f), q: pick(q, x, f), c: p.c! }) }, v: { vt, auto, mv: (vt * p.f!) / 1000 } }
  },
  steps: [{ title: 'Time constant', text: 'Resistance times compliance gives the time constant. After three, about 95% of the starting volume above rest has left.', task: 'Raise airway resistance to at least 45 cmH₂O·s/L and look at the flow curve.', done: (_, p) => p.r! >= 45 }, { title: 'Trapped air', text: 'If the next breath starts before flow returns to zero, air stacks up and pressure builds.', task: 'Create more than 4 cmH₂O of trapped pressure.', done: (o) => +f1(o.v.auto!) > 4 }, { title: 'Fix it', text: 'More expiratory time can reduce trapping. Check minute ventilation and gas exchange as well.', task: 'Start with severe asthma and keep compliance, resistance and pressure fixed. Reduce the rate until trapped pressure falls below 3 cmH₂O.', done: (o, p) => p.c === 60 && p.r === 45 && p.p === 20 && +f1(o.v.auto!) < 3 }],
}

/* 13. Oxygen dissociation, Severinghaus 1979 */
const sat = (po: number, shift = 0) => { const p = po * 10 ** shift; return p <= 0 ? 0 : 1 / (23400 / (p ** 3 + 150 * p) + 1) }
const shift = (p: P) => 0.48 * (p.ph! - 7.4) - 0.024 * (p.t! - 37) - 0.025 * (p.d! - 5)
const odc: Model = {
  basis: 'Severinghaus standard curve with approximate shifts for pH, temperature and red cell 2,3-DPG. The same conditions apply at both ends of the model.', drag: 'po',
  params: [{ id: 'ph', label: 'pH', min: 6.9, max: 7.7, step: 0.01, v: 7.4 }, { id: 't', label: 'Temperature', min: 30, max: 42, step: 0.1, unit: '°C', v: 37 }, { id: 'd', label: '2,3-DPG', min: 1, max: 10, step: 0.1, unit: 'mmol/L of red cells', v: 5 }, { id: 'hb', label: 'Haemoglobin', min: 5, max: 20, step: 0.5, unit: 'g/dL', v: 14 }, { id: 'po', label: 'Oxygen pressure to read', min: 5, max: 130, step: 1, unit: 'mmHg', v: 40 }],
  presets: [{ label: 'Working muscle', set: { ph: 7.15, t: 40, d: 5, po: 25 }, say: 'Heat and acid push the curve right, so blood gives up more.' }, { label: 'Stored blood', set: { ph: 7.4, t: 37, d: 1.2, po: 40 }, say: 'Low 2,3-DPG shifts the curve left and increases oxygen affinity.' }, { label: 'Anaemia', set: { hb: 7, ph: 7.4, t: 37, d: 6.5, po: 40 }, say: 'At 100 mmHg saturation stays high but oxygen content is roughly halved. Extra 2,3-DPG favours unloading.' }],
  run(p) {
    const s = shift(p), x = seq(140, 0, 130), at = (po: number) => 1.34 * p.hb! * sat(po, s) + 0.003 * po, p50 = 26.856800143073965 / 10 ** s, S = sat(p.po!, s)
    return { plots: [{ title: 'Saturation', x: 'Oxygen pressure (mmHg)', y: 'Haemoglobin carrying oxygen (%)', xd: [0, 130], yd: [0, 100], series: [{ label: 'Normal', x, y: x.map((o) => 100 * sat(o)), ghost: true }, { label: 'Now', x, y: x.map((o) => 100 * sat(o, s)), c: 2 }], marks: [{ x: p.po!, y: 100 * S, dot: true, label: `${f0(100 * S)} %` }, { x: 100, label: 'Lungs' }] }], reads: [{ label: 'P50', value: f1(p50), unit: 'mmHg', tone: Math.abs(p50 - 26.86) < 1.5 ? 'good' : undefined }, { label: `Saturation at ${f0(p.po!)}`, value: f0(100 * S), unit: '%' }, { label: 'Oxygen carried from the lungs', value: f1(at(100)), unit: 'mL/dL' }, { label: 'Released, compared with 100 mmHg', value: f1(at(100) - at(p.po!)), unit: 'mL/dL' }], v: { p50, S, give: at(100) - at(p.po!) } }
  },
  steps: [{ title: 'Why it is S-shaped', text: 'Binding one oxygen molecule makes the next bind more easily. At normal pH and temperature the lung point usually lies on the plateau. A large right shift can impair lung loading.', task: 'Read the saturation at 60 mmHg.', done: (_, p) => p.po === 60 }, { title: 'Shift right', text: 'A right shift lowers affinity. At a given tissue oxygen pressure more oxygen can unload if lung loading is maintained.', task: 'Move P50 above 32 mmHg.', done: (o) => +f1(o.v.p50!) > 32 }, { title: 'Saturation is not content', text: 'A pulse oximeter cannot see anaemia.', task: 'Halve the haemoglobin and compare saturation with oxygen carried.', done: (_, p) => p.hb === 7 }],
}

/* 14. Shunt equation and alveolar gas equation */
const content = (po: number, hb = 14) => 1.34 * hb * sat(po) + 0.003 * po
const invert = (c: number) => { let a = 0, b = 700; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (content(m) < c) a = m; else b = m } return (a + b) / 2 }
const shunt: Model = {
  basis: 'Alveolar gas equation (R = 0.8) with the shunt equation, a haemoglobin of 14 g/dL and an arteriovenous difference of 5 mL/dL.', drag: 'fi',
  params: [{ id: 's', label: 'Blood bypassing ventilated alveoli', min: 0, max: 55, step: 1, unit: '%', v: 5 }, { id: 'fi', label: 'Inspired oxygen', min: 21, max: 100, step: 1, unit: '%', v: 21 }, { id: 'co', label: 'Arterial carbon dioxide', min: 20, max: 90, step: 1, unit: 'mmHg', v: 40 }, { id: 'alt', label: 'Altitude', min: 0, max: 5500, step: 50, unit: 'm', v: 0 }],
  presets: [{ label: 'Pneumonia', set: { s: 25, fi: 40, co: 36, alt: 0 }, say: 'Extra oxygen helps a little.' }, { label: 'ARDS', set: { s: 45, fi: 90, co: 45, alt: 0 }, say: 'A large shunt limits the oxygen response. ARDS needs urgent assessment and lung-protective support. Avoid routine prolonged recruitment manoeuvres.' }, { label: 'Opioid overdose', set: { s: 5, fi: 21, co: 80, alt: 0 }, say: 'Oxygen can improve saturation while ventilation remains dangerously low. Call for emergency help, support breathing and give naloxone for suspected opioid overdose.' }, { label: 'High mountain', set: { s: 4, fi: 21, co: 28, alt: 4800 }, say: 'Same share of oxygen, less of it.' }],
  run(p) {
    const pb = 760 * Math.exp(-p.alt! / 7990), pao = (f: number, s: number) => { const A = (f / 100) * (pb - 47) - p.co! / 0.8 + (f / 100) * p.co! * 0.25, c = A > 0 ? content(A) - (s / (100 - s)) * 5 : 0; return { A, a: c >= 5 ? invert(c) : NaN } } // tissues take 5 mL/dL; blood that carries less cannot supply them, so there is no steady state to show
    const x = seq(60, 21, 100), z = pao(p.fi!, p.s!), pf = z.a / (p.fi! / 100), ok = Number.isFinite(z.a)
    return { plots: [{ title: 'Arterial oxygen against inspired oxygen', x: 'Inspired oxygen (%)', y: 'Arterial oxygen pressure (mmHg)', xd: [21, 100], yd: [0, 700], series: [...[0, 10, 20, 30, 50].map((s) => ({ label: `${s} %`, x, y: x.map((f) => pao(f, s).a), ghost: true })), { label: 'This lung', x, y: x.map((f) => pao(f, p.s!).a), c: 1 }], zones: [{ y: [0, 60], label: 'Too low' }], marks: ok ? [{ x: p.fi!, y: z.a, dot: true, label: `${f0(z.a)} mmHg` }] : [] }], reads: !ok ? [{ label: 'This combination', value: 'Not possible', unit: 'the blood cannot carry the oxygen the tissues take', tone: 'bad' }] : [{ label: 'Arterial oxygen', value: f0(z.a), unit: 'mmHg', tone: z.a < 60 ? 'bad' : z.a < 80 ? 'warn' : 'good' }, { label: 'Saturation', value: f0(100 * sat(z.a)), unit: '%' }, { label: 'Lung to artery gap', value: f0(z.A - z.a), unit: 'mmHg' }, { label: 'P/F ratio', value: f0(pf), unit: 'mmHg', tone: pf < 200 ? 'bad' : pf < 300 ? 'warn' : undefined }], v: { a: z.a, gap: z.A - z.a } }
  },
  steps: [{ title: 'A healthy lung answers', text: 'With almost no shunt, arterial oxygen climbs steeply as you add oxygen.', task: 'Set shunt to 5% or less and raise inspired oxygen to at least 60%.', done: (_, p) => p.s! <= 5 && p.fi! >= 60 }, { title: 'Shunt does not', text: 'Blood that never meets air cannot be helped by richer air. The grey lines show 0, 10, 20, 30 and 50 %.', task: 'Set the shunt so that pure oxygen gives less than 100 mmHg.', done: (o, p) => p.fi === 100 && +f0(o.v.a!) < 100 }, { title: 'Look at the gap', text: 'Isolated hypoventilation lowers alveolar and arterial oxygen while the alveolar–arterial difference remains near normal.', task: 'At sea level on room air with shunt at 5% or less, raise PaCO₂ above 45 mmHg until displayed arterial oxygen pressure is below 60 mmHg and the displayed gap is below 25 mmHg.', done: (o, p) => p.alt === 0 && p.fi === 21 && p.s! <= 5 && p.co! > 45 && +f0(o.v.a!) < 60 && +f0(o.v.gap!) < 25 }],
}

/* 15. Glomerular filtration */
/** Pull of plasma protein in mmHg at c g/dL (Landis and Pappenheimer), and the way back. */
const pull = (c: number) => 2.1 * c + 0.16 * c ** 2 + 0.009 * c ** 3
const protein = (mmHg: number) => { let a = 0, b = 40; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (pull(m) < mmHg) a = m; else b = m } return (a + b) / 2 }
/** Two resistors in series between the artery and a 15 mmHg outlet. Filtration is added up along the capillary: water leaves, protein stays, and its pull rises until it stops the flow, so filtration can never reach plasma flow. */
export function glom(p: { m: number; a: number; e: number; o: number; b: number }) {
  const Ra = 0.0409 * p.a, Re = 0.03636 * p.e, Q = Math.max(0, p.m - 15) / (Ra + Re), Pg = 15 + Q * Re, rpf = Q * 0.55, c0 = protein(p.o), push = Pg - p.b, N = 200
  const least = push > p.o ? (rpf * c0) / protein(push) : rpf; let q = rpf // plasma flow left when the pull has caught up with the push
  if (push > p.o) for (let i = 0; i < N; i++) q = Math.max(least, q - (KF / N) * (push - pull((c0 * rpf) / q)))
  const g = rpf - q; return { Q, Pg, rpf, g, ff: g / Math.max(1, rpf) }
}
const KF = 13
const gfr: Model = {
  basis: 'Starling forces along the glomerular capillary, with two resistors in series and both kidneys together. The pull of plasma protein rises as water is filtered. Autoregulation is switched off so each change is visible.', drag: 'e',
  params: [{ id: 'a', label: 'Afferent tone, vessel in', min: 0.4, max: 4, step: 0.05, unit: '×', v: 1 }, { id: 'e', label: 'Efferent tone, vessel out', min: 0.3, max: 5, step: 0.05, unit: '×', v: 1 }, { id: 'm', label: 'Arterial pressure', min: 50, max: 160, step: 1, unit: 'mmHg', v: 100 }, { id: 'o', label: 'Protein pull in plasma', min: 12, max: 38, step: 1, unit: 'mmHg', v: 25 }, { id: 'b', label: 'Pressure in Bowman space', min: 8, max: 40, step: 1, unit: 'mmHg', v: 15 }],
  presets: [{ label: 'ACE inhibitor', set: { a: 1, e: 0.85, m: 97 }, say: 'ACE inhibition often relaxes the efferent arteriole. It can protect proteinuric kidneys over time but may sharply reduce filtration when renal perfusion is low.' }, { label: 'NSAID', set: { a: 1.3, e: 1, m: 100 }, say: 'The way in tightens: less flow and less filtration.' }, { label: 'Blocked ureter', set: { b: 32, a: 1, e: 1, m: 100 }, say: 'High back pressure can stop filtration in the affected kidney. The other kidney may still filter.' }, { label: 'Dehydration', set: { m: 80, a: 1.15, e: 2, o: 29 }, say: 'Angiotensin tightens the way out to defend filtration.' }],
  run(p) {
    const z = glom({ m: p.m!, a: p.a!, e: p.e!, o: p.o!, b: p.b! }), x = seq(70, 0.3, 5), all = x.map((e) => glom({ m: p.m!, a: p.a!, e, o: p.o!, b: p.b! }))
    return { plots: [{ title: 'Filtration', x: 'Efferent tone (× normal)', y: 'GFR (mL/min)', xd: [0.3, 5], yd: [0, Math.max(200, Math.ceil(Math.max(...all.map((r) => r.g)) / 50) * 50)], series: [{ label: 'GFR', x, y: all.map((r) => r.g), c: 1 }], marks: [{ x: p.e!, y: z.g, dot: true, label: `${f0(z.g)}` }] }, { title: 'Plasma flow', x: 'Efferent tone (× normal)', y: 'mL/min', xd: [0.3, 5], yd: [0, Math.max(900, Math.ceil(all[0]!.rpf / 200) * 200)], series: [{ label: 'Plasma flow', x, y: all.map((r) => r.rpf), c: 2 }], marks: [{ x: p.e!, y: z.rpf, dot: true }] }], reads: [{ label: 'GFR', value: f0(z.g), unit: 'mL/min' }, { label: 'Plasma flow', value: f0(z.rpf), unit: 'mL/min' }, { label: 'Filtration fraction', value: f0(100 * z.ff), unit: '%' }, { label: 'Glomerular capillary hydrostatic pressure', value: f0(z.Pg), unit: 'mmHg' }], fig: { kind: 'nephron', at: () => ({ a: p.a!, e: p.e!, g: z.g, q: z.rpf, pg: z.Pg }) }, v: { g: z.g, ff: z.ff, rpf: z.rpf } }
  },
  steps: [{ title: 'Squeeze the way in', text: 'Afferent constriction lowers both flow and filtration.', task: 'Start at ×1 afferent tone with GFR at least 60 mL/min. Increase afferent tone alone until GFR displays below 60 mL/min.', done: (o, p) => p.a! > 1 && +f0(o.v.g!) < 60 && +f0(gfr.run({ ...p, a: 1 }).v.g!) >= 60 }, { title: 'Squeeze the way out', text: 'A little efferent tone raises filter pressure while flow falls, so a larger share is filtered.', task: 'Increase efferent tone above ×1 until filtration fraction exceeds 25%.', done: (o, p) => p.e! > 1 && +f0(100 * o.v.ff!) > 25 }, { title: 'Two drugs, one kidney', text: 'NSAIDs can reduce afferent dilatation and ACE inhibitors can reduce efferent tone. Together they can sharply lower filtration, especially during dehydration.', task: 'Set afferent tone to at least ×1.2 and efferent tone to ×0.85 or less. Bring GFR below 40 mL/min.', done: (o, p) => p.a! >= 1.2 && p.e! <= 0.85 && +f0(o.v.g!) < 40 }],
}

/* 16. Countercurrent multiplier */
export function loop(steps: number, grad: number, n: number) {
  const d = new Array<number>(n).fill(300), a = new Array<number>(n).fill(300)
  for (let k = 0; k < steps; k++) {
    if (k) { const tip = d[n - 1]!; for (let i = n - 1; i > 0; i--) d[i] = d[i - 1]!; d[0] = 300; for (let i = 0; i < n - 1; i++) a[i] = a[i + 1]!; a[n - 1] = tip; for (let i = 0; i < n; i++) d[i]! += (300 - d[i]!) * 0.25 * Math.exp(-i / 8) } // the fluid moves on by one place, and blood washes some salt away, less and less towards the tip where flow is slow
    for (let i = 0; i < n; i++) { const gap = d[i]! - a[i]!; if (gap < grad) { const m = Math.max(0, Math.min((grad - gap) / 2, a[i]! - 60)); d[i]! += m; a[i]! -= m } } // the limb pumps salt out until the step is built; what one side gains the other has lost
  }
  return { d, a }
}
const cc: Model = {
  basis: 'Illustrative salt and water model. Blood washes some salt away, less of it with depth. It omits urea recycling and collecting ducts. Human urine can reach about 1,200 mOsm/kg with sufficient ADH.',
  params: [{ id: 'k', label: 'Steps', min: 0, max: 80, step: 1, v: 3 }, { id: 'g', label: 'Pump gradient', min: 0, max: 250, step: 5, unit: 'mOsm/kg', v: 200 }, { id: 'n', label: 'Loop length', min: 4, max: 20, step: 1, unit: 'places', v: 10 }],
  presets: [{ label: 'Loop diuretic', set: { g: 0, k: 40 }, say: 'With pumping switched off this model loses its gradient. Loop diuretics reduce the kidney’s ability to concentrate urine.' }, { label: 'Long loop', set: { n: 18, k: 80, g: 200 }, say: 'A desert rodent has loops like this.' }, { label: 'Approaching steady state', set: { k: 60, g: 200, n: 10 }, say: 'A small sideways step has become a large difference from top to bottom.' }],
  run(p) {
    const n = Math.round(p.n!), z = loop(Math.round(p.k!), p.g!, n), x = seq(n, 0, 100), tip = Math.max(...z.d)
    return { plots: [{ title: 'Concentration along the loop', x: 'Depth, from cortex to tip (%)', y: 'mOsm/kg', xd: [0, 100], yd: [0, Math.max(1000, Math.ceil((tip * 1.1) / 200) * 200)], series: [{ label: 'Going down, and the tissue', x, y: z.d, c: 2 }, { label: 'Coming up', x, y: z.a, c: 1 }], marks: [{ y: 300, label: 'Plasma' }] }], reads: [{ label: 'At the tip', value: f0(tip), unit: 'mOsm/kg', tone: tip > 700 ? 'good' : undefined }, { label: 'Leaving the loop', value: f0(z.a[0]!), unit: 'mOsm/kg' }, { label: 'Target sideways step', value: f0(p.g!), unit: 'mOsm/kg' }], v: { tip } }
  },
  steps: [{ title: 'One small step', text: 'The thick ascending limb transports salt out but lets little water through. Here we apply a target difference of 200 mOsm/kg throughout the model loop.', task: 'Set the pump gradient to 200 mOsm/kg and run at least 40 steps. Watch the gradient grow downwards.', done: (_, p) => p.k! >= 40 && p.g === 200 }, { title: 'Longer loop, stronger urine', text: 'Longer loops can build a deeper gradient. ADH lets collecting ducts use it to conserve water.', task: 'Make the loop longer and pass 1,000 at the tip.', done: (o, p) => p.n! > 10 && +f0(o.v.tip!) > 1000 }, { title: 'Take away the pump', text: 'Furosemide blocks the transporter.', task: 'Set the pump gradient to zero.', done: (_, p) => p.g === 0 }],
}

/* 17. Acid-base */
/** Reads a gas the bedside way: name the disorder that explains the pH, then test the other value against what compensation should give. */
export function readGas(co: number, hc: number) {
  const ph = 6.1 + Math.log10(hc / (0.0307 * co)), n = (co - 40) / 10; let t = 'Within reference limits', exp = ''
  const gap = (lo: number, hi: number, x: number) => (x < lo ? -1 : x > hi ? 1 : 0), range = (a: number, b: number) => `${+Math.min(a, b).toFixed(2)} to ${+Math.max(a, b).toFixed(2)}`
  const slow = (acute: number, c1: number, c2: number) => { // a breathing problem: is the bicarbonate that of minutes or of days?
    const A = 24 + acute * n, lo = 24 + Math.min(c1 * n, c2 * n), hi = 24 + Math.max(c1 * n, c2 * n), up = n > 0, near = Math.abs(hc - A) <= 2, long = hc >= lo - 2 && hc <= hi + 2
    exp = `Expected bicarbonate (mmol/L) about ${+A.toFixed(2)} if acute, ${range(lo, hi)} if chronic. This model allows 2 mmol/L either side of each estimate when matching patterns. Compare with the history.`
    return near && long ? 'acute or chronic' : near ? 'acute pattern' : long ? 'chronic pattern' : up ? (hc < A ? 'less' : hc > hi ? 'more' : 'partly compensated') : hc > A ? 'more' : hc < lo ? 'less' : 'partly compensated'
  }
  if (ph < 7.35) {
    if (hc < 22) { const w = 1.5 * hc + 8, g = gap(w - 2, w + 2, co); exp = `Expected carbon dioxide ${range(w - 2, w + 2)}`; t = g > 0 ? 'Metabolic and respiratory acidosis' : g < 0 ? 'Metabolic acidosis with respiratory alkalosis' : 'Metabolic acidosis, expected compensation' }
    else if (co > 45) { const s = slow(1, 3.5, 4); t = s === 'less' ? 'Respiratory and metabolic acidosis' : s === 'more' ? 'Respiratory acidosis with metabolic alkalosis' : `Respiratory acidosis, ${s}` }
    else t = 'Low pH with borderline values: review'
  } else if (ph > 7.45) {
    if (hc > 26) { const w = 40 + 0.7 * (hc - 24), top = Math.min(55, w + 5), g = gap(w - 5, top, co); exp = `Expected carbon dioxide ${range(w - 5, top)}`; t = co > 55 ? 'Metabolic alkalosis. Check for additional respiratory acidosis.' : g > 0 ? 'Metabolic alkalosis with respiratory acidosis' : g < 0 ? 'Metabolic and respiratory alkalosis' : 'Metabolic alkalosis, expected compensation' }
    else if (co < 35) { const s = slow(2, 4, 5); t = s === 'more' ? 'Respiratory and metabolic alkalosis' : s === 'less' ? 'Respiratory alkalosis with metabolic acidosis' : `Respiratory alkalosis, ${s}` }
    else t = 'High pH with borderline values: review'
  } else if (co < 35 || co > 45 || hc < 22 || hc > 26) { t = 'Normal pH, abnormal values: review'; exp = co > 45 && hc > 26 ? 'Respiratory acidosis and metabolic alkalosis may be hiding each other, or one is fully compensated.' : co < 35 && hc < 22 ? 'Metabolic acidosis and respiratory alkalosis may be hiding each other, or one is fully compensated.' : 'A normal pH does not rule out a mixed disorder.' }
  const tone: Read['tone'] = t === 'Within reference limits' ? 'good' : ph < 7.2 || ph > 7.6 ? 'bad' : 'warn'
  return { ph, t, tone, exp }
}
/** Two acidoses, whichever is named first. */
const both = (t: string) => t === 'Metabolic and respiratory acidosis' || t === 'Respiratory and metabolic acidosis'
const ab: Model = {
  basis: 'Henderson–Hasselbalch with a pK of 6.1. Interpretation uses unrounded pH, so a value displayed as 7.35 or 7.45 can fall just outside the normal range. Compensation uses Winter’s formula and the usual bedside rules.',
  params: [{ id: 'co', label: 'Carbon dioxide', min: 12, max: 100, step: 1, unit: 'mmHg', v: 40 }, { id: 'hc', label: 'Bicarbonate', min: 4, max: 48, step: 0.5, unit: 'mmol/L', v: 24 }],
  presets: [{ label: 'Diabetic ketoacidosis', set: { co: 21, hc: 9 }, say: 'Deep breathing lowers carbon dioxide to offset some of the fall in pH. Ketoacidosis needs urgent treatment.' }, { label: 'Vomiting', set: { co: 47, hc: 37 }, say: 'Lost stomach acid leaves bicarbonate behind.' }, { label: 'Panic attack', set: { co: 24, hc: 22 }, say: 'Carbon dioxide falls in minutes. The kidney has not answered yet.' }, { label: 'Long-standing COPD', set: { co: 62, hc: 32.5 }, say: 'The kidney has had days to hold on to bicarbonate.' }],
  run(p) {
    const r = readGas(p.co!, p.hc!), xd: [number, number] = [Math.min(6.9, Math.floor(r.ph * 10 - 0.5) / 10), Math.max(7.8, Math.ceil(r.ph * 10 + 0.5) / 10)], x = seq(80, ...xd), iso = (c: number) => x.map((h) => 0.0307 * c * 10 ** (h - 6.1))
    return { plots: [{ title: 'Bicarbonate against pH', x: 'pH', y: 'Bicarbonate (mmol/L). Each line is one level of carbon dioxide.', xd, yd: [0, 50], fx: (v) => v.toFixed(1), series: [...[20, 40, 80].map((c) => ({ label: `${c} mmHg`, x, y: iso(c), ghost: true })), { label: `Carbon dioxide ${f0(p.co!)} mmHg`, x, y: iso(p.co!), c: 1 }], zones: [{ x: [7.35, 7.45], label: 'Normal pH' }], marks: [{ x: r.ph, y: p.hc!, dot: true, c: 2, label: `pH ${f2(r.ph)}` }] }], reads: [{ label: 'pH', value: f2(r.ph), tone: r.tone }, { label: 'Reading', value: r.t }, ...(r.exp ? [{ label: 'Check', value: r.exp }] : [])], v: { ph: r.ph } }
  },
  steps: [{ title: 'Two controls', text: 'Lungs set carbon dioxide within minutes. Kidneys set bicarbonate over days. pH depends on their ratio.', task: 'Bring the pH under 7.30 using carbon dioxide alone.', done: (o, p) => p.hc === 24 && +f2(o.v.ph!) < 7.3 }, { title: 'Compensate', text: 'The other organ moves in the same direction to restore the ratio. It never overshoots.', task: 'Keep PaCO₂ at 60 mmHg or more. Raise bicarbonate by 3.5–4 mmol/L per 10 mmHg above 40, aiming for a displayed pH of at least 7.33.', done: (o, p) => p.co! >= 60 && +f2(o.v.ph!) >= 7.33 && p.hc! >= 24 + (3.5 * (p.co! - 40)) / 10 && p.hc! <= 24 + (4 * (p.co! - 40)) / 10 }, { title: 'Two problems at once', text: 'A response outside the expected range suggests a mixed disorder. Check timing, electrolytes and the anion gap.', task: 'Create a mixed metabolic and respiratory acidosis.', done: (_, p) => both(readGas(p.co!, p.hc!).t) }],
}

/* 18. Cochlea: Greenwood map */
export const place = (f: number) => 35 * (1 - clamp(Math.log10(f / 165.4 + 0.88) / 2.1))
const coch: Model = {
  seconds: 2.4, basis: 'Greenwood 1990 frequency map for a 35 mm human cochlea. The wave shape is schematic.',
  params: [{ id: 'f', label: 'Pitch', min: 20, max: 20000, unit: 'Hz', v: 1000, log: true }, { id: 'l', label: 'Sound pressure level', min: 20, max: 100, step: 1, unit: 'dB SPL', v: 60 }, { id: 'h', label: 'Outer hair cells working', min: 0, max: 100, step: 1, unit: '%', v: 100 }],
  presets: [{ label: 'Lowest piano note', set: { f: 27.5 }, say: 'Deep notes travel all the way to the tip.' }, { label: 'Speech consonants', set: { f: 4000 }, say: 'Noise can cause a notch around 3–6 kHz. Age-related loss often affects high frequencies first.' }, { label: 'Noise damage', set: { f: 4000, h: 15, l: 60 }, say: 'Without the amplifier the wave is small and blurred: harder to hear, and harder to tell apart.' }],
  run(p) {
    const c = place(p.f!), x = seq(240, 0, 35), gain = 10 ** (((p.l! - 60) * 0.35 - (1 - p.h! / 100) * 24) / 20), wide = 1 + (1 - p.h! / 100) * 1.4, tall = Math.max(2.2, gain * 1.1)
    const env = x.map((d) => gain * Math.exp(-0.5 * ((d - c) / ((d < c ? 5.2 : 1.15) * wide)) ** 2)), wave = x.map((d, i) => env[i]! * Math.sin(2 * Math.PI * (2.2 * Math.exp((d - c) / 9) * (d / Math.max(3, c)) * 1.6)))
    return { plots: [{ title: 'Movement of the basilar membrane', x: 'Distance from the oval window (mm)', y: 'Movement, relative', xd: [0, 35], yd: [-tall, tall], series: [{ label: 'Wave now', x, y: wave, c: 1 }, { label: 'Largest movement', x, y: env, c: 2, dash: true }], marks: [{ x: c, label: `${f1(c)} mm` }] }], reads: [{ label: 'Peak at', value: f1(c), unit: 'mm from the oval window' }, { label: 'Approximate cochlear region', value: c < 20 ? 'Basal' : c < 30 ? 'Middle' : 'Apical' }, { label: 'Size of movement', value: f0(gain * 100), unit: '%' }], v: { c, gain } }
  },
  steps: [{ title: 'Pitch becomes place', text: 'The membrane is narrow and stiff at the base, wide and loose at the tip. Each pitch has its own spot.', task: 'Make the wave peak in the last 5 mm.', done: (o) => o.v.c! > 30 }, { title: 'High notes stay near the door', text: 'High frequencies peak near the stiff base. Damage there makes high notes harder to hear.', task: 'Go above 8000 Hz.', done: (_, p) => p.f! > 8000 }, { title: 'The amplifier', text: 'Outer hair cells push in time with the wave and sharpen it.', task: 'Switch most of them off.', done: (_, p) => p.h! < 20 }],
}

/* 19. Accommodation */
const eye: Model = {
  basis: 'Thin-lens model using Hofstetter’s average estimate of 18.5 − 0.3 × age in dioptres, floored at zero. Actual focusing range varies.', drag: 'age',
  params: [{ id: 'd', label: 'Distance to the object', min: 7, max: 600, unit: 'cm', v: 40, log: true }, { id: 'age', label: 'Age', min: 8, max: 75, step: 1, unit: 'years', v: 25 }, { id: 'rx', label: 'Eye error', min: -6, max: 5, step: 0.25, unit: 'D', v: 0 }, { id: 'gl', label: 'Glasses', min: -6, max: 5, step: 0.25, unit: 'D', v: 0 }],
  presets: [{ label: 'Reading at 55', set: { age: 55, d: 35, rx: 0, gl: 0 }, say: 'The lens has stiffened. The page is out of reach.' }, { label: 'With reading glasses', set: { age: 55, d: 35, rx: 0, gl: 2 }, say: 'Two dioptres do the work the lens no longer can.' }, { label: 'Short-sighted, looking far', set: { rx: -3, d: 600, age: 25, gl: 0 }, say: 'Light meets in front of the retina.' }, { label: 'Long-sighted child', set: { rx: 3, d: 600, age: 9, gl: 0 }, say: 'A young lens hides the error by working all day.' }],
  run(p) {
    const amp = Math.max(0, 18.5 - 0.3 * p.age!), need = 100 / p.d! + p.rx! - p.gl!, use = clamp(need, 0, amp), blur = need - use, x = seq(60, 8, 75), room = amp - p.rx! + p.gl!, near = room > 1e-9 ? 100 / room : Infinity
    return { plots: [{ title: 'Focusing range left at each age', x: 'Age (years)', y: 'Dioptres', xd: [8, 75], yd: [Math.min(0, Math.floor(need)), Math.max(17, Math.ceil(need) + 1)], series: [{ label: 'Range', x, y: x.map((a) => Math.max(0, 18.5 - 0.3 * a)), c: 1 }], marks: [{ x: p.age!, y: amp, dot: true }, { y: need, label: 'Needed now' }] }], reads: [{ label: 'Picture', value: Math.abs(blur) < 0.25 ? 'Sharp' : blur > 0 ? 'Focus behind the retina' : 'Focus in front of the retina', tone: Math.abs(blur) < 0.25 ? 'good' : 'warn' }, { label: 'Lens is adding', value: f1(use), unit: `of ${f1(amp)} D` }, { label: 'Nearest point of exact focus (sharp allows under 0.25 D of blur)', value: near <= 600 ? f0(near) : near < Infinity ? 'Beyond 6 m' : room > -1e-9 ? 'Infinity only' : 'No exact focus', unit: near <= 600 ? 'cm' : '' }], fig: { kind: 'eye', at: () => ({ d: p.d!, use, blur, gl: p.gl! }) }, v: { blur, use, amp } }
  },
  steps: [{ title: 'Closer costs more', text: 'An object at 25 cm needs 4 dioptres, at 10 cm it needs 10. The ciliary muscle tightens and the lens rounds up.', task: 'At age 25, set eye error and glasses to 0 D. Bring the object close enough for the picture to show focus behind the retina.', done: (o, p) => p.age === 25 && p.rx === 0 && p.gl === 0 && o.v.blur! >= 0.25 }, { title: 'The birthday problem', text: 'The lens stiffens a little every year.', task: 'Make a 35 cm page blurred by age alone.', done: (o, p) => Math.round(p.d!) === 35 && p.rx === 0 && p.gl === 0 && o.v.blur! >= 0.25 }, { title: 'Prescribe', text: 'Glasses add or remove dioptres before light enters the eye.', task: 'Make that page sharp again with glasses.', done: (o, p) => Math.round(p.d!) === 35 && p.rx === 0 && p.gl! > 0 && Math.abs(o.v.blur!) < 0.25 && eye.run({ ...p, gl: 0 }).v.blur! >= 0.25 }],
}

/* 20. Glucose and insulin: Bergman minimal model with gut absorption */
const glu: Model = {
  seconds: 6, basis: 'Adapted from Bergman’s minimal model for a 70 kg example. Gut absorption, insulin secretion, reduced basal insulin action and the 2.5 mmol/L floor are illustrative. Do not use for diagnosis or dosing.',
  params: [{ id: 'c', label: 'Sugar drunk', min: 0, max: 120, step: 5, unit: 'g', v: 75 }, { id: 's', label: 'Insulin sensitivity', min: 10, max: 150, step: 1, unit: '%', v: 100 }, { id: 'b', label: 'Beta cells working', min: 0, max: 150, step: 1, unit: '%', v: 100 }, { id: 'g', label: 'Fasting glucose', min: 3.8, max: 14, step: 0.1, unit: 'mmol/L', v: 5 }],
  presets: [{ label: 'Insulin resistance', set: { s: 30, b: 140, g: 5.6, c: 75 }, say: 'Insulin output rises as sensitivity falls. Compare the two-hour glucose with the starting example.' }, { label: 'Type 2 diabetes', set: { s: 25, b: 35, g: 8.5, c: 75 }, say: 'Resistance plus tired beta cells: glucose stays high after two hours.' }, { label: 'Type 1 diabetes', set: { s: 100, b: 0, g: 11, c: 75 }, say: 'No insulin answer at all.' }],
  run(p) {
    const dt = 0.5, T = 240, x: number[] = [], g: number[] = [], ins: number[] = [], Ib = (7 + 5 * Math.max(0, 100 / p.s! - 1) * (p.b! / 100)) * Math.min(1, p.b! / 25); let G = p.g!, X = 0, I = Ib, two = 0
    for (let i = 0; i <= T / dt; i++) {
      const t = i * dt; if (i % 4 === 0) { x.push(t); g.push(G); ins.push(I) } if (t === 120) two = G
      const Ra = (p.c! * 5.55 * 0.85 * (t / 32 ** 2) * Math.exp(-t / 32)) / 14
      G += dt * (-(0.022 + X) * (G - p.g!) - X * p.g! * 0.55 + Ra); G = Math.max(2.5, G); X += dt * (-0.03 * X + 0.03 * 4.6e-4 * (p.s! / 100) * Math.max(0, I - Ib)); I += dt * (-0.12 * (I - Ib) + (p.b! / 100) * 2.6 * Math.max(0, G - p.g! * 1.02))
    }
    const peak = Math.max(...g), r1 = (n: number) => Math.round(n * 10) / 10, F = r1(p.g!), H = r1(two), ifg = F >= 6.1, igt = H >= 7.8, test = p.c === 75
    const cls = !test ? 'Use 75 g for the test' : F >= 7 || H >= 11.1 ? 'Diabetes range' : ifg && igt ? 'Impaired fasting glucose and tolerance' : igt ? 'Impaired glucose tolerance' : ifg ? 'Impaired fasting glucose' : F < 3.9 || H < 3.9 ? 'Low glucose' : 'Below the diagnostic limits'
    return { plots: [{ title: 'Blood glucose', x: 'Time (min)', y: 'mmol/L', xd: [0, T], yd: [2, Math.max(16, Math.ceil(peak + 1))], series: [{ label: 'Glucose', x, y: g, c: 2 }], marks: [{ x: 120, label: '2 hours' }, ...(test ? [{ x: 120, y: 7.8, dot: true, c: 3 as const, label: '7.8' }, { x: 120, y: 11.1, dot: true, c: 4 as const, label: '11.1' }] : [])] }, { title: 'Insulin', x: 'Time (min)', y: 'mU/L', xd: [0, T], yd: [0, Math.max(100, Math.ceil(Math.max(...ins) / 20) * 20)], series: [{ label: 'Insulin', x, y: ins, c: 1 }] }], reads: [{ label: 'Highest', value: f1(peak), unit: 'mmol/L' }, { label: 'At two hours', value: f1(two), unit: 'mmol/L', tone: !test ? undefined : H >= 11.1 ? 'bad' : igt ? 'warn' : undefined }, { label: 'WHO range, adults who are not pregnant', value: cls, unit: !test || cls.startsWith('Below') ? '' : 'confirm in the clinic' }], v: { peak, two, ins: Math.max(...ins) } }
  },
  steps: [{ title: 'A healthy answer', text: 'Glucose rises, beta cells answer, muscle and liver take the sugar up. After two hours it is under 7.8.' }, { title: 'Resistance is silent', text: 'When tissues listen less, beta cells shout louder.', task: 'Lower sensitivity to 40 % or less and compare the insulin curve.', done: (_, p) => p.s! <= 40 }, { title: 'Then they tire', text: 'Diabetes appears when beta cells can no longer keep up.', task: 'With 75 g, reach at least 11.1 mmol/L at two hours.', done: (o, p) => p.c === 75 && Math.round(o.v.two! * 10) >= 111 }],
}

/* 21. Menstrual cycle, idealised */
const gs = (d: number, m: number, w: number) => Math.exp(-(((d - m) / w) ** 2) / 2)
const men: Model = {
  seconds: 7, basis: 'Illustrative hormone levels on separate relative scales. Ovulation is set 14 days before the end for this example. Timing varies and cannot be predicted reliably from cycle length alone.', drag: 'd',
  params: [{ id: 'd', label: 'Day of the cycle', min: 1, max: 35, top: 'n', step: 1, unit: '', v: 7 }, { id: 'n', label: 'Cycle length', min: 23, max: 35, step: 1, unit: 'days', v: 28 }, { id: 'p', label: 'Pregnancy', min: 0, max: 1, v: 0, opts: ['No', 'Yes'] }],
  presets: [{ label: 'Day before ovulation', set: { d: 13, n: 28, p: 0 }, say: 'High oestradiol switches from holding LH back to setting it off.' }, { label: 'Middle of the luteal phase', set: { d: 21, n: 28, p: 0 }, say: 'Progesterone from the corpus luteum prepares the lining.' }, { label: 'Pregnancy', set: { d: 28, n: 28, p: 1 }, say: 'hCG rescues the corpus luteum, so progesterone does not fall.' }],
  run(p) {
    const n = p.n!, o = n - 14, x = seq(200, 1, n), k = (d: number) => (p.p && d > o + 7 ? 1 : 0)
    const lh = x.map((d) => 100 * Math.min(1, 0.1 + 0.9 * gs(d, o - 0.5, 0.45) + 0.04 * gs(d, o - 6, 4))), fsh = x.map((d) => 100 * Math.min(1, 0.22 + 0.38 * gs(d, 3, 2.6) + 0.62 * gs(d, o - 0.5, 0.55) + 0.14 * (p.p ? 0 : gs(d, n, 2)) - 0.1 * gs(d, o + 7, 4)))
    const e2 = x.map((d) => 100 * Math.min(1, 0.1 + 0.9 * gs(d, o - 1, 2.1 * (d < o ? 1.25 : 0.55)) + (k(d) ? 0.52 + 0.012 * (d - o - 7) : 0.52 * gs(d, o + 7, 3)))), pr = x.map((d) => 100 * Math.min(1, 0.03 + (k(d) ? 0.95 : 0.95 * gs(d, o + 7, 3)))), en = x.map((d) => (d < 5 ? 6 - 1.1 * (d - 1) : d < o ? 1.8 + ((d - 5) / Math.max(1, o - 5)) * 7.6 : 9.4 + 2.8 * (1 - Math.exp(-(d - o) / 5)) - (p.p || d < n - 1.4 ? 0 : (d - n + 1.4) * 1.6)))
    const d = Math.min(p.d!, n), ph = d <= 5 ? 'Menstruation · early follicular' : d < o - 1 ? 'Follicular' : d <= o + 1 ? 'Around ovulation' : 'Luteal', mk = [{ x: d }, { x: o, label: 'Ovulation' }], at = (y: number[]) => y[Math.round(((d - 1) / (n - 1)) * 199)]!
    return { plots: [{ title: 'From the pituitary', x: 'Day', y: 'Relative hormone level (arbitrary units)', xd: [1, n], yd: [0, 105], series: [{ label: 'LH', x, y: lh, c: 1 }, { label: 'FSH', x, y: fsh, c: 2 }], marks: mk }, { title: 'From the ovary', x: 'Day', y: 'Relative hormone level (arbitrary units)', xd: [1, n], yd: [0, 105], series: [{ label: 'Oestradiol', x, y: e2, c: 3 }, { label: 'Progesterone', x, y: pr, c: 4 }], marks: [{ x: d }] }, { title: 'Lining of the uterus', x: 'Day', y: 'Thickness (mm)', xd: [1, n], yd: [0, 14], series: [{ label: 'Thickness', x, y: en, c: 5, fill: true }], marks: [{ x: d }] }], reads: [{ label: 'Phase', value: ph }, { label: 'Progesterone', value: f0(at(pr)), unit: 'relative units' }, { label: 'Lining', value: f1(at(en)), unit: 'mm' }], v: { o, d } }
  },
  steps: [{ title: 'Oestradiol climbs', text: 'FSH supports several follicles. The dominant follicle makes increasing amounts of oestradiol. Sustained high levels trigger the LH surge.', task: 'Move to the day of the LH surge.', done: (o) => o.v.d! >= o.v.o! - 1.5 && o.v.d! <= o.v.o! }, { title: 'Which phase varies more?', text: 'The follicular phase usually varies more. The luteal phase varies too, although we hold it at 14 days here.', task: 'Set the cycle to 33 days or more and see which half grows.', done: (_, p) => p.n! >= 33 }, { title: 'If an embryo implants', text: 'hCG acts like LH and keeps the corpus luteum alive.', task: 'Switch pregnancy on.', done: (_, p) => p.p === 1 }],
}

export const MODELS: Record<string, Model> = { 'action-potential': hh, 'resting-potential': rest, synapse: syn, 'length-tension': lt, twitch: tw, 'cardiac-cycle': cyc, 'pv-loop': pv, ecg, baroreflex: baro, 'vessel-flow': flow, spirometry: spiro, 'lung-mechanics': mech, 'oxygen-curve': odc, shunt, gfr, countercurrent: cc, 'acid-base': ab, cochlea: coch, accommodation: eye, glucose: glu, 'menstrual-cycle': men }
