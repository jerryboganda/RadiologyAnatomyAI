import { A } from '@solidjs/router'
import { Check, CircleCheckBig, RotateCcw } from 'lucide-solid'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { type Region, regionLabel } from '../lib/body'
import { db, type Session } from '../lib/db'
import { mistakes, refOf } from '../lib/quiz'
import { setContext, setTitle } from '../lib/ui'
import { ago, attempt, Btn, Empty, Glide, IconBtn, Load, SkelRows, toast } from '../ui/kit'

export default function Mistakes() {
  setTitle('Mistakes'); setContext({ kind: 'page', title: 'Mistakes' })
  const q = useQuery(() => api.read('mistakes', (d) => mistakes(d.sessions), [] as ReturnType<typeof mistakes>)), [reg, setReg] = createSignal<'all' | Region>('all')
  const all = createMemo(() => mistakes(db.sessions)), list = createMemo(() => all().filter((x) => reg() === 'all' || x.region === reg())), regs = createMemo(() => [...new Set(all().map((x) => x.region))])
  // marking one as known writes a right answer, which is what clears it everywhere
  const know = (x: ReturnType<typeof mistakes>[number]) => { const id = `k${Date.now()}`, s: Session = { id, at: Date.now(), mode: 'marked', title: `Marked as known: ${x.answer}`, total: 1, correct: 1, seconds: 0, items: [{ ...x, ok: true, given: 'Marked as known' }] }; void attempt(() => api.optimistic('known', (d) => { d.sessions.unshift(s) }, (d) => { d.sessions = d.sessions.filter((k) => k.id !== id) }), false); toast(`${x.answer} cleared`, { act: 'Undo', on: () => void attempt(() => api.commit('known', (d) => { d.sessions = d.sessions.filter((k) => k.id !== id) })) }) }
  return <main class="page"><div class="wrap narrow">
    <header class="head"><h1>What you keep missing</h1><Btn kind="primary" href={`/practice/run?mode=mistakes${reg() === 'all' ? '' : `&region=${reg()}`}`} aria-disabled={!list().length}><RotateCcw />Practise {list().length || 'these'}</Btn><p>Something leaves this list as soon as you get it right.</p></header>
    <Show when={regs().length > 1}><Glide scroll label="Region" value={reg()} onChange={setReg} items={[{ value: 'all', label: 'All', count: all().length }, ...regs().map((r) => ({ value: r, label: regionLabel(r), count: all().filter((x) => x.region === r).length }))]} /></Show>
    <Load q={q} what="Your mistakes" skeleton={<SkelRows n={6} h={52} />} empty={(d) => (!d.length || !all().length) && <Empty icon={() => <CircleCheckBig />} title="Nothing to fix" body="You have since answered everything you once missed."><Btn kind="primary" href="/practice/build">Build a session</Btn></Empty>}>{() => <ul class="res-l" style={{ 'margin-top': '14px' }}><For each={list()}>{(x) => <li class="row"><A href={refOf(x.ref).href} class="lrow grow"><span class="grow col" style={{ gap: 0 }}><b>{x.answer}</b><span class="small muted">{/^(Skipped|Out of time)$/.test(x.given) ? `Last time: ${x.given.toLowerCase()}` : `Mixed up with ${x.given}`}</span></span><span class="small faint desk">{regionLabel(x.region)}</span><span class="small faint num when">{x.times > 1 ? `${x.times} times` : ago(x.at)}</span></A><IconBtn label={`I know ${x.answer} now`} onClick={() => know(x)}><Check /></IconBtn></li>}</For></ul>}</Load>
  </div></main>
}
