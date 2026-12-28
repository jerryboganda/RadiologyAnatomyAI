/** The three kinds of review work. Each returns its picture, its tools, its side panel and what still stands in the way of approval. */
import { Box, Check, CircleAlert, Crosshair, Link2, Maximize, Minus, Pencil, Plus, Redo2, Trash2, Undo2, X, ZoomIn, ZoomOut } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, type JSX, on, onCleanup, onMount, Show } from 'solid-js'
import { createStore, unwrap } from 'solid-js/store'
import type { Plate } from '../content/plates'
import { entryWords, lessonWords } from '../content/words'
import type { ScanEngine } from '../engine/scan'
import { api } from '../lib/api'
import { type Cite, clash } from '../lib/checked'
import { bodyReady, byName, searchTopics } from '../lib/body'
import { type DB, flush, type ReviewItem, write } from '../lib/db'
import { diff } from '../lib/diff'
import { labelTitle } from '../lib/scans'
import { Btn, Glide, IconBtn, Slider } from './kit'
import { type PlateApi, PlateStage } from './platestage'
import { ScanHost } from './scanhost'

type Pin = { n: string; x: number; y: number }
export type Work = { stage: () => JSX.Element; tools: () => JSX.Element; panel: () => JSX.Element; tab: string; blocks: () => string[]; hints: () => string[]; state: () => 'saved' | 'saving' | 'failed' | ''; retry: () => void; /** let go of what has not been saved */ drop: () => void; place?: () => { vox: [number, number, number]; text: string } | undefined; jump?: (v: [number, number, number]) => void }
const at = (d: DB, id: string) => d.reviews.find((r) => r.id === id)!

/** Saves a moment after the last change, says when it could not, and never drops an edit on the way out. */
function autosave(id: string, apply: (r: ReviewItem) => void) {
  const [state, setState] = createSignal<'saved' | 'saving' | 'failed' | ''>(''); let t = 0, dirty = false, open = false
  const save = async (again = false) => { clearTimeout(t); if (again) dirty = open = true; if (!dirty || (clash()[id] && !again)) return; dirty = false; setState('saving'); try { await api.commit('review', (d) => apply(at(d, id))); if (!dirty) { open = false; setState('saved') } } catch { dirty = true; setState('failed') } }
  const leave = () => { if (open) { write((d) => apply(at(d, id))); flush() } }; addEventListener('pagehide', leave)
  onCleanup(() => { removeEventListener('pagehide', leave); clearTimeout(t); if (dirty) write((d) => apply(at(d, id))) })
  return { state, drop: () => { dirty = open = false; clearTimeout(t) }, touch: () => { dirty = open = true; setState('saving'); clearTimeout(t); t = window.setTimeout(() => void save(), 700) }, save }
}

const match = (n: string) => (bodyReady() && n.trim() ? byName(n) ?? byName(n.replace(/,? (right|left)$/i, '')) : undefined)
/** A name field that offers the names the 3D body already uses. */
function NameBox(p: { value: string; onInput: (v: string) => void; onDone: () => void; label: string }) {
  const [open, setOpen] = createSignal(false), [k, setK] = createSignal(-1); let box!: HTMLInputElement
  const hits = createMemo(() => (open() && p.value.trim().length > 1 && bodyReady() ? searchTopics(p.value, 5).map((t) => t.name).filter((n) => n.toLowerCase() !== p.value.trim().toLowerCase()) : []))
  onMount(() => { box.focus(); box.select() })
  const take = (n: string) => { p.onInput(n); setOpen(false); p.onDone() }
  const key = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!hits().length) return; e.preventDefault(); setK((k() + (e.key === 'ArrowDown' ? 1 : -1) + hits().length + (k() < 0 && e.key === 'ArrowUp' ? 1 : 0)) % hits().length) } else if (e.key === 'Enter') { e.preventDefault(); const h = hits()[k()]; if (h) take(h); else { setOpen(false); p.onDone() } } else if (e.key === 'Escape') { setOpen(false); p.onDone() } }
  return <div class="nb"><input ref={box} class="input" role="combobox" aria-expanded={hits().length > 0} aria-autocomplete="list" aria-controls="nb-l" aria-activedescendant={k() >= 0 ? `nb-${k()}` : undefined} aria-label={p.label} placeholder="Name of the structure" value={p.value} onInput={(e) => { setOpen(true); setK(-1); p.onInput(e.currentTarget.value) }} onKeyDown={key} onBlur={() => setTimeout(() => setOpen(false), 120)} />
    <Show when={hits().length}><ul class="nb-l" id="nb-l" role="listbox"><For each={hits()}>{(n, i) => <li id={`nb-${i()}`} role="option" aria-selected={k() === i()} onPointerDown={(e) => { e.preventDefault(); take(n) }}>{n}</li>}</For></ul></Show></div>
}

export function usePlate(r: ReviewItem, plate: Plate): Work {
  const [pins, setPins] = createStore<Pin[]>((r.pins ?? plate.pins).map((p) => ({ ...p }))), [sel, setSel] = createSignal(-1), [mode, setMode] = createSignal<'move' | 'add'>('move'), [naming, setNaming] = createSignal(-1)
  const [past, setPast] = createSignal<Pin[][]>([]), [next, setNext] = createSignal<Pin[][]>([]); let ctl: PlateApi | undefined, from: Pin[] | undefined
  const copy = () => unwrap(pins).map((p) => ({ ...p })), auto = autosave(r.id, (x) => { x.pins = copy() })
  const mark = (was: Pin[]) => { setPast((p) => [...p.slice(-60), was]); setNext([]); auto.touch() }
  const edit = (f: () => void) => { const was = copy(); f(); mark(was) }
  const swap = (a: Pin[][], setA: (v: Pin[][]) => void, b: Pin[][], setB: (v: Pin[][]) => void) => { const to = a.at(-1); if (!to) return; setB([...b, copy()]); setA(a.slice(0, -1)); setPins(to.map((p) => ({ ...p }))); setNaming(-1); if (sel() >= to.length) setSel(-1); auto.touch() }
  const undo = () => swap(past(), setPast, next(), setNext), redo = () => swap(next(), setNext, past(), setPast)
  const move = (i: number, x: number, y: number, done: boolean) => { from ??= copy(); setPins(i, { x, y }); if (done) { mark(from); from = undefined } }
  const add = (x: number, y: number) => { edit(() => setPins(pins.length, { n: '', x, y })); setSel(pins.length - 1); setNaming(pins.length - 1); setMode('move') }
  const drop = (i: number) => { edit(() => setPins((l) => l.filter((_, k) => k !== i))); setSel(-1); setNaming(-1) }
  const pick = (i: number) => { setSel(i); if (i >= 0) ctl?.to(i); if (i !== naming()) setNaming(-1) }
  let before: string | undefined
  const name = (i: number, v: string) => { before ??= pins[i]!.n; setPins(i, 'n', v); auto.touch() }, named = (i: number) => { if (before !== undefined && before !== pins[i]?.n) { const was = copy(); was[i]!.n = before; setPast((p) => [...p, was]); setNext([]) } before = undefined; setNaming(-1); if (pins[i] && !pins[i]!.n.trim()) drop(i) }
  onMount(() => {
    const key = (e: KeyboardEvent) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || document.querySelector('dialog[open]')) return; const z = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && z === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() } else if ((e.ctrlKey || e.metaKey) && z === 'y') { e.preventDefault(); redo() } else if (e.ctrlKey || e.metaKey || e.altKey) return
      else if (z === 'a') setMode(mode() === 'add' ? 'move' : 'add'); else if ((e.key === 'Delete' || e.key === 'Backspace') && sel() >= 0) { e.preventDefault(); drop(sel()) } else if (e.key === 'Escape') { setMode('move'); setSel(-1) } else if (e.key === 'Enter' && sel() >= 0 && (e.target as HTMLElement).closest('.pl')) { e.preventDefault(); setNaming(sel()) } }
    addEventListener('keydown', key); onCleanup(() => removeEventListener('keydown', key))
  })
  const twice = createMemo(() => { const s = new Set<string>(); return pins.map((p) => p.n.trim().toLowerCase()).filter((n) => n && (s.has(n) || !s.add(n))) })
  const close = createMemo(() => { for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) if (Math.hypot((pins[i]!.x - pins[j]!.x) * plate.w, (pins[i]!.y - pins[j]!.y) * plate.h) / 100 < 26) return [pins[i]!.n, pins[j]!.n]; return undefined })
  return {
    tab: 'Landmarks', state: auto.state, retry: () => void auto.save(true), drop: auto.drop,
    blocks: () => [...(pins.length < 5 ? [`Place at least 5 landmarks. There ${pins.length === 1 ? 'is' : 'are'} ${pins.length || 'none'} so far.`] : []), ...(pins.some((p) => !p.n.trim()) ? ['One landmark has no name.'] : []), ...(twice().length ? [`${twice()[0]!.replace(/^./, (c) => c.toUpperCase())} is on the plate twice.`] : []), ...(close() ? [`${close()![0]} and ${close()![1]} sit on top of each other.`] : [])],
    hints: () => { const n = bodyReady() ? pins.filter((p) => p.n.trim() && !match(p.n)).length : 0; return n ? [`${n} ${n === 1 ? 'name has' : 'names have'} no match on the 3D body, so ${n === 1 ? 'it gets' : 'they get'} no "See in 3D" button.`] : [] },
    stage: () => <><PlateStage plate={plate} pins={pins} mode="flat" names="all" sel={sel()} onSel={pick} onMove={move} onAdd={mode() === 'add' ? add : undefined} api={(a) => (ctl = a)} label={`${plate.title}. Drag a dot to move it. With a dot focused, the arrow keys nudge it.`} /><Show when={mode() === 'add'}><p class="pl-how" role="status">Tap the structure to place a landmark. Escape stops.</p></Show></>,
    tools: () => <><Btn sm aria-pressed={mode() === 'add'} kind={mode() === 'add' ? 'primary' : undefined} data-keys="A" onClick={() => setMode(mode() === 'add' ? 'move' : 'add')}><Plus />{mode() === 'add' ? 'Tap the picture' : 'Add a landmark'}</Btn><span class="sep" /><IconBtn label="Undo" keys="Ctrl Z" disabled={!past().length} onClick={undo}><Undo2 /></IconBtn><IconBtn label="Redo" keys="Ctrl Y" disabled={!next().length} onClick={redo}><Redo2 /></IconBtn><span class="sep" /><IconBtn label="Zoom in" keys="+" onClick={() => ctl?.zoomBy(1.5)}><ZoomIn /></IconBtn><IconBtn label="Zoom out" keys="-" onClick={() => ctl?.zoomBy(1 / 1.5)}><ZoomOut /></IconBtn><IconBtn label="Fit the whole plate" keys="0" onClick={() => ctl?.fit()}><Maximize /></IconBtn></>,
    panel: () => <Show when={pins.length} fallback={<div class="state"><Crosshair /><h3>No landmarks yet</h3><p class="muted">Add one, tap the structure on the photograph, and give it a name.</p><Btn kind="primary" onClick={() => setMode('add')}><Plus />Add a landmark</Btn></div>}>
      <ul class="lm"><For each={pins}>{(p, i) => <li classList={{ on: sel() === i() }}><Show when={naming() === i()} fallback={<><button type="button" class="lrow" aria-current={sel() === i()} onClick={() => pick(i())} onDblClick={() => setNaming(i())}><span class="num small faint pl-k">{i() + 1}</span><span class="grow trunc">{p.n || 'New landmark'}</span><Show when={match(p.n)}><Link2 aria-label="Found on the 3D body" /></Show></button><Show when={sel() === i()}><IconBtn sm label="Rename" onClick={() => setNaming(i())}><Pencil /></IconBtn><IconBtn sm label="Remove" keys="Del" onClick={() => drop(i())}><Trash2 /></IconBtn></Show></>}><NameBox label={`Name of landmark ${i() + 1}`} value={p.n} onInput={(v) => name(i(), v)} onDone={() => named(i())} /></Show></li>}</For></ul></Show>,
  }
}

const VIEWS = [['axial', 'Axial', 'Edges follow the anatomy from top to bottom'], ['coronal', 'Coronal', 'No steps or gaps from front to back'], ['sagittal', 'Sagittal', 'Same extent as the other two planes']] as const
export function useLabels(r: ReviewItem): Work {
  const [st, set] = createStore({ ready: false, view: 'quad' as 'quad' | 'axial' | 'coronal' | 'sagittal' | 'volume', near: false, at: 0, max: 1, name: '', ml: 0, checks: { ...(r.checks ?? {}) } as Record<string, boolean> }); let e: ScanEngine | undefined
  const auto = autosave(r.id, (x) => { x.checks = { ...unwrap(st.checks) } }), W = { axial: 2, coronal: 1, sagittal: 0 } as const, plane = () => (st.view === 'quad' || st.view === 'volume' ? 'axial' : st.view)
  const ready = (x: ScanEngine) => { e = x; const l = x.data!.meta.labels.find((k) => k.l === r.label)!; set({ ready: true, name: labelTitle(l.n), ml: l.ml }); solo(); x.layout = st.view; x.names = 'selected'; x.onCursor = read; x.goLabel(l.l); read() }
  const solo = () => { if (!e) return; e.hidden = new Set(st.near ? [] : e.data!.meta.labels.map((l) => l.l)); e.hidden.delete(r.label!); e.sel = r.label!; e.palette(); e.setColours(st.near ? 1 : 0); e.touch() }
  const read = () => { if (!e?.data) return; const w = W[plane()]; set({ at: Math.round(e.cur[w]), max: e.data.meta.dim[w] - 1 }) }
  createEffect(on(() => st.view, (v) => { if (!e) return; e.layout = v; e.reset(); e.goLabel(r.label!); read() }, { defer: true })); createEffect(on(() => st.near, solo, { defer: true }))
  onMount(() => { const key = (k: KeyboardEvent) => { if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((k.target as HTMLElement).tagName) || document.querySelector('dialog[open]')) return; const n = k.shiftKey ? 5 : 1; if (k.key === 'ArrowUp') { k.preventDefault(); e?.slice(plane(), n) } else if (k.key === 'ArrowDown') { k.preventDefault(); e?.slice(plane(), -n) } }; addEventListener('keydown', key); onCleanup(() => removeEventListener('keydown', key)) })
  return {
    tab: 'Checks', state: auto.state, retry: () => void auto.save(true), drop: auto.drop, hints: () => [], blocks: () => VIEWS.filter(([k]) => !st.checks[k]).map(([, t]) => `The ${t.toLowerCase()} plane has not been checked.`),
    place: () => (e?.data ? { vox: [...e.cur] as [number, number, number], text: `${plane()[0]!.toUpperCase()}${plane().slice(1)} slice ${st.at + 1}` } : undefined), jump: (v) => e?.go(v),
    stage: () => <ScanHost id={r.ref} onReady={ready} />,
    tools: () => <><Glide soft label="View" value={st.view} onChange={(v) => set('view', v)} items={[{ value: 'quad', label: 'All' }, { value: 'axial', label: 'Axial' }, { value: 'coronal', label: 'Coronal' }, { value: 'sagittal', label: 'Sagittal' }]} /><span class="row slice-r grow"><Slider label={`${plane()} slice`} text={`${st.at + 1} of ${st.max + 1}`} value={st.at} min={0} max={st.max} step={1} onInput={(v) => e?.setSlice(plane(), v)} /><span class="small num slice-n">{st.at + 1} / {st.max + 1}</span></span><Btn sm aria-pressed={st.near} onClick={() => set('near', !st.near)}><Box />Neighbours</Btn></>,
    panel: () => <div class="col gap4 lb"><div class="col gap1"><h2>{st.name || 'Loading'}</h2><Show when={st.ml}><span class="small muted num">{st.ml < 1 ? `${Math.round(st.ml * 1000)} mm³` : `${st.ml.toFixed(1)} ml`} labelled on this scan</span></Show></div><p class="small">Look at the coloured area in each plane, then tick what holds. Leave a comment on the slice where it does not.</p>
      <ul class="col gap3"><For each={VIEWS}>{([k, t, h]) => <li class="row top"><label class="check grow"><input type="checkbox" checked={!!st.checks[k]} onChange={(x) => { set('checks', k, x.currentTarget.checked); auto.touch() }} /><span class="col" style={{ gap: '1px' }}><b>{t}</b><span class="small muted">{h}</span></span></label><Btn sm kind="plain" onClick={() => set('view', k)}>Look</Btn></li>}</For></ul></div>,
  }
}

/** Where one statement comes from. A link has to be one a learner can open. */
function Cites(p: { of: string; list: Cite[]; set: (l: Cite[]) => void }) {
  const [on, setOn] = createSignal(false), [t, setT] = createSignal(''), [u, setU] = createSignal(''), [err, setErr] = createSignal('')
  const add = (e: Event) => { e.preventDefault(); const text = t().trim(), url = u().trim(); if (!text) { setErr('Name the source.'); return } if (url && !/^https:\/\/\S+$/.test(url)) { setErr('The link has to start with https://'); return } p.set([...p.list, { text, url }]); setT(''); setU(''); setErr(''); setOn(false) }
  return <div class="cites col gap1"><Show when={p.list.length}><ul class="col gap1 small"><For each={p.list}>{(c, i) => <li class="row"><Link2 /><span class="grow trunc">{c.url ? <a class="link" href={c.url} target="_blank" rel="noreferrer">{c.text}</a> : c.text}</span><IconBtn sm label={`Remove the source ${c.text}`} onClick={() => p.set(p.list.filter((_, k) => k !== i()))}><Trash2 /></IconBtn></li>}</For></ul></Show>
    <Show when={on()} fallback={<div class="row"><Btn sm kind="plain" onClick={() => setOn(true)}><Link2 />Add a source</Btn></div>}><form class="col gap1" onSubmit={add}><input class="input" aria-label={`Source for ${p.of}`} placeholder="Name of the source" value={t()} ref={(x) => queueMicrotask(() => x.focus())} onInput={(e) => setT(e.currentTarget.value)} /><input class="input" type="url" aria-label="Link to the source" placeholder="https://" value={u()} onInput={(e) => setU(e.currentTarget.value)} /><Show when={err()}><p class="err" role="alert">{err()}</p></Show><div class="row"><Btn sm type="submit" kind="primary">Add</Btn><Btn sm kind="plain" onClick={() => { setOn(false); setErr('') }}>Cancel</Btn></div></form></Show></div>
}
export function useText(r: ReviewItem): Work {
  const words = (r.type === 'lesson' ? lessonWords : entryWords)(r.ref)!, base = words.base, keys = words.keys.filter(([k]) => base[k] || r.text?.[k])
  const [st, set] = createStore({ text: { ...(r.text ?? {}) } as Record<string, string>, take: { ...(r.checks ?? {}) } as Record<string, boolean | undefined>, cites: { ...(r.cites ?? {}) } as Record<string, Cite[]>, edit: '' })
  const fixed = keys.filter(([k]) => r.text?.[k] !== undefined && r.text[k] !== base[k]), empty = (k: string) => st.text[k] !== undefined && !st.text[k]!.trim()
  /** Samples arrive with their changes. In the live app the reviewer writes them, so the list grows while they type. */
  const changed = () => (__PREVIEW__ ? fixed : keys.filter(([k]) => st.text[k] !== undefined && st.text[k] !== base[k]))
  const auto = autosave(r.id, (x) => { x.text = { ...unwrap(st.text) }; x.checks = { ...unwrap(st.take) } as Record<string, boolean>; if (!__PREVIEW__ && (r.cites || Object.values(st.cites).some((l) => l.length))) x.cites = Object.fromEntries(Object.entries(unwrap(st.cites)).filter(([, l]) => l.length)); if (!__PREVIEW__) for (const k of Object.keys(x.text)) if (empty(k) || x.text[k] === base[k]) { delete x.text[k]; delete x.checks[k] } })
  const type = (k: string, v: string) => { set('text', k, v); if (!__PREVIEW__) set('take', k, true); auto.touch() }
  const say = (k: string, v: boolean) => { set('take', k, st.take[k] === v ? undefined : v); auto.touch() }
  return {
    tab: 'Changes', state: auto.state, retry: () => void auto.save(true), drop: auto.drop, hints: () => (changed().length && changed().every(([k]) => st.take[k] === false) ? ['You turned every change down, so publishing leaves the text as it is.'] : []), blocks: () => [...changed().filter(([k]) => st.take[k] === undefined).map(([, t]) => `"${t}" still needs a yes or a no.`), ...(__PREVIEW__ ? [] : changed().filter(([k]) => empty(k)).map(([, t]) => `"${t}" is empty.`))],
    stage: () => <article class="txt"><h2>{words.title}</h2><For each={keys}>{([k, t]) => { const is = () => changed().some(([c]) => c === k) || (!__PREVIEW__ && st.edit === k)
      return <section classList={{ ch: is(), no: is() && st.take[k] === false, yes: is() && st.take[k] === true }}><h3>{t}</h3><Show when={is()} fallback={<><p>{base[k]}</p><Show when={!__PREVIEW__}><div class="row"><Btn sm kind="plain" onClick={() => set('edit', k)}><Pencil />Edit</Btn></div></Show></>}>
        <Show when={st.edit === k} fallback={<p><For each={diff(base[k] ?? '', st.text[k] ?? '')}>{(b) => b.k === 'in' ? <ins>{b.t}</ins> : b.k === 'out' ? <del>{b.t}</del> : b.t}</For></p>}><textarea class="input" rows="4" aria-label={`New text for ${t}`} value={st.text[k] ?? base[k]} ref={(x) => queueMicrotask(() => x.focus())} onInput={(e) => type(k, e.currentTarget.value)} /></Show>
        <div class="row wrap"><Btn sm aria-pressed={st.take[k] === true} onClick={() => say(k, true)}><Check />Take it</Btn><Btn sm aria-pressed={st.take[k] === false} onClick={() => say(k, false)}><X />Keep the old text</Btn><Btn sm kind="plain" onClick={() => set('edit', st.edit === k ? '' : k)}><Pencil />{st.edit === k ? 'Done' : 'Edit'}</Btn></div></Show><Show when={!__PREVIEW__}><Cites of={t} list={st.cites[k] ?? []} set={(l) => { set('cites', k, l); auto.touch() }} /></Show></section> }}</For></article>,
    tools: () => <span class="small muted">Green words are new, struck words go away.</span>,
    panel: () => <Show when={__PREVIEW__ || changed().length} fallback={<div class="state"><Pencil /><h3>No changes</h3><p class="muted">Read the text. Edit what is wrong, or approve it as it is.</p></div>}><ul class="lm"><For each={changed()}>{([k, t]) => <li><span class="lrow">{st.take[k] === undefined ? <CircleAlert /> : st.take[k] ? <Check class="ok" /> : <Minus />}<span class="grow">{t}</span><span class="small muted">{st.take[k] === undefined ? 'Undecided' : st.take[k] ? 'New text' : 'Old text'}</span></span></li>}</For></ul></Show>,
  }
}
