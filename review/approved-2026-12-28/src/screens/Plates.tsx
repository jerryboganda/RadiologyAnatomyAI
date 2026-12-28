import { A } from '@solidjs/router'
import { FileImage } from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { loadPlates, type Plate, plateSrc } from '../content/plates'
import { api, useQuery } from '../lib/api'
import { type Region, REGIONS } from '../lib/body'
import { open, restoreScroll, setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Glide, Load, Skel } from '../ui/kit'

export function PlateCard(p: { plate: Plate }) {
  let img!: HTMLDivElement
  const to = () => `/plates/${p.plate.id}`
  return <A href={to()} class="plc" onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); void open(to(), img) }}>
    <div class="plc-i" ref={img} style={{ 'aspect-ratio': `${p.plate.w} / ${p.plate.h}` }}><img src={plateSrc(p.plate.id, 't')} alt="" loading="lazy" width={p.plate.w} height={p.plate.h} /><For each={p.plate.pins}>{(q, i) => <i style={{ left: `${q.x}%`, top: `${q.y}%`, 'transition-delay': `${i() * 9}ms` }} />}</For></div>
    <b>{p.plate.title}</b>
  </A>
}
export default function Plates() {
  setTitle('Plates'); setContext({ kind: 'page', title: 'Dissection plates' })
  const [reg, setReg] = createSignal<'all' | Region>('all')
  const q = useQuery(async () => { const l = await loadPlates(); return api.read('plates', () => l, [] as Plate[]) })
  const list = createMemo(() => (q.data() ?? []).filter((p) => reg() === 'all' || p.region === reg()))
  const items = createMemo(() => [{ value: 'all' as const, label: 'All' }, ...REGIONS.filter((r) => (q.data() ?? []).some((p) => p.region === r.id)).map((r) => ({ value: r.id, label: r.label }))])
  onMount(() => requestAnimationFrame(restoreScroll))
  return <main class="page"><div class="wrap">
    <header class="head"><h1>Dissection plates</h1><p>Real dissections, photographed with one camera for each eye, so every plate can be seen in depth. From the Bassett collection at Stanford.</p></header>
    <Glide scroll label="Region" value={reg()} onChange={setReg} items={items()} />
    <Load q={q} what="The plates" skeleton={<div class="wall"><For each={[260, 210, 320, 240, 290, 220]}>{(h) => <div class="plc"><Skel h={h} r={18} /></div>}</For></div>} empty={(l) => !l.length && <Empty icon={() => <FileImage />} title="No plates yet" body="Plates appear here once a reviewer publishes them."><Btn href="/learn">Back to Learn</Btn></Empty>}>{() => <div class="wall"><For each={list()}>{(p) => <PlateCard plate={p} />}</For></div>}</Load>
    <Show when={q.data()?.some((p) => !p.pins.length)}><p class="small faint foot-n">Plates without dots are waiting for their names to be checked.</p></Show>
  </div></main>
}
