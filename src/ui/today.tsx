/** What every first page has: today's tasks, work from a class, and where somebody was. */
import { A } from '@solidjs/router'
import { Activity, CalendarDays, Check, FileImage, Layers2, PersonStanding, Play, ScanLine, Stethoscope, Target, Timer } from 'lucide-solid'
import { createMemo, For, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { type Region, regionLabel } from '../lib/body'
import { clock } from '../lib/clock'
import { db } from '../lib/db'
import { iso, type PlanTask } from '../lib/plan'
import { dueText, taskHref } from '../lib/teach'
import { ago, attempt, Btn, Empty, Load, SkelRows } from './kit'

export const ICON = { review: Layers2, learn: PersonStanding, scan: ScanLine, plate: FileImage, physio: Activity, test: Target, case: Stethoscope, exam: Timer }
/** What a task is about: its own words, or else a part of the body. */
export const about = (t: PlanTask) => t.note ?? regionLabel(t.region)
export function PlanList(p: { point?: (r: Region | null) => void }) {
  const plan = useQuery(() => api.read('today', (d) => d.study.days.find((x) => x.date === iso(new Date()))?.tasks ?? [], [] as PlanTask[]), () => db.study.days.length), point = (r: Region | null) => p.point?.(r)
  const tasks = () => db.study.days.find((x) => x.date === iso(new Date()))?.tasks ?? []
  const next = createMemo(() => tasks().find((t) => !t.done)), left = () => tasks().filter((t) => !t.done).reduce((s, t) => s + t.minutes, 0)
  const due = createMemo(() => db.cards.filter((c) => c.mem && c.mem.due <= clock()).length)
  const flip = (k: PlanTask) => { const set = (v: boolean) => (d: typeof db) => { for (const x of d.study.days) for (const y of x.tasks) if (y.id === k.id) y.done = v }, now = k.done; void attempt(() => api.optimistic('task', set(!now), set(now))) }
  return <Load q={plan} what="Today's plan" skeleton={<SkelRows n={3} h={58} />} empty={(l) => !l.length && !tasks().length && <Empty icon={() => <CalendarDays />} title="A day off" body={p.point ? 'Nothing is planned today. Open the atlas if you feel like it, or move a session here.' : 'Nothing is planned today. Read a case if you feel like it, or move a session here.'}><Btn href="/plan">Open the plan</Btn></Empty>}>{() => <section class="panel plan-l" aria-label="Plan for today">
        <ul><For each={tasks()}>{(k) => { const I = ICON[k.kind]; return <li class="task" classList={{ done: k.done }} onPointerEnter={() => point(k.region)} onPointerLeave={() => point(null)} onFocusIn={() => point(k.region)} onFocusOut={() => point(null)}>
          <button type="button" class="tick" role="checkbox" aria-checked={k.done} aria-label={`Done: ${k.title}`} onClick={() => flip(k)}><Check /></button>
          <A href={k.href} class="task-a"><span class="grow col gap1"><b>{k.kind === 'review' && due() ? `Review ${due()} cards` : k.title}</b><span class="small muted">{about(k)}, {k.minutes} minutes</span></span><I /></A></li> }}</For></ul>
        <div class="plan-f"><Show when={next()} fallback={<p class="muted">All done for today. Tomorrow's plan is ready.</p>}>{(n) => <><Btn kind="primary" href={n().href}><Play />{tasks().some((x) => x.done) ? 'Continue' : 'Start'}</Btn><span class="muted small num">{left()} minutes left</span></>}</Show></div>
      </section>}</Load>
}
export function FromClass() {
  const set = createMemo(() => db.classes.filter((k) => k.students.some((s) => s.id === 'me')).flatMap((k) => k.assignments.filter((a) => a.status === 'open' && !a.results.me).map((a) => ({ k, a }))).sort((x, y) => x.a.due.localeCompare(y.a.due)))
  return <Show when={set().length || db.invites?.length}><section class="col"><h2>From your class</h2><ul class="recent"><For each={db.invites}>{(x) => <li><A href="/account/profile" class="lrow"><span class="grow trunc">{x.name}</span><span class="small faint">Invitation</span></A></li>}</For><For each={set()}>{(x) => <li><A href={taskHref(x.k.id, x.a)} class="lrow"><span class="grow trunc">{x.a.title}</span><span class="small faint num">{dueText(x.a)}</span></A></li>}</For></ul></section></Show>
}
export const Recent = () => <Show when={db.recent.length}><section class="col"><h2>Pick up where you were</h2><ul class="recent"><For each={db.recent.slice(0, 4)}>{(r) => <li><A href={r.href} class="lrow"><span class="grow trunc">{r.title}</span><span class="small faint">{r.kind}</span><span class="small faint num when">{ago(r.at)}</span></A></li>}</For></ul></section></Show>
