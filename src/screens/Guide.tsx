import { A, useParams } from '@solidjs/router'
import { ChevronLeft, MessageCircle, Search } from 'lucide-solid'
import { createEffect, createMemo, For, Show } from 'solid-js'
import { type Guide as G, guide, GUIDES } from '../content/guides'
import { cases } from '../lib/cases'
import { sourcesOf } from '../lib/checked'
import { askTutor, setContext, setTitle } from '../lib/ui'
import { visited } from '../lib/view'
import { Checked, Cites } from '../ui/checked'
import { Btn, Empty } from '../ui/kit'

const Rows = (p: { rows: string[][] }) => <div class="tbl-wrap" tabIndex={0} role="group" aria-label="Table"><table class="tbl"><thead><tr><For each={p.rows[0]}>{(c) => <th scope="col">{c || <span class="vh">What</span>}</th>}</For></tr></thead><tbody><For each={p.rows.slice(1)}>{(r) => <tr><For each={r}>{(c, i) => (i() ? <td>{c}</td> : <th scope="row">{c}</th>)}</For></tr>}</For></tbody></table></div>
function Body(p: { g: G }) {
  const g = p.g, id = `guide-${g.id}`, n = cases().filter((c) => c.specialty === g.see).length, more = GUIDES.filter((x) => x.see && x.see === g.see && x.id !== g.id)
  setTitle(g.title); setContext({ kind: 'page', title: g.title, ref: id }); visited({ ref: id, title: g.title, kind: g.kind, href: `/guides/${g.id}` })
  const src = () => { const seen = new Set<string>(); return [...sourcesOf(id), ...g.src].filter((c) => !seen.has(c.url ?? c.text) && seen.add(c.url ?? c.text)) }
  return <>
    <header class="gd-h"><div class="row"><A href="/guides" class="icon-btn" aria-label="Back to the guides" style={{ 'margin-left': '-8px' }}><ChevronLeft /></A><A class="small muted" href={`/guides?kind=${encodeURIComponent(g.kind)}`}>{g.kind}</A></div><h1>{g.title}</h1><p class="lead">{g.is}</p>
      <div class="row wrap"><Show when={n}><Btn kind="primary" href={`/cases?part=${encodeURIComponent(g.see)}`}>Practise on {n} {n === 1 ? 'case' : 'cases'}</Btn></Show><Btn onClick={() => askTutor(`Explain: ${g.title}`)}><MessageCircle />Ask</Btn></div></header>
    <For each={g.parts}>{(s) => <section class="gd-s"><Show when={s.h}><h2>{s.h}</h2></Show><For each={s.body}>{(b) => ('list' in b ? <ul class="gd-l"><For each={b.list}>{(t) => <li>{t}</li>}</For></ul> : <Rows rows={b.rows} />)}</For></section>}</For>
    <section class="gd-s"><p class="small muted">For learning only. Your department's own rules come first.</p><Cites list={src()} /><Checked id={id} title={g.title} /></section>
    <Show when={more.length}><section class="gd-s"><h2>Goes with it</h2><div class="chips" style={{ 'margin-top': 0 }}><For each={more}>{(x) => <A class="chip" href={`/guides/${x.id}`}>{x.title}</A>}</For></div></section></Show>
  </>
}
export default function Guide() {
  const par = useParams<{ id: string }>(), g = createMemo(() => guide(par.id)); createEffect(() => { void par.id; scrollTo(0, 0) })
  return <main class="page"><div class="wrap narrow gd"><Show when={g()} keyed fallback={<Empty icon={() => <Search />} title="No guide at this address" body="It may have been renamed. Look for it in the list."><Btn href="/guides">All guides</Btn></Empty>}>{(x) => <Body g={x} />}</Show></div></main>
}
