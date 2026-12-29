/** The first page of somebody who reads pictures: the next case in large, the plan, and how they read. */
import { A } from '@solidjs/router'
import { CalendarCheck, FileText, Play } from 'lucide-solid'
import { createMemo, For, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { cases, caseThumb } from '../lib/cases'
import { db } from '../lib/db'
import { type Stats } from '../lib/exams'
import { pathOf, targetOf } from '../lib/level'
import { caseOrder, daysUntil, iso } from '../lib/plan'
import { open, setContext, setTitle } from '../lib/ui'
import { Btn } from '../ui/kit'
import { ProTag } from '../ui/pro'
import { FromClass, PlanList, Recent } from '../ui/today'

const pc = (a: number, b: number) => Math.round((100 * a) / Math.max(1, b))
export default function TodayRead() {
  setTitle('Today'); setContext({ kind: 'page', title: 'Today' })
  const top = pathOf(db.me.stage) === 'consultant', aim = () => targetOf(db.study.target, pathOf(db.me.stage)), q = useQuery(() => api.exams.stats())
  const ready = createMemo(() => cases().filter((c) => c.seal && (!c.pro || db.plan.tier === 'Pro'))), fresh = createMemo(() => caseOrder(ready().filter((c) => !db.cases[c.id]), db.me.stage, db.study.subs ?? []))
  // the case of today's plan while it is open, or else the next one in line
  const next = createMemo(() => { const t = db.study.days.find((x) => x.date === iso(new Date()))?.tasks.find((x) => x.kind === 'case' && !x.done), id = t?.href.split('/').pop(); return ready().find((c) => c.id === id && !db.cases[c.id]) ?? fresh()[0] }), row = () => cases().find((c) => c.id === next()?.id)
  const fields = createMemo(() => { const own = db.study.subs ?? [], all = [...new Set(ready().map((c) => c.specialty))]; return (own.length ? own.filter((s) => all.includes(s)) : all).map((s) => { const l = ready().filter((c) => c.specialty === s); return { s, left: l.filter((c) => !db.cases[c.id]).length, n: l.length } }) })
  const weak = (s: Stats) => [...s.topic].filter((x) => x.k).sort((a, b) => pc(a.ok, a.n) - pc(b.ok, b.n) || b.n - a.n).slice(0, 6), read = () => Object.keys(db.cases).length
  return <main class="page"><div class="wrap mid tr">
    <header class="today-h"><h1>Today</h1><A class="link small" href="/plan">{aim().id === 'none' ? 'Your plan' : daysUntil(db.study.exam) > 0 ? `${daysUntil(db.study.exam)} days to ${aim().id === 'other' ? 'your exam' : aim().t}` : 'Set an exam date'}</A></header>
    <Show when={row()} fallback={<section class="panel tr-c none"><div class="col gap3"><h2>You have read every case</h2><p class="muted">New ones arrive as they are checked. Until then, practice exams bring back what you met longest ago.</p><div class="row wrap"><Btn kind="primary" href="/practice/exams"><Play />Practice exams</Btn><Btn href="/cases">All cases</Btn></div></div></section>}>{(c) => <section class="panel tr-c">
      <A href={`/cases/${c().id}`} class="tr-p" aria-label={`Read the case: ${c().title}`} onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); void open(`/cases/${c().id}`, e.currentTarget.querySelector('img')) }}><img src={caseThumb(c())} alt="" /></A>
      <div class="col gap3"><p class="small muted">{top && c().level !== 'Core' ? 'A hard one for today' : 'Your next case'}</p><h2 class="big">{c().title}</h2><p>{c().history}</p><p class="row wrap small muted"><span class="tag">{c().level}</span><span>{c().specialty}, {c().modality}, {c().minutes} minutes</span><Show when={c().pro}><ProTag /></Show></p><div class="row wrap"><Btn kind="primary" href={`/cases/${c().id}`}><Play />Read the case</Btn><Btn href="/practice/exams?mode=daily"><CalendarCheck />Five for today</Btn></div></div></section>}</Show>
    <div class="tr-2"><div class="col gap6"><section class="col"><h2>Your plan</h2><PlanList /></section><FromClass /><Recent /></div>
      <div class="col gap6">
        <Show when={top}><section class="col"><h2>Refreshers</h2><p class="small muted">{db.study.subs?.length ? 'The fields you chose, with what you have not read yet.' : 'Choose your fields in the plan, and only those stay here.'}</p><ul class="res-l"><For each={fields()}>{(f) => <li><A class="lrow" href={`/cases?part=${encodeURIComponent(f.s)}`}><span class="grow">{f.s}</span><span class="small faint num">{f.left ? `${f.left} of ${f.n} new` : `all ${f.n} read`}</span></A></li>}</For></ul></section>
          <section class="col"><h2>Study record</h2><p class="muted small">{read() ? `${read()} ${read() === 1 ? 'case' : 'cases'} read, on ${db.study.active.length} ${db.study.active.length === 1 ? 'day' : 'days'}.` : 'What you read and practise is listed there, with dates.'} You can take it with you as a file.</p><div class="row"><Btn sm href="/practice/record"><FileText />Open the record</Btn></div></section></Show>
        <section class="col"><h2>{top ? 'What to refresh' : 'What to practise'}</h2><Show when={q.data()?.n} fallback={<p class="muted small">Nothing measured yet. Call five films, and your weak findings appear here. <A class="link" href="/practice/exams?mode=read">Normal or not</A></p>}><ul class="stand"><For each={weak(q.data()!)}>{(x) => <li><A href="/practice/exams?tab=results" class="stand-i"><span class="grow trunc">{x.k}</span><span class="meter" style={{ '--p': x.ok / Math.max(1, x.n) }}><i /></span><span class="num small">{pc(x.ok, x.n)}%</span></A></li>}</For></ul><p class="small"><A class="link" href="/practice/exams?tab=results">All your results</A></p></Show></section>
        <Show when={!top}><section class="col"><h2>The body beside it</h2><p class="muted small">See where a finding lies: the 3D body and labelled scans open next to every case.</p><div class="row wrap"><Btn sm href="/atlas">3D body</Btn><Btn sm href="/scans">Labelled scans</Btn></div></section></Show></div></div>
  </div></main>
}
