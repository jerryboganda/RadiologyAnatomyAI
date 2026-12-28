import { A } from '@solidjs/router'
import { Upload } from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { regionLabel } from '../lib/body'
import { db } from '../lib/db'
import { SCANS, type ScanInfo, thumb } from '../lib/scans'
import { open, restoreScroll, setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Glide, Load, Skel } from '../ui/kit'
import { isPro, ProTag } from '../ui/pro'

const PL = ['a', 'c', 's'] as const, PN = { a: 'Axial', c: 'Coronal', s: 'Sagittal' }
function Film(p: { s: ScanInfo }) {
  const [v, setV] = createSignal<'a' | 'c' | 's'>(p.s.best)
  let img!: HTMLDivElement
  // the picture turns through the three planes as the pointer crosses it
  const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const r = img.getBoundingClientRect(); setV(PL[Math.min(2, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * 3)))]!) }
  return <li><A href={`/scans/${p.s.id}`} class="film" onPointerMove={move} onPointerLeave={() => setV(p.s.best)} onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); void open(`/scans/${p.s.id}`, img) }}>
    <div class="film-i" ref={img}><For each={PL}>{(k) => <img src={thumb(p.s.id, k)} alt="" loading="lazy" classList={{ on: v() === k }} />}</For><span class="film-p">{PN[v()]}</span></div>
    <div class="film-c"><div class="row"><b class="grow">{p.s.title}</b><Show when={p.s.pro}><ProTag /></Show></div><span class="small muted">{regionLabel(p.s.region)}, {p.s.count} labelled structures</span></div>
  </A></li>
}
export default function Scans() {
  setTitle('Scans'); setContext({ kind: 'page', title: 'Scan library' })
  const [mod, setMod] = createSignal<'all' | 'CT' | 'MR'>('all')
  const q = useQuery(() => api.read('scans', (d) => SCANS.filter((s) => d.role !== 'learner' || !d.hidden.includes(s.id)), [] as ScanInfo[]))
  const list = createMemo(() => (q.data() ?? []).filter((s) => mod() === 'all' || s.mod === mod()))
  onMount(() => requestAnimationFrame(restoreScroll))
  return <main class="page"><div class="wrap">
    <header class="head"><h1>Scans</h1><Glide label="Type of scan" value={mod()} onChange={setMod} items={[{ value: 'all', label: 'All' }, { value: 'CT', label: 'CT' }, { value: 'MR', label: 'MRI' }]} /><Show when={db.role === 'learner'}><Btn href="/my-scans"><Upload />My scans</Btn></Show><p>Real anonymised studies with every structure outlined. Move across a picture to see its other planes.</p></header>
    <Load q={q} what="The scan library" skeleton={<ul class="films"><For each={[1, 2, 3, 4, 5, 6]}>{() => <li><Skel h={250} r={16} /></li>}</For></ul>} empty={(d) => !d.length && <Empty icon={() => <Upload />} title="No scans here yet" body="The library is empty in this test state." />}>{() => <ul class="films"><For each={list()}>{(s) => <Film s={s} />}</For></ul>}</Load>
    <Show when={!isPro()}><p class="small muted foot-n">Three studies are part of Pro. <A class="link" href="/pricing">See what Pro adds</A></p></Show>
  </div></main>
}
