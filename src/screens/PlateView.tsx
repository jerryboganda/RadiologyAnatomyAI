import { A, useParams } from '@solidjs/router'
import { ArrowLeftRight, ChevronLeft, Eye, EyeOff, Flag, Layers2, List, ListChecks, Maximize, MessageCircle, PersonStanding, Search, Target, X, ZoomIn, ZoomOut } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { loadPlates, type Plate } from '../content/plates'
import { entryFor } from '../content/structures'
import { api, useQuery } from '../lib/api'
import { bodyReady, byName, loadBody, regionLabel } from '../lib/body'
import { db, newId } from '../lib/db'
import { askTutor, open, setContext, setTitle } from '../lib/ui'
import { visited } from '../lib/view'
import { Checked } from '../ui/checked'
import { attempt, Btn, Empty, Glide, IconBtn, Load } from '../ui/kit'
import { type PlateApi, type PlateMode, PlateStage } from '../ui/platestage'
import { reviews } from '../ui/pro'
import { report } from '../ui/report'

const HOW: Record<PlateMode, string> = { flat: '', tilt: 'Move across the picture. Each step shows it from the other eye.', side: 'Look through the screen until the two pictures join into one.', red: 'Needs red and cyan glasses, red on the left eye.' }
export default function PlateView() {
  const par = useParams<{ id: string }>(), small = innerWidth < 900
  const q = useQuery(async () => { const l = await loadPlates(); return api.read('plate', () => l.find((x) => x.id === par.id) ?? null, null as Plate | null) }, () => par.id)
  const [sel, setSel] = createSignal(-1), [mode, setMode] = createSignal<PlateMode>('flat'), [names, setNames] = createSignal<'all' | 'none'>('all'), [known, setKnown] = createSignal<number[]>([]), [list, setList] = createSignal(!small), [swap, setSwap] = createSignal(false)
  let stage!: HTMLDivElement, ctl: PlateApi | undefined
  void loadBody().catch(() => {})
  createEffect(on(q.data, (p) => { if (!p) return; setTitle(p.title); visited({ ref: p.id, title: p.title, kind: 'Plate', href: `/plates/${p.id}` }) }))
  createEffect(on(() => par.id, () => { setSel(-1); setKnown([]) }))
  const pin = createMemo(() => q.data()?.pins[sel()]), topic = createMemo(() => { const n = pin()?.n; if (!n || !bodyReady()) return undefined; return byName(n) ?? byName(n.replace(/,? (right|left)$/i, '')) })
  createEffect(() => { const p = q.data(); if (p) setContext({ kind: 'plate', title: p.title, ref: p.id, detail: pin()?.n }) })
  const pick = (i: number) => { setSel(i); if (i >= 0) ctl?.to(i) }
  const inCards = () => db.cards.some((c) => c.kind === 'plate' && c.ref === par.id && c.label === sel())
  const card = () => { const p = q.data()!, i = sel(), old = db.cards.find((c) => c.kind === 'plate' && c.ref === p.id && c.label === i), copy = old && { ...old }, id = copy?.id ?? newId('c'); void attempt(() => api.optimistic('card', (d) => { if (copy) d.cards = d.cards.filter((c) => c.id !== id); else d.cards.push({ id, kind: 'plate', ref: p.id, label: i, front: p.title, back: p.pins[i]!.n, region: p.region, added: Date.now() }) }, (d) => { if (copy) d.cards.push(copy); else d.cards = d.cards.filter((c) => c.id !== id) })) }
  const hidden = () => names() === 'none' && !known().includes(sel())
  const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input,textarea,dialog')) return; const n = q.data()?.pins.length ?? 0; if (!n) return; if (e.key === 'n') setNames((v) => (v === 'all' ? 'none' : 'all')); else if (e.key === '[' || e.key === ']') pick((sel() + (e.key === ']' ? 1 : n - 1) + (sel() < 0 && e.key === '[' ? 1 : 0)) % n) }
  onMount(() => { addEventListener('keydown', key); onCleanup(() => removeEventListener('keydown', key)) })
  return <main class="scanv plv" classList={{ list: list() && !!q.data()?.pins.length }}>
    <header class="scanv-h"><A href="/plates" class="icon-btn" aria-label="All plates"><ChevronLeft /></A><div class="grow col" style={{ gap: 0 }}><h1 class="trunc">{q.data()?.title ?? 'Plate'}</h1><Show when={q.data()}>{(p) => <Show when={!__PREVIEW__ && p().pins.length} fallback={<span class="small muted">{regionLabel(p().region)}</span>}><Checked id={`plate-${p().id}`} none="Landmarks placed by AI, not checked yet" quiet /></Show>}</Show></div>
      <Show when={!small}><Glide soft label="Depth" value={mode()} onChange={setMode} items={[{ value: 'flat', label: 'Flat' }, { value: 'tilt', label: 'Tilt' }, { value: 'side', label: 'Two eyes' }, { value: 'red', label: 'Red and cyan' }]} /></Show>
      <Show when={reviews() && q.data()}><Btn sm href={`/review/plate-${par.id}`}><ListChecks />Check</Btn></Show>
      <Show when={q.data()?.pins.length}><IconBtn label="Names list" on={list()} onClick={() => setList(!list())}><List /></IconBtn></Show></header>
    <section class="scanv-m"><div ref={stage} class="scanv-c" style={{ 'view-transition-name': 'hero' }}>
      <Load mid q={q} what="This plate" skeleton={<div class="pl"><div class="scan-load" role="status"><span class="small">Loading the plate</span></div></div>} empty={(d) => !d && <Empty mid icon={() => <Search />} title="No plate at this address" body="It may have been withdrawn for correction."><Btn href="/plates">All plates</Btn></Empty>}>{(d) => <PlateStage plate={d()!} pins={d()!.pins} mode={mode()} swap={swap()} names={names() === 'all' ? (mode() === 'red' ? 'sel' : 'all') : known().includes(sel()) ? 'sel' : 'none'} sel={sel()} onSel={pick} api={(a) => (ctl = a)} />}</Load>
      <Show when={HOW[mode()]}><p class="pl-how" role="status">{HOW[mode()]}</p></Show></div>
      <footer class="scanv-f"><div class="row tools-in"><Show when={mode() !== 'side'} fallback={<Btn sm onClick={() => setSwap(!swap())}><ArrowLeftRight />{swap() ? 'Swapped for crossed eyes' : 'Swap for crossed eyes'}</Btn>}><IconBtn label="Zoom in" keys="+" onClick={() => ctl?.zoomBy(1.5)}><ZoomIn /></IconBtn><IconBtn label="Zoom out" keys="-" onClick={() => ctl?.zoomBy(1 / 1.5)}><ZoomOut /></IconBtn><IconBtn label="Fit the whole plate" keys="0" onClick={() => ctl?.fit()}><Maximize /></IconBtn></Show><Show when={!__PREVIEW__ && q.data()}>{(d) => <IconBtn label="Report a mistake" onClick={() => report(`plate-${par.id}`, d().title)}><Flag /></IconBtn>}</Show>
        <Show when={q.data()?.pins.length}><span class="sep" /><Btn sm onClick={() => { setNames(names() === 'all' ? 'none' : 'all'); setKnown([]); setSel(-1) }}>{names() === 'all' ? <EyeOff /> : <Eye />}{names() === 'all' ? 'Hide names' : 'Show names'}</Btn></Show></div>
        <Show when={small}><Glide soft scroll label="Depth" value={mode()} onChange={setMode} items={[{ value: 'flat', label: 'Flat' }, { value: 'tilt', label: 'Tilt' }, { value: 'side', label: 'Two eyes' }, { value: 'red', label: 'Red and cyan' }]} /></Show>
        <Show when={q.data() && !q.data()!.pins.length}><span class="small muted">Names for this plate are still being checked.</span></Show>
        <Show when={names() === 'none' && q.data()?.pins.length}><span class="small muted num">{known().length} of {q.data()!.pins.length} uncovered</span></Show></footer></section>
    <aside class="scanv-l" aria-label="Names on this plate" inert={!list() && !pin()}>
      <Show when={pin()}>{(x) => <section class="scan-sel"><div class="row top"><div class="grow col gap1"><h2>{hidden() ? 'What is this?' : x().n}</h2><Show when={!hidden() && topic()?.latin && topic()!.latin.toLowerCase() !== x().n.toLowerCase()}><span class="latin">{topic()!.latin}</span></Show></div><IconBtn sm label="Clear selection" onClick={() => setSel(-1)}><X /></IconBtn></div>
        <Show when={!hidden()} fallback={<div class="row"><Btn sm kind="primary" onClick={() => setKnown([...known(), sel()])}><Eye />Show the name</Btn></div>}>
          <Show when={entryFor(topic()?.slug ?? '')}>{(e) => <p class="small">{e().is}</p>}</Show>
          <div class="row wrap"><Show when={topic()}>{(t) => <Btn sm kind="primary" onClick={() => void open(`/atlas?s=${t().slug}`, stage)}><PersonStanding />See in 3D</Btn>}</Show><Btn sm aria-pressed={inCards()} onClick={card}><Layers2 />{inCards() ? 'In your cards' : 'Add to cards'}</Btn><Btn sm onClick={() => askTutor(`What does the ${x().n.toLowerCase()} do?`)}><MessageCircle />Ask</Btn></div></Show></section>}</Show>
      <div class="scan-list"><Show when={small}><div class="row between"><h2>Names</h2><IconBtn label="Close" onClick={() => { setList(false); setSel(-1) }}><X /></IconBtn></div></Show>
        <ul class="scan-ul"><For each={q.data()?.pins}>{(x, i) => <li class="sl"><button type="button" class="lrow" aria-current={sel() === i()} onClick={() => { pick(i()); if (small) setList(false) }}><span class="num small faint pl-k">{i() + 1}</span><span class="grow">{names() === 'none' && !known().includes(i()) ? <span class="faint">Hidden</span> : x.n}</span></button></li>}</For></ul></div>
      <Show when={q.data()?.pins.length}><div class="scan-foot"><Btn sm wide href={`/practice/run?mode=plate&plate=${par.id}`}><Target />Test me on this plate</Btn><p class="tiny faint">Photograph from the Bassett collection, Stanford University. Dots and names were placed for Strata.</p></div></Show>
    </aside>
  </main>
}
