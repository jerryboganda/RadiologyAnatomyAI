import { Hand, Pickaxe, Redo2, RotateCcw, Undo2 } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { loadVoxels, VoxelEngine } from '../engine/voxel'
import { api, scenario } from '../lib/api'
import { labelTitle, nameLabel } from '../lib/scans'
import { open, setContext, setTitle } from '../lib/ui'
import { visited } from '../lib/view'
import { Btn, Failed, Glide, IconBtn, Slider, Switch, toast } from '../ui/kit'

const LAYERS = [{ id: 1, label: 'Skin' }, { id: 2, label: 'Fat' }, { id: 3, label: 'Muscle' }, { id: 5, label: 'Air and lung' }, { id: 4, label: 'Bone' }]
export default function Voxel() {
  setTitle('Voxel lab'); setContext({ kind: 'page', title: 'Voxel lab' }); visited({ ref: 'voxel', title: 'Voxel lab', kind: 'Lab', href: '/voxel' })
  let host!: HTMLDivElement, tag!: HTMLDivElement, ac: AbortController | undefined
  const e = new VoxelEngine(), [ok, setOk] = createSignal(false), [err, setErr] = createSignal<Error>(), [tool, setTool] = createSignal<'dig' | 'look'>('dig'), [size, setSize] = createSignal(2), [off, setOff] = createSignal<number[]>([]), [cut, setCut] = createSignal(0), [gone, setGone] = createSignal<Record<number, number>>({}), [hist, setHist] = createSignal([0, 0])
  const title = (l: number) => (l < 10 ? { 1: 'Skin', 2: 'Fat', 3: 'Muscle and soft tissue', 4: 'Bone', 5: 'Air and lung' }[l]! : labelTitle(e.names[l] ?? ''))
  const load = async () => { ac?.abort(); const c = (ac = new AbortController()); setErr(undefined); setOk(false); try { if (e.failed) throw new Error(e.failed); await api.read('voxel', () => 0); const d = await loadVoxels(c.signal); if (c.signal.aborted) return; e.use(d.meta, d.data); setOk(true) } catch (x) { if (!c.signal.aborted) setErr(x as Error) } }
  onMount(() => {
    e.attach(host)
    e.onHover = (h, x, y) => { tag.classList.toggle('on', !!h); if (h) { tag.textContent = title(h.label); tag.style.transform = `translate(${x + 16}px, ${y + 14}px)` } }
    e.onDig = (m) => { setGone((g) => { const n = { ...g }; for (const [l, k] of m) { const v = (n[l] ?? 0) + k; if (v > 0) n[l] = v; else delete n[l] } return n }); queueMicrotask(() => setHist([e.undos, e.redos])) }
  })
  createEffect(on(() => scenario.version, () => void load()))
  const sync = () => setHist([e.undos, e.redos])
  const key = (v: KeyboardEvent) => { if ((v.target as HTMLElement).closest('input,dialog')) return; if ((v.ctrlKey || v.metaKey) && v.key.toLowerCase() === 'z') { v.preventDefault(); v.shiftKey ? e.redo() : e.undo(); sync() } }
  addEventListener('keydown', key); addEventListener('pointerup', sync); onCleanup(() => { removeEventListener('keydown', key); removeEventListener('pointerup', sync); ac?.abort(); e.destroy() })
  createEffect(() => { e.tool = tool(); e.size = size(); e.touch() })
  createEffect(on(off, (l) => { if (!ok()) return; const bones = Object.keys(e.names).map(Number).filter((n) => /rib|vertebra|sternum|sacrum|hip|femur|humerus|scapula|clavicula|costal|skull/.test(e.names[n]!)), mus = Object.keys(e.names).map(Number).filter((n) => /gluteus|autochthon|iliopsoas/.test(e.names[n]!)), lungs = Object.keys(e.names).map(Number).filter((n) => /lung/.test(e.names[n]!)); e.setHidden(new Set(l.flatMap((x) => (x === 4 ? [4, ...bones] : x === 3 ? [3, ...mus] : x === 5 ? [5, ...lungs] : [x])))) }, { defer: true }))
  const list = createMemo(() => Object.entries(gone()).map(([l, n]) => ({ l: +l, ml: (n * e.mm ** 3) / 1000 })).sort((a, b) => b.ml - a.ml)), sum = () => list().reduce((s, x) => s + x.ml, 0)
  const organs = () => list().filter((x) => x.l >= 10)
  const reset = () => { const g = gone(), c = cut(), h = off(); e.reset(); setGone({}); setCut(0); setOff([]); sync(); if (sum() || Object.keys(g).length || c || h.length) toast('The torso is whole again') }
  return <main class="scanv list vox"><section class="scanv-m"><div class="scanv-c vox-c" ref={host}>
      <div class="labels" aria-hidden="true"><div ref={tag} class="hov" /></div>
      <Show when={!ok() && !err()}><div class="scan-load vox-w" role="status"><span class="spin" />Stacking the blocks</div></Show><Show when={err()}><div class="scan-fail"><Failed mid what="The block body" error={err()} retry={() => void load()} /></div></Show></div>
    <footer class="scanv-f"><Glide soft label="Tool" value={tool()} onChange={setTool} items={[{ value: 'dig', label: 'Dig', icon: () => <Pickaxe /> }, { value: 'look', label: 'Turn', icon: () => <Hand /> }]} />
      <div class="row"><IconBtn label="Undo" keys="Ctrl Z" disabled={!hist()[0]} onClick={() => { e.undo(); sync() }}><Undo2 /></IconBtn><IconBtn label="Redo" keys="Ctrl Shift Z" disabled={!hist()[1]} onClick={() => { e.redo(); sync() }}><Redo2 /></IconBtn></div>
      <div class="row desk"><Btn sm kind="plain" onClick={() => e.face(0)}>Front</Btn><Btn sm kind="plain" onClick={() => e.face(Math.PI / 2)}>Side</Btn><Btn sm kind="plain" onClick={() => e.face(Math.PI)}>Back</Btn></div>
      <div class="row grow slice-r"><span class="tiny muted">Cut from the front</span><span class="grow"><Slider label="Cut from the front" min={0} max={44} step={1} value={cut()} text={`${(cut() * 0.5).toFixed(1)} centimetres`} onInput={(v) => { setCut(v); e.setCut(v) }} /></span></div></footer></section>
    <aside class="scanv-l vox-l" aria-label="Voxel lab controls"><div class="case-b">
      <div class="row between top"><div class="col gap1"><h1>Voxel lab</h1><p class="small muted">A real CT scan at 5 mm a block. Press to dig, drag the background to turn.</p></div><IconBtn label="Put everything back" onClick={reset}><RotateCcw /></IconBtn></div>
      <section class="col"><div class="row between"><span class="field-l">Size of the scoop</span><span class="num small muted">{size() * 10 + 5} mm</span></div><Slider label="Size of the scoop" min={0} max={6} step={1} value={size()} text={`${size() * 10 + 5} millimetres`} onInput={setSize} /></section>
      <section class="col"><h2>Peel a whole layer</h2><ul class="vox-p"><For each={LAYERS}>{(x) => <li class="row between"><span>{x.label}</span><Switch label={`Show ${x.label.toLowerCase()}`} on={!off().includes(x.id)} onChange={(v) => setOff((o) => (v ? o.filter((k) => k !== x.id) : [...o, x.id]))} /></li>}</For></ul></section>
      <section class="col"><div class="row between"><h2>What you removed</h2><span class="num small muted" aria-live="polite">{sum() >= 1000 ? `${(sum() / 1000).toFixed(2)} L` : `${Math.round(sum())} mL`}</span></div>
        <Show when={list().length} fallback={<p class="small muted">Nothing yet. Start on the belly and dig until you meet the liver.</p>}><ul class="vox-r"><For each={list().slice(0, 9)}>{(x) => <li><span class="grow trunc">{title(x.l)}</span><span class="num small faint">{x.ml < 10 ? x.ml.toFixed(1) : Math.round(x.ml)} mL</span></li>}</For></ul></Show>
        <Show when={organs()[0]}>{(o) => { const s = () => nameLabel(e.names[o().l] ?? '').slug; return <Show when={s()}><Btn sm onClick={() => void open(`/atlas?s=${s()}`, host)}>See the {title(o().l).toLowerCase()} in 3D</Btn></Show> }}</Show></section>
    </div></aside></main>
}
