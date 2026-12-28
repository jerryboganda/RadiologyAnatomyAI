import { useSearchParams } from '@solidjs/router'
import { ArrowLeft } from 'lucide-solid'
import { createMemo, createSignal, For, Match, Show, Switch as Sw } from 'solid-js'
import { api } from '../lib/api'
import { type Region, REGIONS } from '../lib/body'
import { db, planFor } from '../lib/db'
import { addDays, daysUntil, iso } from '../lib/plan'
import { go, setTitle } from '../lib/ui'
import { attempt, Btn, day, Field, Slider } from '../ui/kit'
import { Logo } from '../ui/shell'

const STAGES = ['Medical student', 'Resident or fellow', 'Radiographer', 'Nurse or midwife', 'Physiotherapist', 'Dentistry student', 'Teacher', 'Curious person'], GOALS = ['Pass an anatomy exam', 'Read scans with confidence', 'Refresh what I once knew', 'Prepare for surgery']
export default function Start() {
  setTitle('Set up')
  const [qs] = useSearchParams<{ next?: string }>(), after = () => (qs.next?.startsWith('/') && !qs.next.startsWith('//') ? qs.next : '/')
  const [step, setStep] = createSignal(0), [stage, setStage] = createSignal(db.me.stage), [goal, setGoal] = createSignal(db.me.goal), [exam, setExam] = createSignal(iso(addDays(new Date(), 60))), [focus, setFocus] = createSignal<Region[]>(['upper-limb', 'thorax', 'abdomen']), [mins, setMins] = createSignal(30), [rest, setRest] = createSignal<number[]>([0]), [err, setErr] = createSignal(''), [busy, setBusy] = createSignal(false)
  const study = createMemo(() => ({ ...db.study, exam: exam(), focus: focus(), minutes: mins(), rest: rest() }))
  const preview = createMemo(() => (step() === 2 && daysUntil(exam()) > 0 ? planFor({ ...study(), mastery: { ...db.study.mastery } }, []).slice(0, 4) : []))
  const next = () => { setErr(''); if (step() === 1) { const n = daysUntil(exam()); if (!exam() || n < 3) { setErr('Pick a date at least three days from now.'); return } if (n > 730) { setErr('Pick a date within the next two years.'); return } if (!focus().length) { setErr('Choose at least one region.'); return } } if (step() < 2) setStep(step() + 1); else void done() }
  const done = async () => { setBusy(true); if (await attempt(() => api.commit('setup', (d) => { d.me.stage = stage(); d.me.goal = goal(); Object.assign(d.study, study()); d.study.days = planFor(study(), d.cards); d.onboarded = true }))) go(after(), { replace: true }); setBusy(false) }
  const flip = <T,>(l: T[], x: T) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x])
  return <main class="auth wide"><div class="row between" style={{ width: '100%' }}><span class="wel-l"><Logo /><b>Strata</b></span><span class="small muted num">Step {step() + 1} of 3</span></div>
    <div class="auth-c col gap5" data-step={step()}>
      <Sw>
        <Match when={step() === 0}><h1>What are you here for, {db.me.name.split(' ')[0]}?</h1><section class="col"><h3>I am a</h3><div class="chips" role="radiogroup" aria-label="I am a"><For each={STAGES}>{(s) => <button type="button" class="chip" role="radio" aria-checked={stage() === s} aria-pressed={stage() === s} onClick={() => setStage(s)}>{s}</button>}</For></div></section><section class="col"><h3>I want to</h3><div class="chips" role="radiogroup" aria-label="I want to"><For each={GOALS}>{(s) => <button type="button" class="chip" role="radio" aria-checked={goal() === s} aria-pressed={goal() === s} onClick={() => setGoal(s)}>{s}</button>}</For></div></section></Match>
        <Match when={step() === 1}><h1>When, and which parts?</h1><Field id="ex" label="Exam or target date" hint={exam() && daysUntil(exam()) > 0 ? `${daysUntil(exam())} days from now` : undefined}><input id="ex" type="date" class="input" style={{ 'max-width': '220px' }} min={iso(addDays(new Date(), 3))} value={exam()} onInput={(e) => { setExam(e.currentTarget.value); setErr('') }} /></Field><section class="col"><h3>Regions to focus on</h3><div class="chips" role="group" aria-label="Regions"><For each={REGIONS}>{(r) => <button type="button" class="chip" aria-pressed={focus().includes(r.id)} onClick={() => { setFocus(flip(focus(), r.id)); setErr('') }}>{r.label}</button>}</For></div></section></Match>
        <Match when={step() === 2}><h1>How much time do you have?</h1><section class="col"><div class="row between"><h3>Minutes a day</h3><b class="num">{mins()}</b></div><Slider label="Minutes a day" min={10} max={120} step={5} value={mins()} onInput={setMins} text={`${mins()} minutes`} /></section><section class="col"><h3>Days off</h3><div class="chips" role="group" aria-label="Days off"><For each={['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']}>{(d, i) => <button type="button" class="chip" aria-pressed={rest().includes(i())} onClick={() => rest().length < 5 || rest().includes(i()) ? setRest(flip(rest(), i())) : setErr('Keep at least two study days.')}>{d}</button>}</For></div></section>
          <section class="col"><h3>Your first days</h3><ul class="mini-plan"><For each={preview()}>{(d) => <li><b>{day(d.date)}</b><span class="muted small">{d.tasks.length ? d.tasks.map((t) => t.title).join(', ') : 'Rest'}</span></li>}</For></ul></section></Match>
      </Sw>
      <Show when={err()}><p class="note bad" role="alert">{err()}</p></Show>
      <div class="row between"><Show when={step()} fallback={<span />}><Btn kind="plain" onClick={() => { setErr(''); setStep(step() - 1) }}><ArrowLeft />Back</Btn></Show><Btn kind="primary" busy={busy()} onClick={next}>{step() === 2 ? 'Make my plan' : 'Continue'}</Btn></div>
    </div></main>
}
