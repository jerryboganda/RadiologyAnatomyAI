import { A, useSearchParams } from '@solidjs/router'
import { Check, ScanLine, Search } from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { normal } from '../lib/body'
import { type CaseRow, cases, caseThumb } from '../lib/cases'
import { db } from '../lib/db'
import { pathOf } from '../lib/level'
import { caseOrder } from '../lib/plan'
import { open, restoreScroll, setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Load, SkelRows } from '../ui/kit'
import { ProTag } from '../ui/pro'

// kept while the app is open, so that coming back from a case shows the same list
const [text, setText] = createSignal(''), [kind, setKind] = createSignal(''), [part, setPart] = createSignal(''), [level, setLevel] = createSignal(''), [left, setLeft] = createSignal(false)
const Pick = (p: { label: string; all: string; value: string; on: (v: string) => void; list: string[] }) => <select class="input cs-p" aria-label={p.label} value={p.value} onChange={(e) => p.on(e.currentTarget.value)}><option value="">{p.all}</option><For each={p.list}>{(x) => <option value={x}>{x}</option>}</For></select>
export default function Cases() {
  setTitle('Cases'); setContext({ kind: 'page', title: 'Radiology cases' })
  const [qs] = useSearchParams<{ part?: string }>(); if (qs.part && cases().some((c) => c.specialty === qs.part)) { setText(''); setKind(''); setLevel(''); setLeft(false); setPart(qs.part) }
  // somebody who reads pictures gets the new ones of their own fields first; the order holds while the list is open
  const line = pathOf(db.me.stage) === 'student' ? undefined : new Map([...caseOrder(cases().filter((c) => !db.cases[c.id]), db.me.stage, db.study.subs ?? []), ...cases().filter((c) => db.cases[c.id])].map((c, i) => [c.id, i])), rows = () => (line ? [...cases()].sort((a, b) => (line.get(a.id) ?? 1e6) - (line.get(b.id) ?? 1e6)) : cases())
  const q = useQuery(() => api.read('cases', () => cases(), [] as CaseRow[])), of = (k: 'modality' | 'specialty') => [...new Set(cases().map((c) => c[k]))].sort()
  const list = createMemo(() => { const s = normal(text()); return rows().filter((c) => (!kind() || c.modality === kind()) && (!part() || c.specialty === part()) && (!level() || c.level === level()) && (!left() || !db.cases[c.id]) && (!s || normal(`${c.title} ${c.history} ${c.modality} ${c.specialty}`).includes(s))) })
  const clear = () => { setText(''); setKind(''); setPart(''); setLevel(''); setLeft(false) }
  onMount(() => requestAnimationFrame(restoreScroll))
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Cases</h1><p>Read the story, find the problem on the scan, then commit to a diagnosis before you see the answer.</p></header>
    <Load q={q} what="The cases" skeleton={<SkelRows n={4} h={150} />} empty={(l) => (!l.length || !cases().length) && <Empty icon={() => <ScanLine />} title="No cases yet" body="Cases appear here once a reviewer publishes them."><Btn href="/scans">Browse normal scans</Btn></Empty>}>{() => <>
      <Show when={cases().length > 8}><div class="lib-b"><label class="find grow"><Search /><input type="search" value={text()} onInput={(e) => setText(e.currentTarget.value)} placeholder="Search the stories" aria-label="Search the cases" /></label><Pick label="Kind of picture" all="All pictures" value={kind()} on={setKind} list={of('modality')} /><Pick label="Part of radiology" all="All parts" value={part()} on={setPart} list={of('specialty')} /><Pick label="Level" all="All levels" value={level()} on={setLevel} list={['Core', 'Advanced', 'Expert']} /><label class="check small"><input type="checkbox" checked={left()} onChange={() => setLeft(!left())} /><span>Only new ones</span></label></div></Show>
      <Show when={list().length} fallback={<Empty icon={() => <Search />} title="No case fits" body="Try fewer filters."><Btn onClick={clear}>Show all cases</Btn></Empty>}><ol class="cs"><For each={list()}>{(c) => <li><A href={`/cases/${c.id}`} class="cs-i" onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); void open(`/cases/${c.id}`, e.currentTarget.querySelector('img')) }}>
        <img src={caseThumb(c)} alt="" loading="lazy" /><div class="col gap3"><h2>{c.title}</h2><p class="muted">{c.history}</p><div class="row wrap"><span class="tag">{c.level}</span><span class="small faint">{c.modality}, {c.minutes} minutes</span><Show when={c.pro}><ProTag /></Show><Show when={!__PREVIEW__ && !c.seal}><span class="tag">Not checked yet</span></Show><Show when={db.cases[c.id]}>{(r) => <span class="tag good"><Check />Scored {r().score}%</span>}</Show></div></div></A></li>}</For></ol></Show></>}</Load>
    <p class="small faint foot-n">The stories are fiction, written for teaching. The scans are real, anonymised and openly licensed, and belong to other people.</p>
  </div></main>
}
