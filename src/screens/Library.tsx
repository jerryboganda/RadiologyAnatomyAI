import { A, useBeforeLeave, useSearchParams } from '@solidjs/router'
import { BookOpen, Search, X } from 'lucide-solid'
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { ENTRIES, entryFor } from '../content/structures'
import { api, useQuery } from '../lib/api'
import { loadBody, type Region, REGIONS, regionLabel, searchTopics, SYS_LABEL, SYSTEMS, type Topic, topicList, topics } from '../lib/body'
import { keepScroll, restoreScroll, setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Glide, IconBtn, Load, Menu, SkelRows } from '../ui/kit'

const ROW = 52
/** Several thousand rows; only the ones on screen exist. The page itself scrolls. */
function Rows(p: { list: Topic[]; titles: boolean }) {
  let el!: HTMLUListElement
  const [win, setWin] = createSignal<readonly [number, number]>([0, 30])
  const see = () => { const top = -el.getBoundingClientRect().top, a = Math.max(0, Math.floor(top / ROW) - 8), b = Math.ceil((top + innerHeight) / ROW) + 8; const w = win(); if (w[0] !== a || w[1] !== b) setWin([a, b]) }
  onMount(() => { see(); addEventListener('scroll', see, { passive: true }); addEventListener('resize', see); onCleanup(() => { removeEventListener('scroll', see); removeEventListener('resize', see) }) })
  const shown = createMemo(() => p.list.slice(win()[0], win()[1]))
  return <ul ref={el} class="lib-l" style={{ height: `${p.list.length * ROW}px`, 'padding-top': `${Math.min(win()[0], p.list.length) * ROW}px` }}><For each={shown()}>{(t) => <li><A href={`/library/${t.slug}`} class="lib-r" onClick={keepScroll}><span class="swatch" style={{ '--sw': `var(${SYSTEMS.find((s) => s.sys.includes(t.sys))?.token ?? '--ink-3'})` }} /><b class="trunc">{(p.titles && entryFor(t.slug)?.title) || t.name}</b><span class="latin trunc desk">{t.latin.toLowerCase() !== t.name.toLowerCase() ? t.latin : ''}</span><span class="small faint lib-s">{SYS_LABEL[t.sys]}</span><span class="small faint lib-g desk">{regionLabel(t.reg)}</span></A></li>}</For></ul>
}
export default function Library() {
  setTitle('Library'); setContext({ kind: 'page', title: 'Structure library' })
  const [qs, setQs] = useSearchParams<{ q?: string; region?: string; system?: string; all?: string }>()
  const q = useQuery(async () => { await loadBody(); return api.read('library', () => topicList.slice(), [] as Topic[]) })
  const [text, setText] = createSignal(qs.q ?? ''), region = (): Region | 'all' => (qs.region as Region | undefined) ?? 'all', system = () => qs.system || 'all', every = () => qs.all === '1' || !!text().trim()
  const written = createMemo(() => { if (!q.data()) return new Set<string>(); return new Set(ENTRIES.flatMap((e) => (topics.has(e.id) ? [e.id] : e.parts.slice(0, 1)))) })
  const list = createMemo(() => {
    const all = q.data() ?? [], s = system() === 'all' ? null : new Set(SYSTEMS.find((x) => x.id === system())?.sys)
    const base = text().trim() ? searchTopics(text(), 400) : every() ? all : all.filter((t) => written().has(t.slug))
    return base.filter((t) => (region() === 'all' || t.reg === region()) && (!s || s.has(t.sys)))
  })
  let timer = 0
  const type = (v: string) => { setText(v); clearTimeout(timer); timer = window.setTimeout(() => setQs({ q: v || undefined }, { replace: true }), 250) }
  // a page opened right after typing wins over the address of the search
  useBeforeLeave((e) => { if (new URL(String(e.to), location.href).pathname !== e.from.pathname) clearTimeout(timer) })
  onCleanup(() => clearTimeout(timer)); onMount(() => { const go = () => requestAnimationFrame(restoreScroll); q.data() ? go() : void loadBody().then(() => setTimeout(go, 60), () => {}) })
  const clear = () => { setText(''); setQs({ q: undefined, region: undefined, system: undefined }) }
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Library</h1><p>Every structure in the body model. The ones we have written about come first.</p></header>
    <div class="lib-b"><label class="find grow"><Search /><input type="search" value={text()} onInput={(e) => type(e.currentTarget.value)} placeholder="Name, Latin name or part of one" aria-label="Search the library" /><Show when={text()}><IconBtn sm label="Clear search" onClick={() => type('')}><X /></IconBtn></Show></label>
      <Menu label="System" trigger={(t) => <Btn {...(t as object)}>{SYSTEMS.find((s) => s.id === system())?.label ?? 'Any system'}</Btn>} items={() => [{ label: 'Any system', checked: system() === 'all', on: () => setQs({ system: undefined }) }, 'line', ...SYSTEMS.map((s) => ({ label: s.label, checked: system() === s.id, on: () => setQs({ system: s.id }) }))]} />
      <Glide soft label="Which entries" value={every() ? 'all' : 'written'} onChange={(v) => { if (v === 'written') type(''); setQs({ all: v === 'all' ? '1' : undefined }) }} items={[{ value: 'written', label: 'With an entry' }, { value: 'all', label: 'Everything' }]} /></div>
    <Glide scroll label="Region" value={region()} onChange={(v) => setQs({ region: v === 'all' ? undefined : v })} items={[{ value: 'all' as const, label: 'Whole body' }, ...REGIONS.map((r) => ({ value: r.id, label: r.label }))]} />
    <Load q={q} what="The library" skeleton={<div style={{ 'margin-top': '20px' }}><SkelRows n={9} h={40} /></div>} empty={(d) => !d.length && <Empty icon={() => <BookOpen />} title="The library is empty" body="Structures appear here once the body model is published." />}>{() => <>
      <p class="small faint num lib-c" aria-live="polite">{list().length.toLocaleString('en-GB')} {list().length === 1 ? 'structure' : 'structures'}</p>
      <Show when={list().length} fallback={<Empty icon={() => <Search />} title={text() ? `Nothing matches "${text()}"` : 'Nothing here'} body="Try the Latin name, fewer letters, or another region."><Btn onClick={clear}>Clear the filters</Btn></Empty>}><Rows list={list()} titles={!every()} /></Show></>}</Load>
  </div></main>
}
