import { A, useParams, useSearchParams } from '@solidjs/router'
import { Info, Box, Camera, ChevronLeft, Contrast, Crosshair, Ellipsis, Eye, EyeOff, Flag, Grid2x2, Hand, Layers2, Link2, List, ListChecks, MessageCircle, Palette, PersonStanding, RotateCcw, Ruler, Search, Square, Tag, Target, Trash2, Undo2, X, ZoomIn, ZoomOut } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { entryFor } from '../content/structures'
import { AX, type Pane, type Plane, type ScanEngine, type ScanLabel, type Tool } from '../engine/scan'
import { api } from '../lib/api'
import { loadBody, normal } from '../lib/body'
import { db, newId } from '../lib/db'
import { isBackdrop, labelColour, labelTitle, inAtlas, nameLabel, PRESETS, scanInfo, SLABS, thumb } from '../lib/scans'
import { measures, told } from '../lib/film'
import { askTutor, open, setContext, setTitle } from '../lib/ui'
import { visited } from '../lib/view'
import { Checked } from '../ui/checked'
import { attempt, Btn, Empty, Glide, IconBtn, Menu, Slider, Switch, toast } from '../ui/kit'
import { ProGate, reviews } from '../ui/pro'
import { report } from '../ui/report'
import { ScanHost } from '../ui/scanhost'

const css = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`
const PLANES: { value: Pane | 'quad'; label: string; icon: () => any }[] = [{ value: 'quad', label: 'All planes', icon: () => <Grid2x2 /> }, { value: 'axial', label: 'Axial', icon: () => <Square /> }, { value: 'coronal', label: 'Coronal', icon: () => <Square /> }, { value: 'sagittal', label: 'Sagittal', icon: () => <Square /> }, { value: 'volume', label: '3D', icon: () => <Box /> }]

export default function ScanView() {
  const par = useParams<{ id: string }>(), [qs, setQs] = useSearchParams<{ l?: string }>()
  const sid = () => par.id, info = createMemo(() => scanInfo(sid()))
  const title = () => info()?.title ?? 'Scan'
  setTitle(title())
  const small = innerWidth < 900
  let e: ScanEngine | undefined, read!: HTMLSpanElement, hov!: HTMLDivElement, frameEl!: HTMLElement
  const [st, set] = createStore({ ready: false, tool: 'browse' as Tool, layout: (small ? info()?.best === 's' ? 'sagittal' : 'axial' : 'quad') as Pane | 'quad', names: 'selected' as ScanEngine['names'], colours: false, vol: 'organs' as ScanEngine['volMode'], cut: false, preset: '', sel: 0, hid: [] as number[], q: '', list: !small, plane: 'axial' as Plane, at: 0, max: 1, swipe: 1, marks: 0, two: false, slab: SLABS[0]!.label, said: '' })
  const [labels, setLabels] = createSignal<(ScanLabel & { title: string })[]>([])
  const cur = createMemo(() => labels().find((l) => l.l === st.sel)), named = createMemo(() => (cur() ? { ...nameLabel(cur()!.n), slug: inAtlas(cur()!.n, sid()) } : undefined))
  void loadBody().catch(() => {})

  const readout = () => {
    if (!e?.data) return
    const v = e.valueAt(e.cur), l = e.labelAt(e.cur), m = e.data.meta, w = AX[st.plane].w
    read.textContent = `${m.mod === 'CT' ? `${v} HU` : `Signal ${v}`}${l ? `, ${e.title(l)}` : ''}`
    set({ at: Math.round(e.cur[w]), max: m.dim[w] - 1 })
  }
  const pick = (l: number, fly = false) => { if (!e) return; if (fly && l) e.goLabel(l); else { e.sel = l; e.touch() } set('sel', l); set('hid', [...e.hidden]); setQs({ l: l || undefined }, { replace: true }) }
  const ready = (x: ScanEngine) => {
    e = x
    const m = x.data!.meta
    for (const l of m.labels) if (isBackdrop(l.n)) x.hidden.add(l.l)
    x.palette()
    setLabels(m.labels.map((l) => ({ ...l, title: labelTitle(l.n) })).sort((a, b) => a.title.localeCompare(b.title)))
    const pr = PRESETS[m.mod].find((p) => p.label === info()?.preset) ?? PRESETS[m.mod][0]!
    x.win = { c: pr.c, w: pr.w }; x.layout = st.layout; x.names = st.names; x.volMode = st.vol; x.tool = st.tool
    set({ ready: true, preset: pr.label, two: !!x.data!.vol2, slab: SLABS[0]!.label, hid: [...x.hidden], plane: st.layout === 'quad' || st.layout === 'volume' ? 'axial' : (st.layout as Plane) })
    x.onCursor = readout
    x.onTap = (t) => { set('plane', t.plane); pick(t.label); if (small && t.label) set('list', false) }
    x.onHover = (l, px, py) => { hov.classList.toggle('on', l > 0 && l !== st.sel); if (l) { hov.textContent = x.title(l); hov.style.transform = `translate(${px + 14}px, ${py + 16}px)` } }
    x.onWindow = () => set('preset', '')
    x.onMarks = () => set({ marks: x.marks.length, said: told(x) })
    const want = +(qs.l ?? 0)
    if (want) pick(want, true); else { const big = m.labels.filter((l) => !isBackdrop(l.n))[0]; if (big && par.id.startsWith('case')) x.go(big.c, true) }
    x.touch(); readout()
    visited({ ref: par.id, title: title(), kind: 'Scan', href: `/scans/${par.id}` })
  }
  // the tutor and the back button change the address while the viewer is open
  const upd = (f: (x: ScanEngine) => void) => { if (e) { f(e); e.touch() } }
  createEffect(on(() => st.tool, (t) => upd((x) => { x.tool = t; x.drop() }), { defer: true })); createEffect(on(() => st.layout, (t) => { upd((x) => { x.layout = t; x.reset() }); if (t !== 'quad' && t !== 'volume') { set('plane', t); readout() } }, { defer: true }))
  createEffect(on(() => st.names, (t) => upd((x) => { x.names = t }), { defer: true })); createEffect(on(() => st.colours, (t) => e?.setColours(t ? 1 : 0), { defer: true })); createEffect(on(() => [st.vol, st.cut] as const, ([v, c]) => upd((x) => { x.volMode = v; x.cut = c }), { defer: true })); createEffect(on(() => st.swipe, (v) => upd((x) => { x.swipe = v }), { defer: true }))
  createEffect(on(() => qs.l, (l) => { if (st.ready && l && +l !== st.sel) pick(+l, true) }, { defer: true }))
  createEffect(() => setContext({ kind: 'scan', title: cur() ? `${cur()!.title} on ${title()}` : title(), ref: named()?.slug, detail: sid() }))
  const wipe = (keep: 0 | 1) => { upd((x) => { x.marks = keep ? x.marks.slice(0, -1) : [] }); set('marks', e?.marks.length ?? 0) }
  const preset = (l: string) => upd((x) => { const p = PRESETS[x.data!.meta.mod].find((k) => k.label === l)!; x.win = { c: p.c, w: p.w }; set('preset', l) })
  const eye = (l: number) => { if (!e) return; e.hidden.has(l) ? e.hidden.delete(l) : e.hidden.add(l); if (e.sel === l && e.hidden.has(l)) pick(0); e.palette(); e.touch(); set('hid', [...e.hidden]) }
  const shown = createMemo(() => { const q = normal(st.q); return labels().filter((l) => !q || normal(l.title).includes(q)) })
  const others = () => cur() !== undefined && st.hid.length >= labels().length - 1
  const only = () => { if (!e || !st.sel) return; if (others()) { e.hidden.clear(); for (const l of labels()) if (isBackdrop(l.n)) e.hidden.add(l.l) } else { e.hidden = new Set(labels().map((l) => l.l)); e.hidden.delete(st.sel) } e.palette(); e.touch(); set('hid', [...e.hidden]) }
  const inCards = () => db.cards.some((c) => c.kind === 'scan' && c.ref === sid() && c.label === st.sel)
  const card = () => { const l = cur()!, id = newId('c'), had = inCards(); void attempt(() => api.optimistic('card', (d) => { if (had) d.cards = d.cards.filter((c) => !(c.kind === 'scan' && c.ref === sid() && c.label === l.l)); else d.cards.push({ id, kind: 'scan', ref: sid(), label: l.l, front: `Name the outlined structure on this ${info()?.mod === 'MR' ? 'MRI' : 'CT'}`, back: l.title, region: info()?.region ?? 'abdomen', added: Date.now() }) }, (d) => { d.cards = d.cards.filter((c) => c.id !== id) })) }
  const shoot = () => { if (!e) return; const c = document.createElement('canvas'), x = e; x.touch(); requestAnimationFrame(() => requestAnimationFrame(() => { c.width = x.canvas.width; c.height = x.canvas.height; const g = c.getContext('2d')!; g.drawImage(x.canvas, 0, 0); g.drawImage(x.over, 0, 0); c.toBlob((b) => { if (!b) return; const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = `strata-${sid()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000) }) })) }
  onMount(() => {
    const key = (k: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((k.target as HTMLElement).tagName) || document.querySelector('dialog[open]') || k.ctrlKey || k.metaKey) return
      const n = k.shiftKey ? 5 : 1
      if (k.key === 'ArrowUp' || k.key === 'PageUp') { k.preventDefault(); e?.slice(st.plane, k.key === 'PageUp' ? 10 : n) } else if (k.key === 'ArrowDown' || k.key === 'PageDown') { k.preventDefault(); e?.slice(st.plane, k.key === 'PageDown' ? -10 : -n) }
      else if (k.key === 'c') set('colours', !st.colours); else if (k.key === 'n') set('names', st.names === 'all' ? 'off' : st.names === 'off' ? 'selected' : 'all'); else if (k.key === 'l') set('list', !st.list); else if (k.key === 'Escape' && st.sel) pick(0)
      else if ('12345'.includes(k.key)) set('layout', PLANES[+k.key - 1]!.value); else if (k.key === 'w') set('tool', st.tool === 'window' ? 'browse' : 'window'); else if (k.key === 'm') set('tool', st.tool === 'length' ? 'browse' : 'length'); else if (k.key === 'a') set('tool', st.tool === 'angle' ? 'browse' : 'angle'); else if (k.key === 'o') set('tool', st.tool === 'area' ? 'browse' : 'area')
    }
    addEventListener('keydown', key); onCleanup(() => removeEventListener('keydown', key))
  })
  return <Show when={db.role !== 'learner' || !db.hidden.includes(sid())} fallback={<main class="page"><div class="wrap narrow"><Empty icon={() => <Info />} title="This scan is being checked" body="It will be back when the review is finished. Your cards and notes from it are safe."><Btn href="/scans">Other scans</Btn></Empty></div></main>}><ProGate need={info()?.pro} title={title()} img={info() && thumb(info()!.id)} other={{ label: 'Open a free scan', href: '/scans/thorax' }}>
    <Show when={info()} fallback={<main class="page"><div class="wrap narrow"><Empty icon={() => <Search />} title="No scan at this address" body="It may have been removed, or the link is incomplete."><Btn href="/scans">All scans</Btn></Empty></div></main>}>
      <main class="scanv" classList={{ list: st.list }} ref={frameEl}>
        <header class="scanv-h"><A href="/scans" class="icon-btn" aria-label="Back to the list"><ChevronLeft /></A><div class="grow"><h1 class="trunc">{title()}</h1><p class="tiny muted trunc">{info()!.seq}</p></div>
          <div class="desk"><Glide soft iconOnly={innerWidth < 1280} label="Layout" value={st.layout} onChange={(v) => set('layout', v)} items={PLANES} /></div><IconBtn label="Structures" keys="L" on={st.list} onClick={() => set('list', !st.list)}><List /></IconBtn></header>
        <section class="scanv-m" aria-label="Scan">
          <div class="scanv-c" style={{ 'view-transition-name': 'hero' }}><ScanHost id={sid()} onReady={ready}><div class="labels" aria-hidden="true"><div ref={hov} class="hov" /></div></ScanHost></div>
          <footer class="scanv-f">
            <div class="row tools-in" role="toolbar" aria-label="Scan tools">
              <IconBtn label="Browse" on={st.tool === 'browse'} onClick={() => set('tool', 'browse')}><Crosshair /></IconBtn><IconBtn label="Brightness and contrast" keys="W" on={st.tool === 'window'} onClick={() => set('tool', 'window')}><Contrast /></IconBtn><IconBtn label="Move" on={st.tool === 'pan'} onClick={() => set('tool', 'pan')}><Hand /></IconBtn><Menu label="Measure" trigger={(t) => <IconBtn {...t} label="Measure" on={measures(st.tool)}><Ruler /></IconBtn>} items={() => [...([['length', 'Length', 'M'], ['angle', 'Angle', 'A'], ['area', 'Area', 'O']] as const).map(([t, label, hint]) => ({ label, hint, checked: st.tool === t, on: () => set('tool', t) })), 'line', { label: 'Remove the last one', icon: () => <Undo2 />, disabled: !st.marks, on: () => wipe(1) }, { label: 'Remove all', icon: () => <Trash2 />, disabled: !st.marks, on: () => wipe(0) }]} /><span class="sep" />
              <IconBtn class="desk" label="Zoom in" onClick={() => e?.zoomBy(1.3)}><ZoomIn /></IconBtn><IconBtn class="desk" label="Zoom out" onClick={() => e?.zoomBy(1 / 1.3)}><ZoomOut /></IconBtn><IconBtn label="Fit to screen" onClick={() => e?.reset()}><RotateCcw /></IconBtn><span class="sep" />
              <IconBtn label="Colour every structure" keys="C" on={st.colours} onClick={() => set('colours', !st.colours)}><Palette /></IconBtn>
              <Menu label="Names" trigger={(t) => <IconBtn {...t} label="Names on the image" keys="N"><Tag /></IconBtn>} items={() => (['off', 'selected', 'all'] as const).map((n) => ({ label: { off: 'No names', selected: 'Only the selected one', all: 'All names' }[n], checked: st.names === n, on: () => set('names', n) }))} />
              <Menu label="Window" trigger={(t) => <Btn sm {...(t as object)}>{st.preset || 'Custom window'}</Btn>} items={() => PRESETS[info()?.mod ?? 'CT'].map((p) => ({ label: p.label, checked: st.preset === p.label, on: () => preset(p.label) }))} />
              <Show when={st.layout !== 'volume'}><Menu label="Thickness" trigger={(t) => <Btn sm {...(t as object)}>{st.slab}</Btn>} items={() => SLABS.map((s) => ({ label: s.label, checked: st.slab === s.label, on: () => { set('slab', s.label); upd((x) => { x.slab = s.slab }) } }))} /></Show>
              <Menu label="More" trigger={(t) => <IconBtn {...t} label="More"><Ellipsis /></IconBtn>} items={() => [
                ...(small ? [...PLANES.map((p) => ({ label: p.label, icon: p.icon, checked: st.layout === p.value, on: () => set('layout', p.value) })), 'line' as const] : []),
                { label: '3D from the outlines', checked: st.vol === 'organs', on: () => set('vol', 'organs') }, { label: '3D from the raw scan', checked: st.vol === 'tissue', on: () => set('vol', 'tissue') }, { label: 'Cut the 3D at this slice', checked: st.cut, on: () => set('cut', !st.cut) }, 'line',
                ...(__PREVIEW__ ? [] : [{ label: 'Report a mistake', icon: () => <Flag />, on: () => report(`scan-${sid()}`, title()) }]), { label: 'Download as picture', icon: () => <Camera />, on: shoot }, { label: 'Copy a link', icon: () => <Link2 />, on: () => void navigator.clipboard.writeText(location.href).then(() => toast('Link copied'), () => toast('This browser blocked the clipboard.', { bad: true })) },
              ]} />
            </div>
            <Show when={st.layout !== 'volume'}><div class="row grow slice-r"><span class="tiny muted">{{ axial: 'Axial', coronal: 'Coronal', sagittal: 'Sagittal' }[st.plane]}</span><span class="grow"><Slider label={`${st.plane} slice`} min={0} max={st.max} step={1} value={st.at} onInput={(v) => e?.setSlice(st.plane, v)} /></span><span class="num tiny slice-n">{st.at + 1} of {st.max + 1}</span></div></Show>
            <Show when={st.two}><div class="row swipe-r"><span class="tiny muted">T2</span><Slider label="Slide between T1 and T2" min={0} max={1} value={st.swipe} onInput={(v) => set('swipe', v)} /><span class="tiny muted">T1</span></div></Show>
            <span ref={read} class="num small readout trunc" aria-live="off" /><span class="vh" role="status">{st.said}</span>
          </footer>
        </section>
        <aside class="scanv-l" aria-label="Structures" inert={!st.list && !cur()}>
          <Show when={cur()}>{(c) => <section class="scan-sel"><div class="row top"><span class="swatch lg" style={{ '--sw': css(labelColour(c().n)) }} /><div class="grow col gap1"><h2>{c().title}</h2><span class="small muted num">{c().ml >= 10 ? Math.round(c().ml).toLocaleString('en-GB') : c().ml.toFixed(1)} mL in this person</span></div><IconBtn sm label="Clear selection" onClick={() => pick(0)}><X /></IconBtn></div>
            <Show when={entryFor(named()?.slug ?? '')}>{(x) => <p class="small">{x().scan ?? x().is}</p>}</Show><Show when={info()}><Checked id={`labels-${sid()}-${c().l}`} none="Outline from the source study, not checked yet" title={`${c().title}, ${title()}`} /></Show>
            <div class="row wrap"><Show when={named()?.slug}>{(s) => <Btn sm kind="primary" onClick={(ev) => void open(`/atlas?s=${s()}`, (ev.currentTarget.closest('main') as HTMLElement).querySelector<HTMLElement>('.scanv-c'))}><PersonStanding />See in 3D</Btn>}</Show><Btn sm onClick={only}>{others() ? <Eye /> : <EyeOff />}{others() ? 'Show the rest' : 'Only this'}</Btn><Btn sm aria-pressed={inCards()} onClick={card}><Layers2 />{inCards() ? 'In your cards' : 'Add to cards'}</Btn><Btn sm onClick={() => askTutor(`How do I recognise the ${c().title.toLowerCase()} on this scan?`)}><MessageCircle />Ask</Btn><Show when={reviews() && info()}><Btn sm href={`/review/labels-${sid()}-${c().l}`}><ListChecks />Check this outline</Btn></Show></div></section>}</Show>
          <div class="scan-list"><div class="row"><label class="find grow"><Search /><input value={st.q} onInput={(ev) => set('q', ev.currentTarget.value)} placeholder={`Search ${labels().length || ''} structures`} aria-label="Search structures" /></label><Show when={small}><IconBtn label="Close" onClick={() => { set('list', false); pick(0) }}><X /></IconBtn></Show></div>
            <ul class="scan-ul"><For each={shown()} fallback={<li class="muted small pad0">{st.ready ? `Nothing on this scan matches "${st.q}".` : 'Names appear when the scan is loaded.'}</li>}>{(l) => <li class="sl" classList={{ off: st.hid.includes(l.l) }}><button type="button" class="lrow" aria-current={st.sel === l.l} onClick={() => { pick(l.l, true); if (small) set('list', false) }} onPointerEnter={() => upd((x) => { x.hov = l.l })} onPointerLeave={() => upd((x) => { x.hov = 0 })}><span class="swatch" style={{ '--sw': css(labelColour(l.n)) }} /><span class="grow trunc">{l.title}</span></button><IconBtn sm label={st.hid.includes(l.l) ? `Show ${l.title}` : `Hide ${l.title}`} onClick={() => eye(l.l)}>{st.hid.includes(l.l) ? <EyeOff /> : <Eye />}</IconBtn></li>}</For></ul></div>
          <Show when={info()}><div class="scan-foot"><Btn sm wide href={`/practice/run?mode=scan&scan=${sid()}`}><Target />Test me on this scan</Btn><p class="tiny faint">{info()!.about} Source: {info()!.source}.</p></div></Show>
          <label class="row between small scan-all"><span>Show all in colour</span><Switch label="Show all in colour" on={st.colours} onChange={(v) => set('colours', v)} /></label>
        </aside>
      </main>
    </Show>
  </ProGate></Show>
}
