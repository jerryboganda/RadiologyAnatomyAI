import { useSearchParams } from '@solidjs/router'
import { ArrowLeft } from 'lucide-solid'
import { createMemo, createSignal, For, Match, Show, Switch as Sw } from 'solid-js'
import { api } from '../lib/api'
import { type Region, REGIONS } from '../lib/body'
import { cases } from '../lib/cases'
import { db, planFor } from '../lib/db'
import { GOALS, kindOf, KINDS, pathOf, regionsFor, SPECIALTIES, stageOf, TARGETS, targetOf, yearOf, YEARS } from '../lib/level'
import { addDays, daysUntil, iso } from '../lib/plan'
import { go, setTitle } from '../lib/ui'
import { attempt, Btn, day, Field, Slider } from '../ui/kit'
import { Logo } from '../ui/shell'

export default function Start() {
  setTitle('Set up')
  const [qs] = useSearchParams<{ next?: string }>(), after = () => (qs.next?.startsWith('/') && !qs.next.startsWith('//') ? qs.next : '/')
  const [step, setStep] = createSignal(0), [kind, setKind] = createSignal(kindOf(db.me.stage)), [year, setYear] = createSignal(yearOf(db.me.stage)), [subs, setSubs] = createSignal<string[]>([...(db.study.subs ?? [])]), [target, setTarget] = createSignal(db.study.target ?? ''), [goal, setGoal] = createSignal(db.me.goal), [exam, setExam] = createSignal(iso(addDays(new Date(), 60))), [focus, setFocus] = createSignal<Region[]>(['upper-limb', 'thorax', 'abdomen']), [mins, setMins] = createSignal(30), [rest, setRest] = createSignal<number[]>([0]), [err, setErr] = createSignal(''), [busy, setBusy] = createSignal(false)
  const stage = () => stageOf(kind(), year()), path = () => pathOf(stage()), reads = () => path() !== 'student', aim = () => targetOf(target() || undefined, path()), fields = createMemo(() => { const have = new Set(cases().filter((c) => c.seal).map((c) => c.specialty)); return SPECIALTIES.filter((s) => have.has(s)) })
  const study = createMemo(() => ({ ...db.study, exam: exam(), focus: reads() ? regionsFor(subs()) : focus(), minutes: mins(), rest: rest(), ...(reads() ? { subs: subs(), target: aim().id } : {}) }))
  const plan = () => planFor({ study: { ...study(), mastery: { ...db.study.mastery } }, cards: db.cards, me: { stage: stage() }, cases: db.cases, plan: db.plan })
  const preview = createMemo(() => (step() === 2 && (daysUntil(exam()) > 0 || aim().id === 'none') ? plan().slice(0, 4) : []))
  const next = () => { setErr(''); if (step() === 0 && !__PREVIEW__ && kindOf(kind()) === KINDS[1] && !year()) { setErr('Choose your year.'); return } if (step() === 1 && !(reads() && aim().id === 'none')) { const n = daysUntil(exam()); if (!exam() || n < 3) { setErr('Pick a date at least three days from now.'); return } if (n > 730) { setErr('Pick a date within the next two years.'); return } if (!focus().length) { setErr('Choose at least one region.'); return } } if (step() < 2) setStep(step() + 1); else void done() }
  const done = async () => { setBusy(true); if (await attempt(() => api.commit('setup', (d) => { d.me.stage = stage(); d.me.goal = goal(); Object.assign(d.study, study()); d.study.days = plan(); d.onboarded = true }))) go(after(), { replace: true }); setBusy(false) }
  const flip = <T,>(l: T[], x: T) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x])
  return <main class="auth wide"><div class="row between" style={{ width: '100%' }}><span class="wel-l"><Logo /><b>Strata</b></span><span class="small muted num">Step {step() + 1} of 3</span></div>
    <div class="auth-c col gap5" data-step={step()}>
      <Sw>
        <Match when={step() === 0}><h1>What are you here for, {db.me.name.split(' ')[0]}?</h1><section class="col"><h3>I am a</h3><div class="chips" role="radiogroup" aria-label="I am a"><For each={KINDS}>{(s) => <button type="button" class="chip" role="radio" aria-checked={kind() === s} aria-pressed={kind() === s} onClick={() => { setKind(s); setErr('') }}>{s}</button>}</For></div></section>
          <Show when={path() === 'trainee'}><section class="col"><h3>My year</h3><div class="chips" role="radiogroup" aria-label="My year"><For each={YEARS}>{(s) => <button type="button" class="chip" role="radio" aria-checked={year() === s} aria-pressed={year() === s} onClick={() => { setYear(s); setErr('') }}>{s}</button>}</For></div></section></Show><section class="col"><h3>I want to</h3><div class="chips" role="radiogroup" aria-label="I want to"><For each={GOALS[path()]}>{(s) => <button type="button" class="chip" role="radio" aria-checked={goal() === s} aria-pressed={goal() === s} onClick={() => setGoal(s)}>{s}</button>}</For></div></section></Match>
        <Match when={step() === 1}><h1>{reads() ? 'What do you work towards?' : 'When, and which parts?'}</h1>
          <Show when={reads()}><Field id="st-x" label="Exam" hint="Strata practises in the style of public exam formats. It has no link with any exam board."><select id="st-x" class="input" style={{ 'max-width': '320px' }} value={aim().id} onChange={(e) => { setTarget(e.currentTarget.value); setErr('') }}><For each={TARGETS}>{(x) => <option value={x.id}>{x.t}</option>}</For></select></Field></Show>
          <Show when={!reads() || aim().id !== 'none'}><Field id="ex" label="Exam or target date" hint={exam() && daysUntil(exam()) > 0 ? `${daysUntil(exam())} days from now` : undefined}><input id="ex" type="date" class="input" style={{ 'max-width': '220px' }} min={iso(addDays(new Date(), 3))} value={exam()} onInput={(e) => { setExam(e.currentTarget.value); setErr('') }} /></Field></Show>
          <Show when={!reads()} fallback={<section class="col"><h3>{path() === 'consultant' ? 'My fields' : 'Fields I care about most'}</h3><div class="chips" role="group" aria-label="Fields"><For each={fields()}>{(s) => <button type="button" class="chip" aria-pressed={subs().includes(s)} onClick={() => setSubs(flip(subs(), s))}>{s}</button>}</For></div><p class="small muted">Two of three cases come from these. Choose none, and you get all of radiology.</p></section>}><section class="col"><h3>Regions to focus on</h3><div class="chips" role="group" aria-label="Regions"><For each={REGIONS}>{(r) => <button type="button" class="chip" aria-pressed={focus().includes(r.id)} onClick={() => { setFocus(flip(focus(), r.id)); setErr('') }}>{r.label}</button>}</For></div></section></Show></Match>
        <Match when={step() === 2}><h1>How much time do you have?</h1><section class="col"><div class="row between"><h3>Minutes a day</h3><b class="num">{mins()}</b></div><Slider label="Minutes a day" min={10} max={120} step={5} value={mins()} onInput={setMins} text={`${mins()} minutes`} /></section><section class="col"><h3>Days off</h3><div class="chips" role="group" aria-label="Days off"><For each={['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']}>{(d, i) => <button type="button" class="chip" aria-pressed={rest().includes(i())} onClick={() => rest().length < 5 || rest().includes(i()) ? setRest(flip(rest(), i())) : setErr('Keep at least two study days.')}>{d}</button>}</For></div></section>
          <section class="col"><h3>Your first days</h3><ul class="mini-plan"><For each={preview()}>{(d) => <li><b>{day(d.date)}</b><span class="muted small">{d.tasks.length ? d.tasks.map((t) => t.title).join(', ') : 'Rest'}</span></li>}</For></ul></section></Match>
      </Sw>
      <Show when={err()}><p class="note bad" role="alert">{err()}</p></Show>
      <div class="row between"><Show when={step()} fallback={<span />}><Btn kind="plain" onClick={() => { setErr(''); setStep(step() - 1) }}><ArrowLeft />Back</Btn></Show><Btn kind="primary" busy={busy()} onClick={next}>{step() === 2 ? 'Make my plan' : 'Continue'}</Btn></div>
    </div></main>
}
