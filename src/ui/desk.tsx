/** The picture side of writing a case: the same engines learners look through, with drawing on top. */
import { Check, Contrast, Crosshair, Ellipsis, Hand, Pause, Play, RotateCcw, Ruler, SunMoon, Undo2, X, ZoomIn, ZoomOut } from 'lucide-solid'
import { createEffect, createSignal, For, type JSX, on, onCleanup, onMount, Show } from 'solid-js'
import type { V3 } from '../engine/gl'
import type { FilmEngine, FilmTool } from '../engine/film'
import type { Pane as View, ScanEngine, ScanLabel } from '../engine/scan'
import { api } from '../lib/api'
import { type DFind, type DStudy, type MediaRow, ovalOutline } from '../lib/author'
import { type P2, type Win, windowsOf } from '../lib/film'
import { PRESETS } from '../lib/scans'
import { attempt, Btn, Glide, IconBtn, Menu, Slider } from './kit'
import { FilmHost, ScanHost } from './scanhost'

/** What a tap on the picture does: nothing, a free outline, an oval, or the part to keep. */
export type Draw = '' | 'free' | 'oval' | 'crop'
export type Held = { names: ScanLabel[]; frame: () => number; place: () => V3; go: (f: number) => void }
type Props = { study: DStudy; k: number; film?: MediaRow; finds: DFind[]; lit: number; mode: Draw; stop: () => void; onShape: (p: P2[], f: number) => void; onStudy: (f: (s: DStudy) => void) => void; hold: (h: Held | undefined) => void }
const TOOLS: { t: FilmTool; label: string; key: string; icon: () => JSX.Element }[] = [{ t: 'browse', label: 'Browse', key: 'V', icon: () => <Crosshair /> }, { t: 'window', label: 'Brightness and contrast', key: 'W', icon: () => <Contrast /> }, { t: 'pan', label: 'Move', key: 'P', icon: () => <Hand /> }, { t: 'length', label: 'Length', key: 'L', icon: () => <Ruler /> }]
const HOW = { free: 'Tap around the edge. Tap the first point again to close the outline.', oval: 'Tap two opposite corners of the oval.', crop: 'Tap two opposite corners of the part to keep.' }
const typing = (e: KeyboardEvent) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || !!(e.target as HTMLElement).closest('[role=menu],[role=radiogroup],.scanv-l') || !!document.querySelector('dialog[open]')

function Film(p: Props & { row: MediaRow }) {
  let e: FilmEngine | undefined; const m = p.row.meta!, many = m.n > 1, [ok, setOk] = createSignal(false), [tool, setTool] = createSignal<FilmTool>('browse'), [f, setF] = createSignal(0), [play, setPlay] = createSignal(false), [name, setName] = createSignal('Standard'), [inv, setInv] = createSignal(false), [pts, setPts] = createSignal<P2[]>([])
  const pick = (t: FilmTool) => { setTool(t); if (e) { e.tool = t; e.drag() } }, windows = () => windowsOf(m, p.study.win ?? undefined, PRESETS.CT), end = () => { setPts([]); p.stop() }
  const close = () => { const l = pts(); if (l.length < 3) return; setPts([]); p.onShape(l, e!.f) }
  const place = (q: P2) => {
    const l = pts(), r: P2 = [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]; if (!p.mode) return
    if (p.mode === 'free') { if (l.length > 2) { const a = e!.toScreen(l[0]!), b = e!.toScreen(r); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 16) { close(); return } } if (l.length < 400) setPts([...l, r]); return }
    const a = l[0]; if (!a) { setPts([r]); return } if (Math.abs(a[0] - r[0]) < 4 || Math.abs(a[1] - r[1]) < 4) return
    setPts([]); p.onShape(p.mode === 'oval' ? ovalOutline(a, r) : [a, r], e!.f)
  }
  const ready = (x: FilmEngine) => {
    e = x; x.onTap = (t) => place([t.x, t.y]); x.onFrame = () => { setF(x.f); setPlay(x.playing) }; x.onWindow = () => setName(''); x.tool = tool(); setF(x.f); setOk(true)
    p.hold({ names: [], frame: () => x.f, place: () => [0, 0, 0], go: (n) => x.go(n) })
  }
  onCleanup(() => p.hold(undefined))
  createEffect(on(() => p.mode, () => { setPts([]); if (p.mode) pick('browse') }))
  createEffect(() => {
    if (!ok() || !e) return; const l = pts(), draft = l.length > 1 ? [{ p: l, lit: true }] : []
    e.taps = !!p.mode; e.shapes = [...p.finds.flatMap((x, i) => (x.study === p.k && x.p.length ? [{ p: x.p.map((q): P2 => [q[0], q[1]]), f: x.f ? ([x.f[0], x.f[1]] as [number, number]) : null, n: x.n, lit: i === p.lit }] : [])), ...draft]; e.spots = p.mode && l.length ? [{ f: f(), x: l[0]![0], y: l[0]![1] }] : []; e.touch()
  })
  createEffect(on([() => p.lit, ok], ([i]) => { const x = p.finds[i]; if (e && ok() && x?.study === p.k && x.p.length && x.f && (e.f < x.f[0] || e.f > x.f[1])) e.go(x.f[0]) }))
  const key = (v: KeyboardEvent) => {
    if (!e || !ok() || typing(v) || v.ctrlKey || v.metaKey || v.altKey) return; const on = v.target === e.canvas, a = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[v.key], done = () => v.preventDefault(), k = v.key.toLowerCase()
    if (a) { if (on && (!many || v.shiftKey || p.mode || a[0])) { done(); const s = v.shiftKey ? 30 : 10; e.nudge(a[0]! * s, a[1]! * s) } else if (many && a[1]) { done(); e.go(e.f + a[1]) } return }
    if (v.key === 'Enter' && on) { done(); e.press(); return } if (v.key === 'Escape') { if (p.mode) end(); else pick('browse'); return }
    if (v.key === 'Backspace' && p.mode) { done(); setPts((l) => l.slice(0, -1)); return } if (v.key === ' ' && many && !(v.target as HTMLElement).closest('button,a')) { done(); e.play(!e.playing); return }
    const t = TOOLS.find((q) => q.key.toLowerCase() === k); if (t && !p.mode) pick(t.t); else if (k === '+' || k === '=') e.zoomBy(1.25); else if (k === '-') e.zoomBy(0.8); else if (k === '0') e.reset()
  }
  onMount(() => { addEventListener('keydown', key); onCleanup(() => removeEventListener('keydown', key)) })
  const now = (): Win => ({ c: Math.round(e!.win.c * 10) / 10, w: Math.max(1, Math.round(e!.win.w * 10) / 10) })
  return <><div class="scanv-c"><FilmHost id={p.row.id} meta={m} win={p.study.win} onReady={ready}><Show when={p.mode}>{(d) => <p class="pl-how" role="status">{HOW[d() as 'free']}</p>}</Show></FilmHost></div>
    <footer class="scanv-f"><Show when={ok()}><Show when={!p.mode} fallback={<div class="row"><Show when={p.mode === 'free'}><Btn sm kind="primary" disabled={pts().length < 3} onClick={close}><Check />Close the outline</Btn><Btn sm disabled={!pts().length} onClick={() => setPts((l) => l.slice(0, -1))}><Undo2 />Last point</Btn></Show><Btn sm kind="plain" onClick={end}><X />Stop</Btn></div>}>
      <Menu label="Window" trigger={(t) => <Btn sm {...(t as object)}>{name() || 'Custom window'}</Btn>} items={() => windows().map((q) => ({ label: q.label, checked: name() === q.label, on: () => { e!.win = { c: q.c, w: q.w }; setName(q.label); e!.touch() } }))} />
      <div class="row tools-in" role="toolbar" aria-label="Picture tools"><For each={TOOLS.filter((q) => q.t !== 'pan' || many)}>{(q) => <IconBtn label={q.label} keys={q.key} on={tool() === q.t} onClick={() => pick(tool() === q.t ? 'browse' : q.t)}>{q.icon()}</IconBtn>}</For><span class="sep" />
        <IconBtn class="desk" label="Zoom in" keys="+" onClick={() => e!.zoomBy(1.3)}><ZoomIn /></IconBtn><IconBtn class="desk" label="Zoom out" keys="-" onClick={() => e!.zoomBy(1 / 1.3)}><ZoomOut /></IconBtn><IconBtn label="Fit to screen" keys="0" onClick={() => e!.reset()}><RotateCcw /></IconBtn><IconBtn label="Swap black and white" on={inv()} onClick={() => { e!.inv = !e!.inv; setInv(e!.inv); e!.touch() }}><SunMoon /></IconBtn>
        <Menu label="More" trigger={(t) => <IconBtn {...t} label="More"><Ellipsis /></IconBtn>} items={() => [{ label: 'Learners start with this window', on: () => p.onStudy((s) => { s.win = now() }) }, { label: 'Back to the usual window', disabled: !p.study.win, on: () => p.onStudy((s) => { s.win = null }) }, 'line', { label: many ? 'Keep this as a key picture' : 'Keep this window as a key picture', disabled: p.study.keys.length >= 30, on: () => p.onStudy((s) => { s.keys.push({ t: many ? `Picture ${e!.f + 1}` : 'Best window', f: e!.f, win: name() === 'Standard' ? null : now() }) }) }]} /></div></Show>
      <Show when={many}><div class="row grow slice-r"><IconBtn label={play() ? 'Stop' : 'Play'} keys="Space" onClick={() => e!.play(!e!.playing)}>{play() ? <Pause /> : <Play />}</IconBtn><span class="grow"><Slider label="Picture" min={0} max={m.n - 1} step={1} value={f()} text={`${f() + 1} of ${m.n}`} onInput={(v) => e!.go(v)} /></span><span class="num tiny slice-n">{f() + 1} of {m.n}</span></div></Show></Show></footer></>
}
function Volume(p: Props & { id: string }) {
  let e: ScanEngine | undefined; const [ok, setOk] = createSignal(false), [mod, setMod] = createSignal<'CT' | 'MR'>('CT'), plane = () => (p.study.plane || 'axial') as View | 'quad'
  const ready = (x: ScanEngine) => { e = x; void attempt(async () => {
    const own = await api.author.scan(p.id); if (own) x.relabel(own.lab, own.names); const d = x.data!.meta; setMod(d.mod); const w = PRESETS[d.mod].find((q) => q.label === p.study.preset) ?? PRESETS[d.mod][0]!; x.win = { c: w.c, w: w.w }; x.layout = plane(); x.names = 'selected'; setOk(true)
    p.hold({ names: d.labels, frame: () => 0, place: () => x.cur.map((v) => Math.round(v)) as V3, go: () => undefined })
  }) }
  onCleanup(() => p.hold(undefined))
  createEffect(() => { const l = plane(); if (ok() && e) { e.layout = l; e.touch() } })
  // only the chosen finding is coloured, the way learners meet it
  createEffect(() => { if (!ok() || !e) return; const x = p.finds[p.lit], ls = x?.study === p.k ? x.labels : []; e.hidden = new Set(e.data!.meta.labels.map((l) => l.l).filter((l) => !ls.includes(l))); e.sel = ls[0] ?? 0; e.setColours(ls.length ? 1 : 0); e.palette(); e.touch() })
  createEffect(on([() => p.lit, ok], () => { const x = p.finds[p.lit]; if (!ok() || !e || x?.study !== p.k) return; if (x.at) e.go([x.at[0], x.at[1], x.at[2]]); else if (x.labels[0]) e.goLabel(x.labels[0]) }))
  return <><div class="scanv-c"><ScanHost id={p.id} onReady={ready} /></div><footer class="scanv-f"><Show when={ok()}><Glide soft label="Plane learners start with" value={plane()} onChange={(v) => p.onStudy((s) => { s.plane = v })} items={[{ value: 'axial', label: 'Axial' }, { value: 'coronal', label: 'Coronal' }, { value: 'sagittal', label: 'Sagittal' }, { value: 'quad', label: 'All' }]} />
    <Menu label="Window learners start with" trigger={(t) => <Btn sm {...(t as object)}>{p.study.preset || PRESETS[mod()][0]!.label}</Btn>} items={() => PRESETS[mod()].map((q) => ({ label: q.label, checked: (p.study.preset || PRESETS[mod()][0]!.label) === q.label, on: () => { e!.win = { c: q.c, w: q.w }; e!.touch(); p.onStudy((s) => { s.preset = q.label }) } }))} />
    <div class="row tools-in"><IconBtn label="Zoom in" onClick={() => e!.zoomBy(1.3)}><ZoomIn /></IconBtn><IconBtn label="Zoom out" onClick={() => e!.zoomBy(1 / 1.3)}><ZoomOut /></IconBtn><IconBtn label="Fit to screen" onClick={() => e!.reset()}><RotateCcw /></IconBtn></div></Show></footer></>
}
/** One picture of the case. Nothing is drawn until it is prepared. */
export const Desk = (p: Props & { wait: JSX.Element }) => <Show when={p.study.media} fallback={<Show when={p.study.scan} keyed fallback={p.wait}>{(id) => <Volume {...p} id={id} />}</Show>}><Show when={p.film?.state === 'ready' && p.film.meta && `${p.film.id} ${p.film.meta.rev ?? ''}`} keyed fallback={p.wait}>{(_k) => <Film {...p} row={p.film!} />}</Show></Show>
