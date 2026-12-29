import { A } from '@solidjs/router'
import { CalendarCheck, FileImage, FileText, ListChecks, PersonStanding, Play, ScanLine, Shuffle, SlidersHorizontal, Timer } from 'lucide-solid'
import { createMemo, For, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { api, useQuery } from '../lib/api'
import { regionLabel } from '../lib/body'
import { clock } from '../lib/clock'
import { db, type Session } from '../lib/db'
import { MODES } from '../lib/exams'
import { pathOf } from '../lib/level'
import { addDays, iso, streak } from '../lib/plan'
import { mistakes } from '../lib/quiz'
import { setContext, setTitle } from '../lib/ui'
import { ago, Btn, Load, SkelRows } from '../ui/kit'
import { queueOf } from './Cards'

const DAY = 86_400_000, ICONS: Record<string, typeof Timer> = { daily: CalendarCheck, rapid: Timer, best: ListChecks, short: FileText }, EXAMS = MODES.filter((m) => m.id in ICONS)
export default function Practice() {
  setTitle('Practice'); setContext({ kind: 'page', title: 'Practice' })
  const q = useQuery(() => api.read('practice', (d) => d.sessions, [] as Session[]))
  const due = createMemo(() => queueOf(db.cards, clock()).length), miss = createMemo(() => mistakes(db.sessions)), past = createMemo(() => (q.data() ?? []).filter((s) => s.mode !== 'marked').slice(0, 6))
  // cards due on each of the next fourteen days
  const ahead = createMemo(() => { const t0 = new Date().setHours(0, 0, 0, 0), n = Array.from({ length: 14 }, () => 0); for (const c of db.cards) { if (!c.mem) { n[0]!++; continue } const k = Math.max(0, Math.floor((c.mem.due - t0) / DAY)); if (k < 14) n[k]!++ } return n }), top = () => Math.max(1, ...ahead())
  const weeks = createMemo(() => { const on = new Set(db.study.active), t = new Date(), off = (t.getDay() + 6) % 7; return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => { const k = (5 - w) * 7 + off - d, day = addDays(t, -k); return { k, day: iso(day), on: on.has(iso(day)), label: day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) } })) }), studied = () => weeks().flat().filter((d) => d.on && d.k >= 0).length
  const run = createMemo(() => streak(db.study.active, db.study.rest))
  const weak = createMemo(() => [...db.study.focus].sort((a, b) => db.study.mastery[a] - db.study.mastery[b])[0] ?? 'thorax')
  const WAYS = () => [
    { t: 'Find it on the body', s: `${regionLabel(weak())}, your weakest focus`, href: `/practice/run?region=${weak()}&n=12`, i: PersonStanding }, { t: 'Find it on a scan', s: 'Chest CT, 10 structures', href: '/practice/run?mode=scan&scan=thorax&n=10', i: ScanLine },
    { t: 'Name it on a plate', s: 'Femoral triangle, 11 landmarks', href: '/practice/run?mode=plate&plate=186-1&way=name', i: FileImage }, { t: 'Mix everything', s: '15 questions across your focus regions', href: '/practice/run?mode=mixed&n=15', i: Shuffle }]
  const reads = () => pathOf(db.me.stage) !== 'student', Exams = () => <section><div class="shelf-h"><h2>Practice exams</h2><A class="link small" href="/practice/exams">All of them</A></div><ul class="ways"><For each={EXAMS}>{(m) => <li><A href={`/practice/exams?mode=${m.id}`} class="way"><Dynamic component={ICONS[m.id]} /><span class="grow col" style={{ gap: 0 }}><b>{m.t}</b><span class="small muted">{m.s}</span></span></A></li>}</For></ul></section>
  return <main class="page"><div class="wrap mid prac">
    <header class="head"><h1>Practice</h1><Btn href="/practice/build"><SlidersHorizontal />Build your own</Btn></header>
    <section class="panel prac-c"><div class="col gap3"><Show when={db.cards.length} fallback={<><h2>No cards yet</h2><p class="muted">Press Add to cards on any structure, scan or plate. It comes back just before you would forget it.</p><div class="row"><Btn kind="primary" href="/atlas"><PersonStanding />Open the atlas</Btn></div></>}><div class="prac-n"><b class="num">{due()}</b><span>{due() === 1 ? 'card is' : 'cards are'} ready.<br />About {Math.max(1, Math.round(due() * 0.25))} {due() * 0.25 < 1.5 ? 'minute' : 'minutes'}.</span></div><div class="row wrap"><Btn kind="primary" href="/practice/cards" aria-disabled={!due()}><Play />Review now</Btn><Btn kind="plain" href="/practice/cards?all=1">All {db.cards.length} cards</Btn></div></Show></div>
      <Show when={db.cards.length}><figure class="ahead"><div class="ahead-b" role="img" aria-label={`Cards due over the next 14 days: ${ahead().join(', ')}`}><For each={ahead()}>{(v, i) => <span data-tip={`${i() ? addDays(new Date(), i()).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Today'}: ${v}`}><i style={{ '--p': v / top() }} classList={{ now: !i() }} /></span>}</For></div><figcaption class="tiny faint row between"><span>Today</span><span>Cards due over two weeks</span></figcaption></figure></Show></section>
    <Show when={reads()}><Exams /></Show>
    <section><h2 class="shelf">{reads() ? 'The anatomy behind it' : 'Test yourself'}</h2><ul class="ways"><For each={WAYS()}>{(w) => <li><A href={w.href} class="way"><w.i /><span class="grow col" style={{ gap: 0 }}><b>{w.t}</b><span class="small muted">{w.s}</span></span></A></li>}</For></ul></section>
    <Show when={!__PREVIEW__ && !reads()}><Exams /></Show>
    <div class="prac-2"><section><div class="shelf-h"><h2>What you keep missing</h2><Show when={miss().length > 5}><A class="link small" href="/practice/mistakes">All {miss().length}</A></Show></div>
        <Show when={miss().length} fallback={<p class="muted small">Nothing right now. Wrong answers collect here until you get them right.</p>}><ul class="res-l"><For each={miss().slice(0, 5)}>{(x) => <li><A href="/practice/mistakes" class="lrow"><span class="grow trunc">{x.answer}</span><span class="small faint trunc">not {x.given}</span></A></li>}</For></ul><Btn sm href="/practice/run?mode=mistakes" class="prac-b">Fix these now</Btn></Show></section>
      <section><div class="shelf-h"><h2>Last sessions</h2></div><Load q={q} what="Your sessions" skeleton={<SkelRows n={4} h={40} />} empty={(d) => !d.length && <p class="muted small">Your results collect here after the first session.</p>}>{() => <ul class="res-l"><For each={past()}>{(s) => <li><A href={`/practice/results/${s.id}`} class="lrow"><span class="grow trunc">{s.title}</span><span class="num small faint">{ago(s.at)}</span><b class="num prac-s">{Math.round((100 * s.correct) / Math.max(1, s.total))}%</b></A></li>}</For></ul>}</Load></section></div>
    <section class="prac-w"><div class="col gap1"><h2>{run() ? `${run()} ${run() === 1 ? 'day' : 'days'} in a row` : db.study.active.length ? 'Ready for a new run' : 'No study days yet'}</h2><p class="small muted">{studied()} of the last {weeks().flat().filter((d) => d.k >= 0).length} days had some study in them.</p></div><div class="wk" role="img" aria-label={`${studied()} study days in the last six weeks`}><For each={weeks()}>{(w) => <div><For each={w}>{(d) => <i classList={{ on: d.on, next: d.k < 0, now: d.k === 0 }} data-tip={d.k < 0 ? undefined : `${d.label}${d.on ? '' : ', rest'}`} />}</For></div>}</For></div></section>
  </div></main>
}
