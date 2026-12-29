import { A } from '@solidjs/router'
import { createEffect, createSignal, For, lazy, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { atlas } from '../engine/atlas'
import { bodyReady, type Region, regionLabel, topicOf } from '../lib/body'
import { db } from '../lib/db'
import { pathOf } from '../lib/level'
import { daysUntil } from '../lib/plan'
import { go, setContext, setTitle } from '../lib/ui'
import { quiet, regionIds, setView, useStage } from '../lib/view'
import { FromClass, PlanList, Recent } from '../ui/today'

const Reads = lazy(() => import('./TodayRead'))
export default function Today() { return <Show when={pathOf(db.me.stage) === 'student'} fallback={<Reads />}><Bodies /></Show> }
/** Students see the body, and what they point at lights up on it. */
function Bodies() {
  setTitle('Today'); useStage('today'); setContext({ kind: 'page', title: 'Today' })
  const [lit, setLit] = createSignal<Region | null>(null)
  onMount(() => {
    createEffect(on(bodyReady, (r) => r && untrack(() => { setView({ peel: 2.4, systems: { genital: false } }); const a = atlas(), s = innerWidth < 900; a.locked = s; a.setInsets(s ? { l: 0, r: 0, t: 56, b: innerHeight * 0.56 } : { l: Math.min(640, innerWidth * 0.5), r: 20, t: 70, b: 20 }); a.frame([], { yaw: 0.32, pad: 1.16 }); a.setSpin(0.1); a.onFrame = undefined; a.onHover = undefined; a.onPick = (id) => { if (id >= 0) go(`/atlas?s=${topicOf(id)?.slug ?? ''}`) } })))
    onCleanup(() => { if (bodyReady()) { atlas().onPick = undefined; atlas().locked = false } })
  })
  // pointing at a task turns the body to the part it is about
  createEffect(on([lit, bodyReady], ([r, ok]) => { if (!ok) return; const a = atlas(); if (!r) { quiet((v) => { v.xray = false; v.solid = [] }); a.frame([], { pad: 1.16 }); a.setSpin(0.1) } else { const ids = regionIds(r); quiet((v) => { v.xray = true; v.solid = ids }); a.frame(ids, { pad: 1.35, yaw: r === 'back' ? Math.PI - 0.3 : 0.3 }) } }, { defer: true }))
  let t = 0
  const point = (r: Region | null) => { clearTimeout(t); t = window.setTimeout(() => setLit(r), r ? 70 : 260) }
  return <main class="page today pass">
    <div class="today-c">
      <header class="today-h"><h1>Today</h1><A class="link small" href="/plan">{daysUntil(db.study.exam) > 0 ? `${daysUntil(db.study.exam)} days to your exam` : 'Set an exam date'}</A></header>
      <PlanList point={point} />
      <FromClass />
      <Recent />
      <section class="col"><h2>Where you stand</h2><Show when={!db.sessions.length}><p class="muted small">Nothing measured yet. Your first practice session starts filling these in.</p></Show><ul class="stand"><For each={[...db.study.focus].sort((a, b) => db.study.mastery[a] - db.study.mastery[b])}>{(r) => <li><A href={`/practice/build?region=${r}`} class="stand-i" onPointerEnter={() => point(r)} onPointerLeave={() => point(null)}><span class="grow">{regionLabel(r)}</span><span class="meter" style={{ '--p': db.study.mastery[r] }}><i /></span><span class="num small">{Math.round(db.study.mastery[r] * 100)}%</span></A></li>}</For></ul></section>
    </div>
  </main>
}
