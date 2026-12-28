import { A } from '@solidjs/router'
import { Check, ScanLine } from 'lucide-solid'
import { For, onMount, Show } from 'solid-js'
import { type Case, CASES } from '../content/cases'
import { api, useQuery } from '../lib/api'
import { db } from '../lib/db'
import { thumb } from '../lib/scans'
import { open, restoreScroll, setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Load, SkelRows } from '../ui/kit'

export default function Cases() {
  setTitle('Cases'); setContext({ kind: 'page', title: 'Radiology cases' })
  const q = useQuery(() => api.read('cases', () => CASES, [] as Case[]))
  onMount(() => requestAnimationFrame(restoreScroll))
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Cases</h1><p>Read the story, find the problem on the scan, then commit to a diagnosis before you see the answer.</p></header>
    <Load q={q} what="The cases" skeleton={<SkelRows n={4} h={150} />} empty={(l) => !l.length && <Empty icon={() => <ScanLine />} title="No cases yet" body="Cases appear here once a reviewer publishes them."><Btn href="/scans">Browse normal scans</Btn></Empty>}>{(l) => <ol class="cs"><For each={l()}>{(c) => <li><A href={`/cases/${c.id}`} class="cs-i" onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); void open(`/cases/${c.id}`, e.currentTarget.querySelector('img')) }}>
      <img src={thumb(c.scan, 'a')} alt="" loading="lazy" /><div class="col gap3"><h2>{c.title}</h2><p class="muted">{c.history}</p><div class="row wrap"><span class="tag">{c.level}</span><span class="small faint">{c.minutes} minutes</span><Show when={db.cases[c.id]}>{(r) => <span class="tag good"><Check />Scored {r().score}%</span>}</Show></div></div></A></li>}</For></ol>}</Load>
    <p class="small faint foot-n">The stories are fiction, written for teaching. The scans are real, anonymised and openly licensed, and belong to other people.</p>
  </div></main>
}
