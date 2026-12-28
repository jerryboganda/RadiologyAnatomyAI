import { A } from '@solidjs/router'
import { Activity, CalendarDays, Check, FileImage, Layers2, PersonStanding, Play, ScanLine, Target } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { atlas } from '../engine/atlas'
import { api, useQuery } from '../lib/api'
import { bodyReady, type Region, regionLabel, topicOf } from '../lib/body'
import { clock } from '../lib/clock'
import { db } from '../lib/db'
import { daysUntil, iso, type PlanTask } from '../lib/plan'
import { dueText, taskHref } from '../lib/teach'
import { go, setContext, setTitle } from '../lib/ui'
import { quiet, regionIds, setView, useStage } from '../lib/view'
import { ago, attempt, Btn, Empty, Load, SkelRows } from '../ui/kit'

const ICON = { review: Layers2, learn: PersonStanding, scan: ScanLine, plate: FileImage, physio: Activity, test: Target }
export default function Today() {
  setTitle('Today'); useStage('today'); setContext({ kind: 'page', title: 'Today' })
  const [lit, setLit] = createSignal<Region | null>(null)
  const plan = useQuery(() => api.read('today', (d) => d.study.days.find((x) => x.date === iso(new Date()))?.tasks ?? [], [] as PlanTask[]), () => db.study.days.length)
  const tasks = () => db.study.days.find((x) => x.date === iso(new Date()))?.tasks ?? []
  const next = createMemo(() => tasks().find((t) => !t.done)), left = () => tasks().filter((t) => !t.done).reduce((s, t) => s + t.minutes, 0)
  const due = createMemo(() => db.cards.filter((c) => c.mem && c.mem.due <= clock()).length)
  const set = createMemo(() => db.classes.filter((k) => k.students.some((s) => s.id === 'me')).flatMap((k) => k.assignments.filter((a) => a.status === 'open' && !a.results.me).map((a) => ({ k, a }))).sort((x, y) => x.a.due.localeCompare(y.a.due)))
  onMount(() => {
    createEffect(on(bodyReady, (r) => r && untrack(() => { setView({ peel: 2.4, systems: { genital: false } }); const a = atlas(), s = innerWidth < 900; a.locked = s; a.setInsets(s ? { l: 0, r: 0, t: 56, b: innerHeight * 0.56 } : { l: Math.min(640, innerWidth * 0.5), r: 20, t: 70, b: 20 }); a.frame([], { yaw: 0.32, pad: 1.16 }); a.setSpin(0.1); a.onFrame = undefined; a.onHover = undefined; a.onPick = (id) => { if (id >= 0) go(`/atlas?s=${topicOf(id)?.slug ?? ''}`) } })))
    onCleanup(() => { if (bodyReady()) { atlas().onPick = undefined; atlas().locked = false } })
  })
  // pointing at a task turns the body to the part it is about
  createEffect(on([lit, bodyReady], ([r, ok]) => { if (!ok) return; const a = atlas(); if (!r) { quiet((v) => { v.xray = false; v.solid = [] }); a.frame([], { pad: 1.16 }); a.setSpin(0.1) } else { const ids = regionIds(r); quiet((v) => { v.xray = true; v.solid = ids }); a.frame(ids, { pad: 1.35, yaw: r === 'back' ? Math.PI - 0.3 : 0.3 }) } }, { defer: true }))
  let t = 0
  const point = (r: Region | null) => { clearTimeout(t); t = window.setTimeout(() => setLit(r), r ? 70 : 260) }
  const flip = (k: PlanTask) => { const set = (v: boolean) => (d: typeof db) => { for (const x of d.study.days) for (const y of x.tasks) if (y.id === k.id) y.done = v }, now = k.done; void attempt(() => api.optimistic('task', set(!now), set(now))) }
  return <main class="page today pass">
    <div class="today-c">
      <header class="today-h"><h1>Today</h1><A class="link small" href="/plan">{daysUntil(db.study.exam) > 0 ? `${daysUntil(db.study.exam)} days to your exam` : 'Set an exam date'}</A></header>
      <Load q={plan} what="Today's plan" skeleton={<SkelRows n={3} h={58} />} empty={(l) => !l.length && !tasks().length && <Empty icon={() => <CalendarDays />} title="A day off" body="Nothing is planned today. Open the atlas if you feel like it, or move a session here."><Btn href="/plan">Open the plan</Btn></Empty>}>{() => <section class="panel plan-l" aria-label="Plan for today">
        <ul><For each={tasks()}>{(k) => { const I = ICON[k.kind]; return <li class="task" classList={{ done: k.done }} onPointerEnter={() => point(k.region)} onPointerLeave={() => point(null)} onFocusIn={() => point(k.region)} onFocusOut={() => point(null)}>
          <button type="button" class="tick" role="checkbox" aria-checked={k.done} aria-label={`Done: ${k.title}`} onClick={() => flip(k)}><Check /></button>
          <A href={k.href} class="task-a"><span class="grow col gap1"><b>{k.kind === 'review' && due() ? `Review ${due()} cards` : k.title}</b><span class="small muted">{regionLabel(k.region)}, {k.minutes} minutes</span></span><I /></A></li> }}</For></ul>
        <div class="plan-f"><Show when={next()} fallback={<p class="muted">All done for today. Tomorrow's plan is ready.</p>}>{(n) => <><Btn kind="primary" href={n().href}><Play />{tasks().some((x) => x.done) ? 'Continue' : 'Start'}</Btn><span class="muted small num">{left()} minutes left</span></>}</Show></div>
      </section>}</Load>
      <Show when={set().length || db.invites?.length}><section class="col"><h2>From your class</h2><ul class="recent"><For each={db.invites}>{(x) => <li><A href="/account/profile" class="lrow"><span class="grow trunc">{x.name}</span><span class="small faint">Invitation</span></A></li>}</For><For each={set()}>{(x) => <li><A href={taskHref(x.k.id, x.a)} class="lrow"><span class="grow trunc">{x.a.title}</span><span class="small faint num">{dueText(x.a)}</span></A></li>}</For></ul></section></Show>
      <Show when={db.recent.length}><section class="col"><h2>Pick up where you were</h2><ul class="recent"><For each={db.recent.slice(0, 4)}>{(r) => <li><A href={r.href} class="lrow"><span class="grow trunc">{r.title}</span><span class="small faint">{r.kind}</span><span class="small faint num when">{ago(r.at)}</span></A></li>}</For></ul></section></Show>
      <section class="col"><h2>Where you stand</h2><Show when={!db.sessions.length}><p class="muted small">Nothing measured yet. Your first practice session starts filling these in.</p></Show><ul class="stand"><For each={[...db.study.focus].sort((a, b) => db.study.mastery[a] - db.study.mastery[b])}>{(r) => <li><A href={`/practice/build?region=${r}`} class="stand-i" onPointerEnter={() => point(r)} onPointerLeave={() => point(null)}><span class="grow">{regionLabel(r)}</span><span class="meter" style={{ '--p': db.study.mastery[r] }}><i /></span><span class="num small">{Math.round(db.study.mastery[r] * 100)}%</span></A></li>}</For></ul></section>
    </div>
  </main>
}
