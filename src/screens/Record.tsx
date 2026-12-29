/** A list of what somebody read and practised, to keep or to hand on. It is their own record and nothing more. */
import { FileDown, FileText, Printer } from 'lucide-solid'
import { createMemo, For, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { cases } from '../lib/cases'
import { db } from '../lib/db'
import { modeOf } from '../lib/exams'
import { iso } from '../lib/plan'
import { csv, download } from '../lib/teach'
import { setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Load, SkelRows } from '../ui/kit'

type Line = { at: number; what: string; about: string; score: number | null; secs: number }
const time = (s: number) => (s >= 60 ? `${Math.round(s / 60)} min` : s ? 'under 1 min' : '')
export default function Record_() {
  setTitle('Study record'); setContext({ kind: 'page', title: 'Study record' })
  const q = useQuery(() => (__PREVIEW__ ? Promise.resolve([]) : api.exams.list().then((d) => d.list)))
  const all = createMemo<Line[]>(() => [
    ...Object.entries(db.cases).map(([id, r]) => { const c = cases().find((x) => x.id === id); return { at: r.at, what: `Case: ${c?.title ?? id}`, about: c ? `${c.specialty}, ${c.modality}` : '', score: r.score, secs: 0 } }),
    ...(q.data() ?? []).filter((x) => x.ended).map((x) => ({ at: x.ended!, what: `${modeOf(x.mode).t}, ${x.of} ${modeOf(x.mode).unit[x.of === 1 ? 0 : 1]}`, about: x.mode === 'oral' ? 'Judged by yourself' : 'Marked by the server', score: x.total, secs: x.secs ?? 0 })),
    ...db.sessions.filter((s) => s.total).map((s) => ({ at: s.at, what: s.title, about: 'Anatomy practice', score: Math.round((100 * s.correct) / s.total), secs: s.seconds })),
  ].sort((a, b) => b.at - a.at))
  const months = createMemo(() => { const m = new Map<string, Line[]>(); for (const l of all()) { const k = new Date(l.at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); m.set(k, [...(m.get(k) ?? []), l]) } return [...m] })
  const save = () => download(`strata-record-${iso(new Date())}.csv`, csv([['Date', 'What', 'About', 'Result %', 'Minutes'], ...all().map((l) => [iso(new Date(l.at)), l.what, l.about, l.score ?? '', l.secs ? Math.max(1, Math.round(l.secs / 60)) : ''])]))
  return <main class="page"><div class="wrap mid rec"><header class="head"><h1>Study record</h1><p>What {db.me.name} read and practised in Strata. It is a personal list. It is not accredited, and it gives no CPD or CME points.</p></header>
    <Load q={q} what="Your record" skeleton={<SkelRows n={8} h={44} />} empty={() => !all().length && <Empty icon={() => <FileText />} title="Nothing here yet" body="Cases, practice exams and anatomy practice appear here once you finish them."><Btn kind="primary" href="/cases">Read a case</Btn></Empty>}>{() => <>
      <div class="row wrap rec-a"><Btn onClick={save}><FileDown />Download as a table</Btn><Btn onClick={() => print()}><Printer />Print</Btn><span class="small muted num">{all().length} {all().length === 1 ? 'entry' : 'entries'}, {db.study.active.length} study {db.study.active.length === 1 ? 'day' : 'days'}</span></div>
      <For each={months()}>{([m, l]) => <section class="res-s"><h2>{m}</h2><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Day</th><th>What</th><th>About</th><th class="r">Time</th><th class="r">Result</th></tr></thead><tbody><For each={l}>{(x) => <tr><td class="num">{new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</td><td>{x.what}</td><td class="muted">{x.about}</td><td class="r num muted">{time(x.secs)}</td><td class="r num">{x.score === null ? '' : `${x.score}%`}</td></tr>}</For></tbody></table></div></section>}</For>
      <Show when={all().some((l) => !l.secs)}><p class="tiny faint">Reading time of a single case is not measured, so it is left empty.</p></Show></>}</Load></div></main>
}
