import { A, useParams } from '@solidjs/router'
import { Check, ChevronLeft, MessageCircle, Pause, Play, RotateCcw, Search } from 'lucide-solid'
import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { createStore, reconcile, unwrap } from 'solid-js/store'
import { lesson, LESSONS } from '../content/lessons'
import { said, titled } from '../content/words'
import { defaults, MODELS, most, type P, type Param } from '../content/models'
import { api } from '../lib/api'
import { db } from '../lib/db'
import { run } from '../lib/motion'
import { isReduced } from '../lib/settings'
import { askTutor, setContext, setTitle } from '../lib/ui'
import { visited } from '../lib/view'
import { attempt, Btn, Empty, Glide, IconBtn, Slider } from '../ui/kit'
import { Checked, Sources } from '../ui/checked'
import { Figure } from '../ui/figures'
import { Plot } from '../ui/plot'
import { ProGate } from '../ui/pro'

const show = (p: Param, v: number) => { const a = Math.abs(v), t = (p.step ?? 1) >= 1 || a >= 100 ? Math.round(v).toLocaleString('en-GB') : a >= 10 ? v.toFixed(1) : v.toFixed(2).replace(/0$/, ''); return p.unit ? `${t}${p.unit === '%' || p.unit === '×' ? '' : ' '}${p.unit}` : t }

function Bench(p: { id: string }) {
  const m = MODELS[p.id]!, info = { ...lesson(p.id)!, title: titled(p.id) }, t = (k: string, was: string) => said(p.id, k, was), base = defaults(m)
  const [v, setV] = createStore<P>({ ...base }), [say, setSay] = createSignal(''), [f, setF] = createSignal(1), [playing, setPlaying] = createSignal(false), [on1, setStep] = createSignal(0)
  const out = createMemo(() => { for (const k in base) void v[k]; return m.run({ ...unwrap(v) }) })
  const done = () => db.physio[p.id]?.done ?? [], all = () => m.steps.every((_, i) => done().includes(i))
  setTitle(info.title); setContext({ kind: 'physio', title: info.title, ref: p.id })
  visited({ ref: p.id, title: info.title, kind: 'Physiology', href: `/physiology/${p.id}` })
  const mark = (i: number) => { if (done().includes(i)) return; void attempt(() => api.optimistic('physio', (d) => { const x = (d.physio[p.id] ??= { done: [] }); if (!x.done.includes(i)) x.done.push(i) }, (d) => { const x = d.physio[p.id]; if (x) x.done = x.done.filter((k) => k !== i) }), false) }
  setStep(Math.max(0, m.steps.findIndex((_, i) => !done().includes(i))))
  // a task is solved by the state of the model, never by a button
  let touched = false
  createEffect(on(out, (o) => { if (!touched) return; const s = m.steps[on1()]; if (s?.done?.(o, { ...unwrap(v) })) mark(on1()) }))
  let stop: (() => void) | undefined
  const pause = () => { stop?.(); stop = undefined; setPlaying(false) }
  const play = () => { if (!m.seconds || isReduced()) { setF(1); return } pause(); let t = f() >= 1 ? 0 : f(); setPlaying(true); stop = run((dt) => { t += dt / m.seconds!; setF(Math.min(1, t)); if (t >= 1) { stop = undefined; setPlaying(false); return false } return true }) }
  onCleanup(() => stop?.())
  const set = (k: string, x: number) => { touched = true; batch(() => { setV(k, x); for (const q of m.params) if (q.top === k && v[q.id]! > x) setV(q.id, x) }); if (!playing()) setF(1) }
  const preset = (s: P, text: string) => { touched = true; batch(() => { setV(reconcile({ ...base, ...s })); setSay(text) }); play() }
  const reset = () => { batch(() => { setV(reconcile({ ...base })); setSay('') }); setF(1) }
  const next = () => LESSONS[(LESSONS.findIndex((l) => l.id === p.id) + 1) % LESSONS.length]!
  const lg = (q: Param) => !!q.log
  return <main class="page"><div class="wrap bench">
    <header class="bench-h"><A href="/physiology" class="icon-btn" aria-label="All physiology lessons"><ChevronLeft /></A><h1 class="grow">{info.title}</h1><Btn onClick={() => askTutor(`Explain what this shows: ${info.title.toLowerCase()}`)}><MessageCircle />Ask</Btn></header>
    <section class="bench-m">
      <div class="panel bench-p" classList={{ ecg: out().paper }}>
        <Show when={out().fig}>{(g) => <Figure fig={g()} f={f()} />}</Show>
        <For each={out().plots.map((_, i) => i)}>{(i) => <Show when={out().plots[i]}>{(s) => <div class="plot-w" classList={{ paper: !!out().paper }}><Plot spec={s()} h={out().plots.length > 2 ? 176 : out().plots.length > 1 ? 210 : 290} sweep={m.seconds && !s().loop ? f : undefined} onX={m.drag && s().xd ? (x) => { const q = m.params.find((k) => k.id === m.drag); if (q) set(q.id, Math.min(most(q, v), Math.max(q.min, x))) } : undefined} /></div>}</Show>}</For>
        <Show when={out().grid}>{(g) => <div class="ecg-g"><For each={g()}>{(s) => <div class="paper"><Plot spec={s} h={104} table={false} /></div>}</For></div>}</Show>
        <div class="bench-r"><Show when={m.seconds}><Btn onClick={() => (playing() ? pause() : play())}>{playing() ? <Pause /> : <Play />}{playing() ? 'Pause' : 'Play'}</Btn></Show><dl class="reads" aria-live="polite"><For each={out().reads}>{(r) => <div><dt>{r.label}</dt><dd class={`num ${r.tone ?? ''}`}>{r.value}<Show when={r.unit}><small> {r.unit}</small></Show></dd></div>}</For></dl></div>
      </div>
      <p class="tiny faint basis">{t('basis', m.basis)}</p><Checked id={`lesson-${p.id}`} /><Sources id={`lesson-${p.id}`} />
    </section>
    <aside class="bench-s">
      <section class="panel pad col gap4" aria-label="Controls"><div class="row between"><h2>Controls</h2><IconBtn sm label="Back to normal" onClick={reset}><RotateCcw /></IconBtn></div>
        <For each={m.params}>{(q) => <Show when={q.opts} fallback={<div class="par"><div class="row between"><span class="small">{q.label}</span><span class="num small par-v">{show(q, v[q.id]!)}</span></div><Slider label={q.label} text={show(q, v[q.id]!)} min={lg(q) ? Math.log(q.min) : q.min} max={lg(q) ? Math.log(q.max) : most(q, v)} step={lg(q) ? 0.005 : q.step} value={lg(q) ? Math.log(v[q.id]!) : v[q.id]!} onInput={(x) => set(q.id, lg(q) ? Math.exp(x) : x)} /></div>}>
          <div class="par col gap1"><span class="small">{q.label}</span><Glide soft block scroll={(q.opts?.length ?? 0) > 4} label={q.label} value={String(v[q.id])} onChange={(x) => set(q.id, +x)} items={q.opts!.map((o, i) => ({ value: String(i), label: o }))} /></div></Show>}</For>
        <div class="col"><h3>Try</h3><div class="chips" style={{ 'margin-top': 0 }}><For each={m.presets}>{(x, i) => <button type="button" class="chip" aria-pressed={say() === t(`try-${i() + 1}`, x.say)} onClick={() => preset(x.set, t(`try-${i() + 1}`, x.say))}>{x.label}</button>}</For></div><Show when={say()}><p class="small muted" aria-live="polite">{say()}</p></Show></div>
      </section>
      <ol class="steps"><For each={m.steps}>{(s, i) => <li class="step" classList={{ on: on1() === i(), done: done().includes(i()) }}><button type="button" class="step-h" aria-expanded={on1() === i()} onClick={() => setStep(i())}><span class="step-n num"><Show when={done().includes(i())} fallback={i() + 1}><Check /></Show></span><b>{t(`step-${i() + 1}-title`, s.title)}</b></button>
        <div class="step-b" inert={on1() !== i()}><div><p class="small">{t(`step-${i() + 1}`, s.text)}</p><Show when={s.task && t(`step-${i() + 1}-task`, s.task)} fallback={<Show when={!done().includes(i())}><Btn sm onClick={() => { mark(i()); setStep(Math.min(m.steps.length - 1, i() + 1)) }}>Got it</Btn></Show>}><p class="small task-t"><Show when={done().includes(i())} fallback={t(`step-${i() + 1}-task`, s.task!)}><span class="tag good"><Check />Solved</span> {t(`step-${i() + 1}-task`, s.task!)}</Show></p></Show>
          <Show when={done().includes(i()) && i() < m.steps.length - 1}><Btn sm onClick={() => setStep(i() + 1)}>Next step</Btn></Show></div></div></li>}</For></ol>
      <Show when={all()}><div class="note good"><Check /><span class="grow">Lesson complete. Next: <A class="link" href={`/physiology/${next().id}`}>{next().title}</A></span></div></Show>
    </aside>
  </div></main>
}
export default function Lesson() {
  const p = useParams<{ id: string }>()
  return <Show when={lesson(p.id)} keyed fallback={<main class="page"><div class="wrap narrow"><Empty icon={() => <Search />} title="No lesson at this address" body="It may have been renamed."><Btn href="/physiology">All lessons</Btn></Empty></div></main>}>{(l) => <ProGate need={l.pro} title={l.title} other={{ label: 'Open a free lesson', href: '/physiology/action-potential' }}><Bench id={l.id} /></ProGate>}</Show>
}
