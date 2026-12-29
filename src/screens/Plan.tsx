import { A } from '@solidjs/router'
import { CalendarDays, Check, Ellipsis, GripVertical, Info, RotateCcw } from 'lucide-solid'
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js'
import { createStore, unwrap } from 'solid-js/store'
import { api, useQuery } from '../lib/api'
import { type Region, REGIONS } from '../lib/body'
import { cases } from '../lib/cases'
import { db, planFor } from '../lib/db'
import { pathOf, regionsFor, SPECIALTIES, TARGETS, targetOf } from '../lib/level'
import { addDays, daysUntil, iso, type PlanDay, type PlanTask } from '../lib/plan'
import { setContext, setTitle } from '../lib/ui'
import { attempt, Btn, Empty, Field, IconBtn, Load, Menu, SkelRows, Slider, toast } from '../ui/kit'
import { about, ICON } from '../ui/today'

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const lowDay = (s: string, i: number) => (i < 2 ? nice(s, i).toLowerCase() : nice(s, i))
const nice = (s: string, i: number) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(`${s}T12:00`).toLocaleDateString('en-GB', { weekday: 'long' }))
const copyDays = (): PlanDay[] => structuredClone(unwrap(db.study.days))

export default function Plan() {
  setTitle('Study plan'); setContext({ kind: 'page', title: 'Study plan' })
  const q = useQuery(() => api.read('plan', (d) => d.study.days, [] as PlanDay[]))
  const [f, setF] = createStore({ exam: db.study.exam, minutes: db.study.minutes, rest: [...db.study.rest], focus: [...db.study.focus], subs: [...(db.study.subs ?? [])], target: targetOf(db.study.target, pathOf(db.me.stage)).id }), reads = () => pathOf(db.me.stage) !== 'student', free = () => reads() && f.target === 'none', fields = createMemo(() => { const have = new Set(cases().filter((c) => c.seal).map((c) => c.specialty)); return SPECIALTIES.filter((s) => have.has(s) || f.subs.includes(s)) }), [err, setErr] = createSignal<{ exam?: string; focus?: string; rest?: string }>({}), [busy, setBusy] = createSignal(false), [drag, setDrag] = createSignal<{ id: string; over: string } | null>(null)
  const dirty = createMemo(() => f.exam !== db.study.exam || f.minutes !== db.study.minutes || f.rest.join() !== db.study.rest.join() || [...f.focus].sort().join() !== [...db.study.focus].sort().join() || (reads() && (f.target !== targetOf(db.study.target, pathOf(db.me.stage)).id || [...f.subs].sort().join() !== [...(db.study.subs ?? [])].sort().join())))
  const total = (d: PlanDay) => d.tasks.reduce((s, t) => s + t.minutes, 0), left = () => daysUntil(db.study.exam)
  const save = async () => {
    const d = daysUntil(f.exam), e = { exam: free() ? undefined : !f.exam || Number.isNaN(d) ? 'Pick a date.' : d < 1 ? 'The exam has to be after today.' : d > 730 ? 'Choose a date within two years.' : undefined, focus: f.focus.length ? undefined : 'Choose at least one region.', rest: f.rest.length >= 7 ? 'Leave at least one day to study.' : undefined }
    setErr(e); if (e.exam || e.focus || e.rest || busy()) return
    setBusy(true); const old = structuredClone(unwrap(db.study))
    const ok = await attempt(() => api.commit('plan', (x) => { Object.assign(x.study, { exam: f.exam, minutes: f.minutes, rest: [...f.rest], ...(reads() ? { subs: [...f.subs], target: f.target, focus: regionsFor(f.subs) } : { focus: [...f.focus] }) }); const done = new Set(old.days[0]?.tasks.filter((t) => t.done).map((t) => t.id)); x.study.days = planFor(x); for (const t of x.study.days[0]?.tasks ?? []) if (done.has(t.id)) t.done = true }), true)
    setBusy(false); if (ok) toast('Plan rebuilt around your changes', { act: 'Undo', on: () => { setF({ exam: old.exam, minutes: old.minutes, rest: old.rest, focus: old.focus, subs: old.subs ?? [], target: targetOf(old.target, pathOf(db.me.stage)).id }); void attempt(() => api.commit('plan', (x) => { x.study = old })) } })
  }
  const move = (t: PlanTask, to: string) => {
    const was = copyDays(), from = was.find((d) => d.tasks.some((x) => x.id === t.id))?.date; if (!from || from === to) return
    const put = (d: typeof db) => { for (const x of d.study.days) x.tasks = x.tasks.filter((k) => k.id !== t.id); d.study.days.find((x) => x.date === to)?.tasks.push({ ...t }) }
    const undo = (d: typeof db) => { d.study.days = was }
    void attempt(() => api.optimistic('plan', put, undo), false); const i = was.findIndex((d) => d.date === to); toast(`Moved to ${lowDay(to, i)}`, { act: 'Undo', on: () => void attempt(() => api.commit('plan', undo)) })
  }
  const drop = (t: PlanTask) => { const was = copyDays(); void attempt(() => api.optimistic('plan', (d) => { for (const x of d.study.days) x.tasks = x.tasks.filter((k) => k.id !== t.id) }, (d) => { d.study.days = was }), false); toast('Taken off the plan', { act: 'Undo', on: () => void attempt(() => api.commit('plan', (d) => { d.study.days = was })) }) }
  const tick = (t: PlanTask) => { const now = t.done, set = (v: boolean) => (d: typeof db) => { for (const x of d.study.days) for (const y of x.tasks) if (y.id === t.id) y.done = v }; void attempt(() => api.optimistic('task', set(!now), set(now)), false) }
  // pick a task up by its handle and drop it on another day; the row menu does the same without dragging
  let ghost: HTMLElement | undefined, end: (() => void) | undefined
  const lift = (e: PointerEvent, t: PlanTask) => {
    if (e.button) return; e.preventDefault(); const row = (e.currentTarget as HTMLElement).closest('li')!, r = row.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top
    ghost = row.cloneNode(true) as HTMLElement; ghost.className = 'pt ghost'; ghost.style.width = `${r.width}px`; document.body.append(ghost); const at = (x: number, y: number) => { ghost!.style.transform = `translate(${x - ox}px, ${y - oy}px) scale(1.02)` }; at(e.clientX, e.clientY); setDrag({ id: t.id, over: '' })
    const mv = (k: PointerEvent) => { at(k.clientX, k.clientY); const d = (document.elementFromPoint(k.clientX, k.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-day]')?.dataset.day ?? ''; if (d !== drag()?.over) setDrag({ id: t.id, over: d }); if (k.clientY < 90) scrollBy(0, -12); else if (k.clientY > innerHeight - 90) scrollBy(0, 12) }
    const stop = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); removeEventListener('keydown', esc); ghost?.remove(); ghost = undefined; setDrag(null); end = undefined }, up = () => { const o = drag()?.over; stop(); if (o) move(t, o) }, esc = (k: KeyboardEvent) => k.key === 'Escape' && stop()
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', stop); addEventListener('keydown', esc); end = stop
  }
  onCleanup(() => end?.())
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Study plan</h1><p>{reads() ? `${db.study.target !== 'none' && left() > 0 ? `${left()} days until your exam. ` : ''}Every day has five quick ones, the cards that are due, a case, and practice that fits what you work towards.` : left() > 0 ? `${left()} days until your exam. Reviews come first because they fade, then the region you know least.` : 'Your exam date has passed. Set a new one to rebuild the plan.'}</p></header>
    <div class="plan-g"><section aria-label="The next two weeks"><Load q={q} what="Your plan" skeleton={<SkelRows n={8} h={64} />} empty={(d) => (!d.length || !db.study.days.length) && <Empty icon={() => <CalendarDays />} title="No plan yet" body="Set an exam date and the days fill themselves in."><Btn kind="primary" onClick={() => void save()}>Build a plan</Btn></Empty>}>{() => <ol class="days"><For each={db.study.days}>{(d, i) => <li class="dayr" data-day={d.date} classList={{ over: drag()?.over === d.date, rest: !d.tasks.length }}><div class="day-h"><b>{nice(d.date, i())}</b><span class="small faint num">{new Date(`${d.date}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></div>
        <Show when={d.tasks.length} fallback={<p class="small faint day-o">{drag() ? 'Drop here' : 'Rest'}</p>}><ul class="day-t"><For each={d.tasks}>{(t) => { const I = ICON[t.kind]; return <li class="pt" classList={{ done: t.done, lift: drag()?.id === t.id }}><button type="button" class="pt-g" aria-hidden="true" tabIndex={-1} onPointerDown={(e) => lift(e, t)}><GripVertical /></button><I class="pt-i" /><A href={t.href} class="grow"><b>{t.title}</b><span class="small muted">{about(t)}, {t.minutes} min</span></A><Menu label={`Options for ${t.title}`} trigger={(a) => <IconBtn {...a} sm label={`Options for ${t.title}`}><Ellipsis /></IconBtn>} items={() => [{ label: t.done ? 'Mark as not done' : 'Mark as done', icon: () => <Check />, on: () => tick(t) }, 'line', ...db.study.days.map((x, k) => ({ x, k })).filter(({ x }) => x.date !== d.date).slice(0, 7).map(({ x, k }) => ({ label: `Move to ${lowDay(x.date, k)}`, on: () => move(t, x.date) })), 'line', { label: 'Take off the plan', danger: true, on: () => drop(t) }]} /></li> }}</For></ul></Show>
        <span class="day-m num small" classList={{ warn: total(d) > db.study.minutes * 1.4 }}>{d.tasks.length ? `${total(d)} min` : ''}</span></li>}</For></ol>}</Load></section>
      <aside class="plan-s panel pad"><h2>What the plan is built on</h2>
        <Show when={reads()}><Field id="p-x" label="Exam"><select id="p-x" class="input" value={f.target} onChange={(e) => { setF('target', e.currentTarget.value); setErr({ ...err(), exam: undefined }) }}><For each={TARGETS}>{(x) => <option value={x.id}>{x.t}</option>}</For></select></Field></Show>
        <Show when={!free()}><Field id="p-exam" label="Exam date" error={err().exam}><input id="p-exam" class="input" type="date" value={f.exam} min={iso(addDays(new Date(), 1))} aria-invalid={!!err().exam} aria-describedby={err().exam ? 'p-exam-e' : undefined} onInput={(e) => { setF('exam', e.currentTarget.value); setErr({ ...err(), exam: undefined }) }} /></Field></Show>
        <div class="col gap1"><div class="row between"><span class="field-l">Minutes a day</span><span class="num small muted">{f.minutes}</span></div><Slider label="Minutes a day" min={10} max={120} step={5} value={f.minutes} text={`${f.minutes} minutes`} onInput={(v) => setF('minutes', v)} /></div>
        <div class="col"><span class="field-l" id="p-rest">Rest days</span><div class="wdays" role="group" aria-labelledby="p-rest"><For each={[1, 2, 3, 4, 5, 6, 0]}>{(k) => <button type="button" class="chip" aria-pressed={f.rest.includes(k)} onClick={() => { setErr({ ...err(), rest: undefined }); setF('rest', (l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k])) }}>{WD[k]}</button>}</For></div><Show when={err().rest}><p class="err" role="alert"><Info />{err().rest}</p></Show></div>
        <Show when={!reads()} fallback={<div class="col"><span class="field-l" id="p-sub">Fields</span><div class="chips" role="group" aria-labelledby="p-sub" style={{ 'margin-top': 0 }}><For each={fields()}>{(s) => <button type="button" class="chip" aria-pressed={f.subs.includes(s)} onClick={() => setF('subs', (l) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s]))}>{s}</button>}</For></div></div>}><div class="col"><span class="field-l" id="p-foc">Focus</span><div class="chips" role="group" aria-labelledby="p-foc" style={{ 'margin-top': 0 }}><For each={REGIONS}>{(r) => <button type="button" class="chip" aria-pressed={f.focus.includes(r.id)} onClick={() => { setErr({ ...err(), focus: undefined }); setF('focus', (l: Region[]) => (l.includes(r.id) ? l.filter((x) => x !== r.id) : [...l, r.id])) }}>{r.label}</button>}</For></div><Show when={err().focus}><p class="err" role="alert"><Info />{err().focus}</p></Show></div></Show>
        <div class="row wrap"><Btn kind="primary" busy={busy()} disabled={!dirty()} onClick={() => void save()}>Rebuild the plan</Btn><Show when={dirty()}><Btn kind="plain" onClick={() => { setF({ exam: db.study.exam, minutes: db.study.minutes, rest: [...db.study.rest], focus: [...db.study.focus], subs: [...(db.study.subs ?? [])], target: targetOf(db.study.target, pathOf(db.me.stage)).id }); setErr({}) }}><RotateCcw />Reset</Btn></Show></div><p class="tiny faint">Rebuilding replaces the days ahead, including anything you moved.</p></aside></div>
  </div></main>
}
