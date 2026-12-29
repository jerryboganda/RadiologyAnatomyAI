/** One place to look at any study: scans, series and single pictures, alone or next to an earlier one. The same tools and keys work for all of them. */
import { Contrast, Crosshair, Ellipsis, Hand, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Ruler, SunMoon, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, type JSX, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { createStore, type SetStoreFunction } from 'solid-js/store'
import type { FilmEngine, FilmTool } from '../engine/film'
import type { Pane as View, ScanEngine } from '../engine/scan'
import { api } from '../lib/api'
import type { Mark, Room, Study } from '../lib/cases'
import { inHU, told, windowsOf } from '../lib/film'
import { PRESETS, SLABS } from '../lib/scans'
import { attempt, Btn, Glide, IconBtn, Menu, type MenuItem, Slider } from './kit'
import { FilmHost, ScanHost } from './scanhost'

/** What to bring into view: a finding of the case, or one outline of a scan. `k` grows, so that asking for the same one again works. */
export type Lit = { k: number; find?: number; label?: number }
type St = { ok: boolean; tool: FilmTool; preset: string; f: number; have: number; playing: boolean; inv: boolean; marks: number; plane: View | 'quad'; swipe: number; two: boolean; probe: string; slab: string; said: string }
type Box = { s: Study; st: St; set: SetStoreFunction<St>; film?: FilmEngine; scan?: ScanEngine }
const TOOLS: { t: FilmTool; label: string; key: string; icon: () => JSX.Element }[] = [{ t: 'browse', label: 'Browse', key: 'V', icon: () => <Crosshair /> }, { t: 'window', label: 'Brightness and contrast', key: 'W', icon: () => <Contrast /> }, { t: 'pan', label: 'Move', key: 'P', icon: () => <Hand /> }]
const RULERS: { t: FilmTool; label: string; key: string }[] = [{ t: 'length', label: 'Length', key: 'L' }, { t: 'angle', label: 'Angle', key: 'A' }, { t: 'area', label: 'Area', key: 'O' }]
const many = (b: Box) => (b.s.media?.meta.n ?? 1) > 1
const presets = (b: Box) => (b.film ? windowsOf(b.film.meta!, b.s.win ?? undefined, PRESETS.CT) : PRESETS[b.scan!.data!.meta.mod])
const preset = (b: Box, label: string) => { const p = presets(b).find((q) => q.label === label), e = b.film ?? b.scan!; if (!p) return; e.win = { c: p.c, w: p.w }; b.set('preset', label); e.touch() }
const choose = (b: Box, t: FilmTool) => { b.set('tool', t); if (b.film) { b.film.tool = t; b.film.drag() } else if (b.scan) { b.scan.tool = t; b.scan.drop() } }
const wipe = (b: Box, all: boolean) => { if (b.film) { if (all) b.film.clear(); else b.film.undo() } else if (b.scan) { b.scan.marks = all ? [] : b.scan.marks.slice(0, -1); b.scan.touch(); b.set('marks', b.scan.marks.length) } }
const invert = (b: Box) => { if (!b.film) return; b.film.inv = !b.film.inv; b.set('inv', b.film.inv); b.film.touch() }

/** Says on the picture what was lost on the way to the screen, and what a measurement means here. */
function Notes(p: { b: Box }) {
  const m = () => p.b.s.media!.meta, l = createMemo(() => [m().was && `Made smaller from ${m().was![0]} × ${m().was![1]} points`, m().lossy && 'Compressed', ...(RULERS.some((r) => r.t === p.b.st.tool) || p.b.st.marks ? [!m().mm ? 'No scale is known, so lengths are in points' : m().detector && 'Measured on the detector: the body part itself is a little smaller', m().mod === 'CT' && !inHU(m()) && 'Values are shades of this picture, not HU'] : [])].filter(Boolean).join('. '))
  return <Show when={l()}><p class="film-n tiny">{l()}.</p></Show>
}
function Pane(p: { room: Room; k: number; two: boolean; on: boolean; act: () => void; mark?: Mark; onMark: (m: Mark) => void; lit?: Lit; hold: (b: Box) => void }) {
  const s = p.room.studies[p.k]!, [st, set] = createStore<St>({ ok: false, tool: 'browse', preset: '', f: 0, have: 0, playing: false, inv: false, marks: 0, plane: (s.plane as View | 'quad' | undefined) ?? 'axial', swipe: 1, two: false, probe: '', slab: SLABS[0]!.label, said: '' }), b: Box = { s, st, set }
  const [drawn, setDrawn] = createSignal(false); p.hold(b)
  const film = (e: FilmEngine) => {
    b.film = e; e.onFrame = () => set({ f: e.f, playing: e.playing }); e.onWindow = () => set('preset', ''); e.onMarks = () => set({ marks: e.marks.length, said: told(e) }); e.onLoad = (n) => set('have', n)
    e.onProbe = (v) => set('probe', !v ? '' : v.v.length > 1 ? `Colour ${v.v.join(', ')}` : `${inHU(s.media!.meta) ? `${Math.round(v.v[0]!)} HU` : `Value ${Math.round(v.v[0]!)}`}`); e.onTap = (t) => p.onMark({ study: p.k, f: t.f, x: t.x, y: t.y })
    set({ ok: true, f: e.f, preset: 'Standard', playing: false, inv: false, marks: 0 }); choose(b, st.tool)
  }
  const cover = (e: ScanEngine) => { e.hidden = new Set(e.data!.meta.labels.map((l) => l.l)); e.sel = 0; e.setColours(0); e.palette() }
  const scan = (e: ScanEngine) => {
    b.scan = e; const m = e.data!.meta, pr = PRESETS[m.mod].find((q) => q.label === s.preset) ?? PRESETS[m.mod][0]!; e.win = { c: pr.c, w: pr.w }; e.layout = st.plane; e.names = 'off'; cover(e); setDrawn(false)
    e.onTap = (t) => p.onMark({ study: p.k, v: t.vox }); e.onWindow = () => set('preset', ''); e.onMarks = () => set({ marks: e.marks.length, said: told(e) }); e.onCursor = () => set('probe', m.mod === 'CT' ? `${e.valueAt(e.cur)} HU` : `Signal ${e.valueAt(e.cur)}`)
    set({ ok: true, two: !!e.data!.vol2, preset: pr.label, marks: 0, slab: SLABS[0]!.label }); choose(b, st.tool); e.touch()
  }
  createEffect(on(() => st.plane, (l) => { if (b.scan) { b.scan.layout = l; b.scan.touch() } }, { defer: true })); createEffect(on(() => st.swipe, (v) => { if (b.scan) { b.scan.swipe = v; b.scan.touch() } }, { defer: true }))
  // the learner's marks, the earlier ones with their result
  createEffect(() => {
    if (!st.ok) return; const l = [...p.room.marks.filter((m) => m.study === p.k && !m.none), ...(p.room.stage === 'look' && p.mark?.study === p.k ? [p.mark] : [])] as (Mark & { ok?: boolean })[]
    if (b.film) { b.film.taps = p.room.stage === 'look'; b.film.spots = l.map((m) => ({ f: m.f ?? 0, x: m.x!, y: m.y!, ok: m.ok })); b.film.touch() } else if (b.scan) { b.scan.spots = l.filter((m) => m.v).map((m) => ({ vox: m.v!, ok: m.ok })); b.scan.touch() }
  })
  // outlines come from the server only after looking for them is over
  const past = createMemo(() => p.room.stage !== 'look')
  createEffect(on([() => st.ok, past], ([ok, o]) => { if (!ok || !o || drawn()) return; const e = b.scan, l = p.room.think?.labels[p.k]; if (!e || !l) { setDrawn(true); return } void attempt(async () => { const lab = await api.cases.outlines(p.room, p.k); if (b.scan !== e) return; e.relabel(lab, l); cover(e); setDrawn(true) }) }))
  createEffect(on([drawn, () => p.lit?.k, () => p.room.stage], () => untrack(() => {
    const t = p.room.think, lit = p.lit; if (!drawn() || !t) return; const f = lit?.find === undefined ? undefined : t.finds[lit.find]
    if (b.film) { b.film.shapes = t.finds.flatMap((x, i) => (x.study === p.k && x.p.length ? [{ p: x.p, f: x.f, n: x.n, lit: i === lit?.find }] : [])); if (f?.study === p.k) b.film.show(f.p, f.f); b.film.touch(); return }
    const e = b.scan, ls = lit?.label ? [lit.label] : f?.study === p.k ? f.labels : []; if (!e || !ls[0]) return
    for (const l of ls) e.hidden.delete(l); e.setColours(1); const at = (f ?? t.finds.find((x) => x.study === p.k && x.labels.includes(ls[0]!)))?.at; if (at) { e.sel = ls[0]; e.palette(); e.go(at) } else e.goLabel(ls[0]); e.touch()
  })))
  return <div class="pane" classList={{ on: p.two && p.on }} role="group" aria-label={s.title} onPointerDown={() => p.act()} onFocusIn={() => p.act()}>
    <Show when={s.media} fallback={<ScanHost id={s.scan!} onReady={scan} />}>{(m) => <FilmHost id={m().id} meta={m().meta} win={s.win} onReady={film}><Notes b={b} /></FilmHost>}</Show>
    <Show when={p.two}><p class="pane-t small">{s.title}<Show when={s.when}><span class="muted"> {s.when}</span></Show></p></Show></div>
}

export function Reader(p: { room: Room; mark?: Mark; onMark: (m: Mark) => void; lit?: Lit; onReady?: (ok: boolean) => void }) {
  let box!: HTMLElement; const list = p.room.studies, wide = innerWidth >= 900
  const [at, setAt] = createSignal(0), [two, setTwo] = createSignal(false), [side, setSide] = createSignal(1), [link, setLink] = createSignal(true), [act, setAct] = createSignal(0), [boxes, setBoxes] = createSignal<Record<number, Box>>({}), [full, setFull] = createSignal(false)
  const shown = createMemo(() => (two() ? [at(), side()].sort((a, b) => a - b) : [at()])), b = createMemo(() => boxes()[shown().includes(act()) ? act() : at()])
  const name = (s: Study) => (s.when ? `${s.title}, ${s.when}` : s.title), pick = (k: number) => { if (two() && k !== at()) { if (k !== side()) { setSide(k) } setAct(k); return } setAt(k); setAct(k) }
  const pair = () => { if (!two()) { setSide(list.findIndex((s, i) => i !== at() && (s.prior || i > at())) >= 0 ? list.findIndex((s, i) => i !== at() && (s.prior || i > at())) : at() ? 0 : 1) } setTwo(!two()); setAct(at()) }
  createEffect(on(() => p.lit?.k, () => { const l = p.lit, f = l?.find === undefined ? p.room.think?.finds.find((x) => l?.label && x.labels.includes(l.label)) : p.room.think?.finds[l.find]; if (f && !shown().includes(f.study)) { setTwo(false); setAt(f.study) } if (f) setAct(f.study) }))
  createEffect(() => p.onReady?.(!!b()?.st.ok))
  // two series side by side move together, each through its own length, so that the same level stays in view
  const runs = (x?: Box) => !!x?.st.ok && many(x), linked = createMemo(() => two() && shown().every((k) => runs(boxes()[k])))
  createEffect(() => { if (!linked() || !link()) return; const x = b()!, y = boxes()[shown().find((k) => boxes()[k] !== x)!]!, n = x.film!.meta!.n - 1; y.film!.go(Math.round((x.st.f / n) * (y.film!.meta!.n - 1))) })
  const screen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.requestFullscreen().catch(() => undefined) }
  const key = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement, x = b(); if (!x?.st.ok || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('[role=menu],[role=radiogroup]') || document.querySelector('dialog[open]')) return
    const f = x.film, c = x.scan, plane = x.st.plane === 'quad' || x.st.plane === 'volume' ? 'axial' : x.st.plane, on = t === (f ?? c)?.canvas, arrow = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key], k = e.key.toLowerCase(), done = () => e.preventDefault()
    if (arrow) { const [dx, dy] = arrow as [number, number]; if (on && (e.shiftKey || (f && !many(x)) || dx)) { done(); if (f) f.nudge(dx * 10, dy * 10); else c!.nudge(plane, dx * 2, dy * 2) } else if (dy && (c || many(x))) { done(); if (f) f.go(f.f + dy); else c!.slice(plane, -dy) } return }
    if (e.key === 'PageUp' || e.key === 'PageDown') { const d = e.key === 'PageUp' ? -1 : 1; if (c) { done(); c.slice(plane, -d * 10) } else if (many(x)) { done(); f!.go(f!.f + d * 10) } return }
    if (e.key === 'Enter' && on) { done(); if (f) f.press(); else c!.press(plane); return }
    if (e.key === ' ' && f && many(x) && !t.closest('button,a')) { done(); f.play(!f.playing); return }
    if (e.key === 'Escape' && x.st.tool !== 'browse') { choose(x, 'browse'); return }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (x.st.marks) { done(); wipe(x, false) } return }
    const r = k === 'm' ? { t: 'length' as FilmTool } : [...TOOLS, ...RULERS].find((q) => q.key.toLowerCase() === k); if (r) { choose(x, x.st.tool === r.t ? 'browse' : r.t); return }
    if (k === '+' || k === '=') (f ?? c)!.zoomBy(1.25); else if (k === '-') (f ?? c)!.zoomBy(0.8); else if (k === '0') (f ?? c)!.reset(); else if (k === 'i') invert(x); else if (k === 'r') f?.rotate(); else if (k === 'f') screen()
  }
  onMount(() => { const fs = () => setFull(document.fullscreenElement === box); addEventListener('keydown', key); document.addEventListener('fullscreenchange', fs); onCleanup(() => { removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', fs) }) })
  return <section class="scanv-m" ref={box} aria-label="Pictures">
    <Show when={list.length > 1}><div class="case-tabs row"><Glide soft scroll label="Study" value={String(b() ? list.indexOf(b()!.s) : at())} onChange={(v) => pick(+v)} items={list.map((s, i) => ({ value: String(i), label: name(s) }))} /><Show when={wide}><Btn sm aria-pressed={two()} onClick={pair}>Side by side</Btn></Show><Show when={linked()}><Btn sm aria-pressed={link()} onClick={() => setLink(!link())}>Scroll together</Btn></Show></div></Show>
    <div class="scanv-c" classList={{ two: two() }} style={{ 'view-transition-name': 'hero' }}><For each={shown()}>{(k) => <Pane room={p.room} k={k} two={two()} on={act() === k} act={() => setAct(k)} mark={p.mark} onMark={p.onMark} lit={p.lit} hold={(x) => { queueMicrotask(() => setBoxes((o) => ({ ...o, [k]: x }))) }} />}</For></div>
    <footer class="scanv-f"><Show when={b()} keyed>{(x) => <>
      <Show when={x.s.scan}><Glide soft label="Plane" value={x.st.plane} onChange={(v) => x.set('plane', v)} items={[{ value: 'axial', label: 'Axial' }, { value: 'coronal', label: 'Coronal' }, { value: 'sagittal', label: 'Sagittal' }, { value: 'quad', label: 'All' }]} /></Show>
      <Show when={x.st.ok}><Menu label="Window" trigger={(t) => <Btn sm {...(t as object)}>{x.st.preset || 'Custom window'}</Btn>} items={() => presets(x).map((q) => ({ label: q.label, checked: x.st.preset === q.label, on: () => preset(x, q.label) }))} />
        <Show when={x.scan && x.st.plane !== 'volume'}><Menu label="Thickness" trigger={(t) => <Btn sm {...(t as object)}>{x.st.slab}</Btn>} items={() => SLABS.map((q) => ({ label: q.label, checked: x.st.slab === q.label, on: () => { x.set('slab', q.label); x.scan!.slab = q.slab; x.scan!.touch() } }))} /></Show>
        <Show when={x.st.two}><div class="row swipe-r"><span class="tiny muted">{x.s.second}</span><Slider label={`Slide between T1 and ${x.s.second}`} min={0} max={1} value={x.st.swipe} onInput={(v) => x.set('swipe', v)} /><span class="tiny muted">T1</span></div></Show>
        <div class="row tools-in" role="toolbar" aria-label="Picture tools"><For each={TOOLS.filter((q) => q.t !== 'pan' || !x.film || many(x))}>{(q) => <IconBtn label={q.label} keys={q.key} on={x.st.tool === q.t} onClick={() => choose(x, q.t)}>{q.icon()}</IconBtn>}</For>
          <Menu label="Measure" trigger={(t) => <IconBtn {...t} label="Measure" on={RULERS.some((r) => r.t === x.st.tool)}><Ruler /></IconBtn>} items={() => [...RULERS.map((r): MenuItem => ({ label: r.label, hint: r.key, checked: x.st.tool === r.t, on: () => choose(x, r.t) })), 'line', { label: 'Remove the last one', icon: () => <Undo2 />, disabled: !x.st.marks, on: () => wipe(x, false) }, { label: 'Remove all', icon: () => <Trash2 />, disabled: !x.st.marks, on: () => wipe(x, true) }]} /><span class="sep" />
          <IconBtn class="desk" label="Zoom in" keys="+" onClick={() => (x.film ?? x.scan)!.zoomBy(1.3)}><ZoomIn /></IconBtn><IconBtn class="desk" label="Zoom out" keys="-" onClick={() => (x.film ?? x.scan)!.zoomBy(1 / 1.3)}><ZoomOut /></IconBtn><IconBtn label="Fit to screen" keys="0" onClick={() => (x.film ?? x.scan)!.reset()}><RotateCcw /></IconBtn>
          <Show when={x.film} fallback={<Show when={document.fullscreenEnabled}><IconBtn label={full() ? 'Leave full screen' : 'Full screen'} keys="F" onClick={screen}>{full() ? <Minimize /> : <Maximize />}</IconBtn></Show>}>{(f) => <><IconBtn label="Swap black and white" keys="I" on={x.st.inv} onClick={() => invert(x)}><SunMoon /></IconBtn>
            <Menu label="More" trigger={(t) => <IconBtn {...t} label="More"><Ellipsis /></IconBtn>} items={() => [{ label: 'Turn right', icon: () => <RotateCw />, hint: 'R', on: () => f().rotate() }, { label: 'Turn left', icon: () => <RotateCcw />, on: () => f().rotate(-1) }, ...(document.fullscreenEnabled ? [{ label: full() ? 'Leave full screen' : 'Full screen', icon: () => <Maximize />, hint: 'F', on: screen }] : []), ...(x.s.keys?.length ? ['line' as const, ...x.s.keys.map((q): MenuItem => ({ label: q.t, on: () => { f().go(q.f); if (q.win) { f().win = { ...q.win }; x.set('preset', ''); f().touch() } } }))] : [])]} /></>}</Show></div>
        <Show when={x.film && many(x)}><div class="row grow slice-r"><IconBtn label={x.st.playing ? 'Stop' : 'Play'} keys="Space" onClick={() => x.film!.play(!x.film!.playing)}>{x.st.playing ? <Pause /> : <Play />}</IconBtn><span class="grow"><Slider label="Picture" min={0} max={x.film!.meta!.n - 1} step={1} value={x.st.f} text={`${x.st.f + 1} of ${x.film!.meta!.n}`} onInput={(v) => x.film!.go(v)} /></span><span class="num tiny slice-n">{x.st.f + 1} of {x.film!.meta!.n}</span></div></Show></Show>
      <span class="vh" role="status">{x.st.said}</span><span class="small faint end desk study-n trunc">{x.st.probe || (list.length > 1 ? '' : name(x.s))}</span></>}</Show></footer></section>
}
