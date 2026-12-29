import { A, useBeforeLeave, useSearchParams } from '@solidjs/router'
import { Search, X } from 'lucide-solid'
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { findGuides, GUIDES, type Kind, KINDS } from '../content/guides'
import { keepScroll, restoreScroll, setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Glide, IconBtn } from '../ui/kit'

const MANY: Record<Kind, string> = { 'Search order': 'Search orders', Differential: 'Differentials', 'Normal values': 'Normal values', 'Report template': 'Report templates', 'Scoring system': 'Scoring systems', 'Physics and safety': 'Physics and safety' }
export default function Guides() {
  setTitle('Reading guides'); setContext({ kind: 'page', title: 'Reading guides' })
  const [qs, setQs] = useSearchParams<{ q?: string; kind?: string }>(), [text, setText] = createSignal(qs.q ?? ''), kind = () => KINDS.find((k) => k === qs.kind) ?? 'all'
  let timer = 0; const type = (v: string) => { setText(v); clearTimeout(timer); timer = window.setTimeout(() => setQs({ q: v || undefined }, { replace: true }), 250) }
  // a page opened right after typing wins over the address of the search
  useBeforeLeave((e) => { if (new URL(String(e.to), location.href).pathname !== e.from.pathname) clearTimeout(timer) })
  onCleanup(() => clearTimeout(timer)); onMount(() => requestAnimationFrame(restoreScroll))
  const list = createMemo(() => (text().trim() ? findGuides(text()) : GUIDES).filter((g) => kind() === 'all' || g.kind === kind())), groups = createMemo(() => KINDS.map((k) => ({ k, l: list().filter((g) => g.kind === k) })).filter((x) => x.l.length))
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Reading guides</h1><p>What to look at, what it can be, what is still normal and how to write it down. Short pages for the time beside the picture.</p></header>
    <div class="lib-b"><label class="find grow"><Search /><input type="search" value={text()} onInput={(e) => type(e.currentTarget.value)} placeholder="Nodule, spleen, BI-RADS, window" aria-label="Search the guides" /><Show when={text()}><IconBtn sm label="Clear search" onClick={() => type('')}><X /></IconBtn></Show></label></div>
    <Glide scroll label="Kind of guide" value={kind()} onChange={(v) => setQs({ kind: v === 'all' ? undefined : v })} items={[{ value: 'all' as const, label: 'All' }, ...KINDS.map((k) => ({ value: k, label: MANY[k] }))]} />
    <Show when={groups().length} fallback={<Empty icon={() => <Search />} title={`Nothing matches "${text()}"`} body="Try one word, or another kind."><Btn onClick={() => { setText(''); setQs({ q: undefined, kind: undefined }) }}>Show all guides</Btn></Empty>}><div class="gds"><For each={groups()}>{(g) => <section><h2>{MANY[g.k]}</h2><ul class="res-l"><For each={g.l}>{(x) => <li><A class="lrow" href={`/guides/${x.id}`} onClick={keepScroll}><span class="col" style={{ gap: 0 }}><b>{x.title}</b><span class="small muted">{x.is}</span></span></A></li>}</For></ul></section>}</For></div></Show>
  </div></main>
}
