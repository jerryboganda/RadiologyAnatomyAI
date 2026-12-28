import { A, useSearchParams } from '@solidjs/router'
import { Layers2, Search, Trash2, Undo2, X } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch, untrack } from 'solid-js'
import { loadPlates, type Plate, plates } from '../content/plates'
import { entryFor, partsOf } from '../content/structures'
import { atlas } from '../engine/atlas'
import type { ScanEngine } from '../engine/scan'
import { api, useQuery } from '../lib/api'
import { bodyReady, loadBody, normal, regionLabel, topics } from '../lib/body'
import { cases } from '../lib/cases'
import { clock } from '../lib/clock'
import { type Card, db } from '../lib/db'
import type { FilmMeta } from '../lib/film'
import { type Grade, nextLabel, review } from '../lib/srs'
import { iso } from '../lib/plan'
import { PRESETS } from '../lib/scans'
import { go, setContext, setTitle } from '../lib/ui'
import { idsOf, setView, useStage } from '../lib/view'
import { attempt, Btn, Empty, Glide, IconBtn, Load, SkelRows, toast } from '../ui/kit'
import { PlateStage } from '../ui/platestage'
import { FilmHost, ScanHost } from '../ui/scanhost'

const GRADES: { g: Grade; t: string }[] = [{ g: 1, t: 'Forgot' }, { g: 2, t: 'Hard' }, { g: 3, t: 'Good' }, { g: 4, t: 'Easy' }]
/** Due cards first, oldest first, then up to ten new ones. */
export const queueOf = (cards: Card[], now: number) => [...cards.filter((c) => c.mem && c.mem.due <= now).sort((a, b) => a.mem!.due - b.mem!.due), ...cards.filter((c) => !c.mem).slice(0, 10)]

function Review(p: { first: string[] }) {
  useStage('full')
  const [ids, setIds] = createSignal(p.first), [open, setOpen] = createSignal(false), [hist, setHist] = createSignal<{ card: Card; ids: string[]; g: Grade }[]>([]), [tally, setTally] = createSignal([0, 0, 0, 0]), start = p.first.length
  const card = createMemo(() => db.cards.find((c) => c.id === ids()[0])), kind = createMemo(() => card()?.kind)
  const slug = () => card()?.ref ?? ''
  createEffect(on([card, bodyReady, open], ([c, ok, o]) => untrack(() => {
    if (!c || !ok || (c.kind !== 'structure' && c.kind !== 'fact')) return
    const t = topics.get(c.ref), a = atlas(), s = innerWidth < 900; a.onPick = a.onHover = undefined; a.locked = false; a.setInsets({ l: s ? 0 : 110, r: s ? 0 : 20, t: 90, b: s ? 330 : 250 })
    if (!t) { setView({ peel: 2 }); a.frame([], { pad: 1.2 }); return }
    // a fact keeps its picture back until the answer is showing, because the picture would give it away
    const parts = [...new Set(partsOf(c.ref).concat(t).flatMap((x) => idsOf(x, false)))], show = c.kind === 'structure' || o
    setView({ selected: show ? parts : [], xray: true, systems: { genital: false } }); if (show) a.frame(parts, { pad: 1.5, min: 0.115 }); else a.frame([], { pad: 1.2 }); a.setSpin(0.12)
  })))
  onCleanup(() => { if (bodyReady()) atlas().setSpin(0) })
  const plate = createMemo(() => (kind() === 'plate' ? (plates().find((x) => x.id === card()!.ref) as Plate | undefined) : undefined)), scanId = createMemo(() => (kind() === 'scan' ? card()!.ref : ''))
  // a card from a case shows the pictures of that case again; its outline stays away, because the card asks for it
  const from = createMemo(() => (kind() === 'case' ? cases().find((x) => x.id === card()!.ref) : undefined)), [film, setFilm] = createSignal<{ id: string; meta: FilmMeta }>()
  createEffect(on(() => from()?.media, (id) => { setFilm(undefined); if (id) void attempt(async () => { const meta = await api.cases.about(id); if (from()?.media === id) setFilm({ id, meta }) }, false) }))
  let scan: ScanEngine | undefined
  const showScan = () => { if (scan?.data && kind() === 'scan') { scan.names = open() ? 'selected' : 'off'; scan.goLabel(card()!.label!); scan.touch() } }
  createEffect(on([card, open], showScan, { defer: true })); void loadPlates().catch(() => {})
  const rate = (g: Grade) => {
    const c = card(); if (!c || !open()) return
    const old = { ...c, mem: c.mem && { ...c.mem } }, was = ids(), mem = review(c.mem, g, clock()), today = iso(new Date())
    setHist([...hist(), { card: old, ids: was, g }]); setTally((t) => t.map((v, i) => v + (i === g - 1 ? 1 : 0))); setOpen(false)
    setIds(g === 1 ? [...was.slice(1, 4), c.id, ...was.slice(4)] : was.slice(1))
    void attempt(() => api.optimistic('review', (d) => { const x = d.cards.find((k) => k.id === c.id); if (x) x.mem = mem; if (!d.study.active.includes(today)) d.study.active.unshift(today); if (ids().length === 0) for (const t of d.study.days.find((k) => k.date === today)?.tasks ?? []) if (t.kind === 'review') t.done = true }, (d) => { const x = d.cards.find((k) => k.id === c.id); if (x) x.mem = old.mem }), false)
  }
  const back = () => { const h = hist().at(-1); if (!h) return; setHist(hist().slice(0, -1)); setTally((t) => t.map((v, i) => v - (i === h.g - 1 ? 1 : 0))); setIds(h.ids); setOpen(true); void attempt(() => api.commit('review', (d) => { const x = d.cards.find((k) => k.id === h.card.id); if (x) x.mem = h.card.mem }), false) }
  const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input,textarea,dialog')) return; if (e.key === ' ' || e.key === 'Enter') { if ((e.target as HTMLElement).closest('button,a') && e.key === 'Enter') return; e.preventDefault(); if (!open()) setOpen(true); else rate(3) } else if (/^[1-4]$/.test(e.key)) rate(+e.key as Grade); else if (e.key === 'z') back() }
  onMount(() => addEventListener('keydown', key)); onCleanup(() => removeEventListener('keydown', key))
  const n = () => hist().filter((h) => h.g > 1).length
  return <main class="page over run" classList={{ flat: kind() === 'scan' || kind() === 'plate' || !!from() }}>
    <Show when={kind() === 'scan' || kind() === 'plate' || from()}><div class="run-s"><Switch><Match when={from()?.scan} keyed>{(id) => <ScanHost id={id} onReady={(e) => { const m = e.data!.meta, w = PRESETS[m.mod][0]!; e.win = { c: w.c, w: w.w }; e.layout = 'axial'; e.names = 'off'; e.hidden = new Set(m.labels.map((l) => l.l)); e.palette(); e.touch() }} />}</Match><Match when={film()} keyed>{(x) => <FilmHost id={x.id} meta={x.meta} onReady={() => {}} />}</Match><Match when={scanId()}>{(id) => <ScanHost id={id()} onReady={(e) => { scan = e; e.layout = 'axial'; showScan() }} />}</Match><Match when={plate()} keyed>{(x) => <PlateStage plate={x} pins={x.pins.filter((_, i) => i === card()!.label)} names={open() ? 'sel' : 'none'} sel={0} onSel={() => {}} />}</Match></Switch></div></Show>
    <Show when={card()} fallback={<section class="run-end panel" role="status"><h1>{start ? 'All caught up' : 'Nothing is due'}</h1><p class="muted">{start ? `You went through ${n()} ${n() === 1 ? 'card' : 'cards'}. ${tally()[0] ? `${tally()[0]} came back a second time.` : 'You remembered every one.'}` : 'Cards come back just before you would forget them.'}</p><div class="row wrap"><Btn kind="primary" href="/">Back to today</Btn><Btn href="/practice/cards?all=1">See all cards</Btn><Show when={hist().length}><Btn kind="plain" onClick={back}><Undo2 />Undo last</Btn></Show></div></section>}>{(c) => <>
      <header class="run-h panel slim"><div class="row"><IconBtn label="Leave review" onClick={() => go('/practice')}><X /></IconBtn><span class="meter grow" style={{ '--p': start ? Math.min(1, (start - ids().length) / start) : 1 }}><i /></span><span class="num small muted">{ids().length} left</span><IconBtn label="Undo last grade" keys="Z" disabled={!hist().length} onClick={back}><Undo2 /></IconBtn></div></header>
      <section class="run-c panel" classList={{ open: open() }}><Show when={c()} keyed>{(x) => <div class="flip-q"><h1 class="run-q" classList={{ long: x.kind === 'case' }}>{x.kind === 'plate' ? 'What is marked on this plate?' : x.kind === 'scan' ? 'What is marked on this scan?' : x.front}</h1></div>}</Show>
        <Show when={open()} fallback={<Btn kind="primary" wide onClick={() => setOpen(true)}>Show the answer</Btn>}><div class="flip-a"><h2 classList={{ long: kind() === 'case' }}>{c().back}</h2><Show when={c().kind !== 'fact' && c().kind !== 'case' && entryFor(slug())}>{(e) => <p class="small muted">{e().is}</p>}</Show><Show when={from()}>{(x) => <p class="small"><A class="link" href={`/cases/${x().id}`}>Read the case again</A></p>}</Show></div>
          <div class="grades" role="group" aria-label="How well did you remember?"><For each={GRADES}>{(x) => <button type="button" class={`grade g${x.g}`} onClick={() => rate(x.g)}><b>{x.t}</b><span class="tiny num">{nextLabel(c().mem, x.g, clock())}</span></button>}</For></div></Show></section></>}</Show>
  </main>
}
function All() {
  const [text, setText] = createSignal(''), [sort, setSort] = createSignal<'due' | 'name'>('due'), q = useQuery(() => api.read('cards', (d) => d.cards, [] as Card[]))
  const list = createMemo(() => db.cards.filter((c) => !text() || normal(`${c.front} ${c.back}`).includes(normal(text()))).sort((a, b) => (sort() === 'name' ? a.back.localeCompare(b.back) : (a.mem?.due ?? 9e15) - (b.mem?.due ?? 9e15))))
  const when = (c: Card) => { if (!c.mem) return 'New'; const d = Math.ceil((c.mem.due - clock()) / 86_400_000); return d <= 0 ? 'Due now' : d === 1 ? 'Tomorrow' : `In ${d} days` }
  const drop = (c: Card) => { const copy = { ...c }; void attempt(() => api.optimistic('card', (d) => { d.cards = d.cards.filter((x) => x.id !== copy.id) }, (d) => { d.cards.push(copy) }), false); toast(`${copy.back} deleted`, { act: 'Undo', on: () => void attempt(() => api.commit('card', (d) => { if (!d.cards.some((x) => x.id === copy.id)) d.cards.push(copy) })) }) }
  return <main class="page"><div class="wrap narrow"><header class="head"><h1>Your cards</h1><Btn kind="primary" href="/practice/cards" aria-disabled={!queueOf(db.cards, clock()).length}><Layers2 />Review {queueOf(db.cards, clock()).length}</Btn></header>
    <div class="lib-b"><label class="find grow"><Search /><input type="search" value={text()} onInput={(e) => setText(e.currentTarget.value)} placeholder="Search your cards" aria-label="Search your cards" /></label><Glide soft label="Order" value={sort()} onChange={setSort} items={[{ value: 'due', label: 'Next due' }, { value: 'name', label: 'Name' }]} /></div>
    <Load q={q} what="Your cards" skeleton={<SkelRows n={7} h={52} />} empty={(d) => (!d.length || !db.cards.length) && <Empty icon={() => <Layers2 />} title="No cards yet" body="Add one from any structure, scan or plate. It takes one press."><Btn kind="primary" href="/atlas">Open the atlas</Btn></Empty>}>{() => <Show when={list().length} fallback={<Empty icon={() => <Search />} title={`No card matches "${text()}"`} body="Try fewer letters."><Btn onClick={() => setText('')}>Clear the search</Btn></Empty>}><ul class="res-l"><For each={list()}>{(c) => <li class="row"><A href={c.kind === 'scan' ? `/scans/${c.ref}?l=${c.label}` : c.kind === 'plate' ? `/plates/${c.ref}` : c.kind === 'case' ? `/cases/${c.ref}` : `/library/${c.ref}`} class="lrow grow"><span class="grow col" style={{ gap: 0 }}><b>{c.back}</b><span class="small muted">{c.front}</span></span><span class="small faint desk">{regionLabel(c.region)}</span><span class="small num when" classList={{ faint: when(c) !== 'Due now' }}>{when(c)}</span></A><IconBtn label={`Delete ${c.back}`} onClick={() => drop(c)}><Trash2 /></IconBtn></li>}</For></ul></Show>}</Load>
  </div></main>
}
export default function Cards() {
  const [qs] = useSearchParams<{ all?: string }>(); setTitle('Cards'); setContext({ kind: 'page', title: 'Card review' })
  const q = useQuery(async () => { await loadBody(); return api.read('queue', (d) => queueOf(d.cards, clock()).map((c) => c.id), [] as string[]) })
  return <Show when={!qs.all} fallback={<All />}><Load page q={q} what="Your cards" skeleton={<main class="page"><div class="run-w" role="status"><span class="spin" />Getting your cards</div></main>}>{(d) => <Show when={d()} keyed>{(ids) => <Review first={ids} />}</Show>}</Load></Show>
}
