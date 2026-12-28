import { useLocation, useSearchParams } from '@solidjs/router'
import { ArrowLeftRight, Bookmark, Camera, Copy, Ellipsis, EyeOff, Focus, FlipHorizontal2, Layers, Link2, Move3d, Redo2, RotateCcw, Scissors, Spline, Sun, Undo2, X } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { ACTIONS, atlas, freshView } from '../engine/atlas'
import { api } from '../lib/api'
import { attachmentsOf, B, BANDS, bodyReady, fullName, type Region, REGIONS, regionLabel, SYSTEMS, topicOf, topics } from '../lib/body'
import { db, newId } from '../lib/db'
import { lens } from '../lib/glass'
import { secret, setContext, setTitle, tutorOpen, voiceOpen } from '../lib/ui'
import { av, canRedo, canUndo, change, engine, openView, packView, progress, quiet, redo, regionIds, setView, show, startAtlas, undo, useStage, visited } from '../lib/view'
import { attempt, Btn, Dialog, Field, Glide, IconBtn, Menu, Slider, Switch, toast } from '../ui/kit'
import { Inspector } from '../ui/inspector'
import { Strata } from '../ui/strata'

const AXES = [{ value: 'z' as const, label: 'Axial', lo: 0, hi: 1.76 }, { value: 'y' as const, label: 'Coronal', lo: -0.18, hi: 0.18 }, { value: 'x' as const, label: 'Sagittal', lo: -0.32, hi: 0.32 }]
export default function Atlas() {
  setTitle('Atlas'); useStage('full')
  const [q, setQ] = useSearchParams<{ s?: string; region?: string; v?: string }>(), loc = useLocation()
  let tray!: HTMLElement, tools!: HTMLDivElement, hov!: HTMLDivElement, pin!: HTMLDivElement
  const wide = matchMedia('(min-width: 1180px)').matches
  const [layers, setLayers] = createSignal(wide), [strip, setStrip] = createSignal<'' | 'section' | 'explode'>(''), [hovId, setHov] = createSignal(-1), [saving, setSaving] = createSignal(false), [vname, setVname] = createSignal(''), [verr, setVerr] = createSignal(''), [busy, setBusy] = createSignal(false)
  const sel = createMemo(() => (av.selected.length ? topicOf(av.selected[0]!) : undefined))
  const small = () => innerWidth < 900

  // the address decides what is on stage: a link to a structure, a region or a saved view
  createEffect(on([() => loc.search, bodyReady], () => {
    if (!bodyReady()) return
    untrack(() => {
      if (q.v) { if (!openView(q.v)) toast('That view link is damaged, so the whole body is shown instead.', { bad: true }); return }
      const reg = REGIONS.find((r) => r.id === q.region)?.id as Region | undefined
      if (q.s && topics.has(q.s)) { if (av.selected[0] === undefined || topicOf(av.selected[0])?.slug !== q.s) { const deep = B[topics.get(q.s)!.ids[0]!]!.band; setView({ peel: Math.max(2, Math.min(deep, 5)) }); show([q.s]) } }
      else if (reg) { setView({ region: reg, peel: 2 }); atlas().frame(regionIds(reg), { pad: 1.15 }) }
      else if (!av.selected.length) { setView({ peel: 2 }); atlas().frame([], { pad: 1.2 }) }
    })
  }))
  createEffect(on(sel, (t) => { if (!t) { setContext({ kind: 'atlas', title: '3D atlas' }); return } setContext({ kind: 'atlas', title: t.name, ref: t.slug }); visited({ ref: t.slug, title: t.name, kind: '3D structure', href: `/atlas?s=${t.slug}` }) }))

  onMount(() => {
    const offs = [lens(tools), lens(tray)]
    const wire = () => {
      const a = atlas(); a.locked = false; a.setSpin(0)
      a.onPick = (id, e, long) => {
        if (id < 0) { if (av.selected.length) change((v) => { v.selected = [] }); return }
        const more = e.shiftKey || e.ctrlKey || e.metaKey
        change((v) => { if (more) v.selected = v.selected.includes(id) ? v.selected.filter((i) => i !== id) : [...v.selected, id]; else { v.selected = [id]; if (long) v.isolate = v.isolate.length ? [] : [id] } })
        if (long) navigator.vibrate?.(8)
      }
      a.onHover = (id, x, y) => { if (id !== hovId()) setHov(id); if (id >= 0) hov.style.transform = `translate(${x + 14}px, ${y + 16}px)` }
      a.onFrame = () => { const id = av.selected[0]; if (id === undefined || !pin) return; const s = a.project(id); pin.style.transform = `translate(${s.x}px, ${s.y}px)`; pin.style.opacity = s.on ? '1' : '0'; pin.classList.toggle('flip', s.x + 22 + (pin.firstElementChild as HTMLElement).offsetWidth > innerWidth && s.x > innerWidth / 2) }
      offs.push(() => { a.onPick = a.onHover = a.onFrame = undefined; a.hover(-1) })
    }
    createEffect(on(bodyReady, (r) => r && untrack(wire)))
    const key = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || document.querySelector('dialog[open]')) return
      const c = e.ctrlKey || e.metaKey
      if (c && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() } else if (c && e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
      else if (c) return
      else if (e.key === 'i') isolate(); else if (e.key === 'h') hide(); else if (e.key === 'x') change((v) => { v.xray = !v.xray }); else if (e.key === 'l') setLayers(!layers()); else if (e.key === 'Escape' && av.selected.length) change((v) => { v.selected = [] }); else if (e.key === '0') reset()
    }
    addEventListener('keydown', key); offs.push(() => removeEventListener('keydown', key))
    onCleanup(() => { offs.forEach((f) => f()); quiet((v) => { v.section = null; v.explode = 0 }) })
  })
  // keep the body centred in what the panels leave free
  createEffect(() => { const open = av.selected.length > 0 || tutorOpen(), l = layers(); if (!bodyReady()) return; const s = small(); atlas().setInsets(s ? { l: 0, r: 0, t: 60, b: open ? innerHeight * 0.44 : 150 } : { l: 100 + (l ? 250 : 0), r: open ? 400 : 80, t: 70, b: 80 }) })

  const isolate = () => { if (av.isolate.length) change((v) => { v.isolate = [] }); else if (av.selected.length) { change((v) => { v.isolate = [...v.selected] }); atlas().frame([...av.selected], { pad: 1.5 }) } }
  const hide = () => av.selected.length && change((v) => { v.hidden = [...new Set([...v.hidden, ...v.selected])]; v.selected = [] })
  const reset = () => { const keep = av.peel; change((v) => Object.assign(v, freshView(), { peel: Math.min(keep, 2) })); setStrip(''); setQ({ s: undefined, region: undefined, v: undefined }, { replace: true }); atlas().frame([], { pad: 1.2 }) }
  const link = () => `${(globalThis as { strataOrigin?: string }).strataOrigin ?? location.origin}/atlas?v=${packView()}`
  const copy = async () => { try { await navigator.clipboard.writeText(link()); toast('Link copied. It opens exactly this view.') } catch { toast('This browser blocked the clipboard. Copy the address after opening the view.', { bad: true }); setQ({ v: packView(), s: undefined, region: undefined }) } }
  const shoot = () => { const a = atlas(); a.draw(); a.canvas.toBlob((b) => { if (!b) return; const u = URL.createObjectURL(b), l = document.createElement('a'); l.href = u; l.download = `strata-${sel()?.slug ?? 'atlas'}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000) }) }
  const save = async () => { const n = vname().trim(); if (!n) { setVerr('Give the view a name.'); return } if (db.views.some((v) => v.title.toLowerCase() === n.toLowerCase())) { setVerr('You already have a view with this name.'); return } setBusy(true); if (await attempt(() => api.commit('view', (d) => { d.views.unshift({ id: newId('v'), title: n, at: Date.now(), query: '', view: packView() }) }), false)) { setSaving(false); setVname('') } setBusy(false) }
  const att = () => av.attachments.length > 0
  const toggleAtt = () => change((v) => { v.attachments = att() ? [] : (sel() ? attachmentsOf(sel()!) : B.filter((s) => s.sys === 'attachment' && (v.region === 'all' || s.reg === v.region))).map((s) => s.i); if (!att() && v.peel < 6) v.peel = v.selected.length ? v.peel : 7 })
  const ax = () => AXES.find((a) => a.value === av.section?.axis) ?? AXES[0]!
  const openStrip = (s: 'section' | 'explode') => { const on = strip() === s; setStrip(on ? '' : s); if (s === 'section') change((v) => { v.section = on ? null : { axis: 'z', at: sel() ? B[v.selected[0]!]!.c[2] : 1.2, flip: false } }); else if (on) change((v) => { v.explode = 0 }); else change((v) => { v.explode = 0.35 }) }
  const more = () => [
    ...(small() ? [{ label: 'Section', icon: () => <Scissors />, on: () => openStrip('section') }, { label: 'Pull apart', icon: () => <Move3d />, on: () => openStrip('explode') }, { label: att() ? 'Hide muscle attachments' : 'Show muscle attachments', icon: () => <Spline />, on: toggleAtt }, 'line' as const] : []),
    { label: 'Save this view', icon: () => <Bookmark />, on: () => { setVerr(''); setVname(sel()?.name ?? ''); setSaving(true) } }, { label: 'Copy a link to this view', icon: () => <Link2 />, on: () => void copy() }, { label: 'Download as picture', icon: () => <Camera />, on: shoot }, 'line' as const,
    { label: 'Show variants', icon: () => <Copy />, checked: av.variants, on: () => change((v) => { v.variants = !v.variants }) }, { label: 'Colour muscles by action', icon: () => <Sun />, checked: av.mode === 'action', on: () => change((v) => { v.mode = v.mode === 'action' ? 'tissue' : 'action'; if (v.mode === 'action' && (v.peel < 2 || v.peel > 3)) v.peel = 2 }) },
    ...(db.views.length ? ['line' as const, ...db.views.slice(0, 6).map((x) => ({ label: x.title, icon: () => <Bookmark />, on: () => openView(x.view) }))] : []),
  ]
  return <main class="page over">
    <h1 class="vh">3D atlas</h1>
    <Show when={engine() === 'loading' || engine() === 'idle'}><div class="load-body glass" role="status"><span>Loading the body</span><span class="meter" style={{ '--p': progress().done / progress().total }}><i /></span></div></Show>
    <Show when={engine() === 'failed' || engine() === 'lost'}><div class="load-body bad panel" role="alert"><h2>{engine() === 'lost' ? 'The graphics driver reset' : 'The 3D body did not load'}</h2><p class="muted">{engine() === 'lost' ? 'Reload the page to draw the body again. Your work is saved.' : progress().error || 'Something stopped the download.'}</p><Btn kind="primary" onClick={() => (engine() === 'lost' ? location.reload() : void startAtlas())}>{engine() === 'lost' ? 'Reload' : 'Try again'}</Btn></div></Show>
    <section ref={tray} class="tray glass" classList={{ shut: !layers() }} aria-label="Layers" inert={!layers()}>
      <div class="tray-in">
        <div class="row between"><h2 class="tray-t">Layers</h2><IconBtn sm label="Close layers" keys="L" onClick={() => setLayers(false)}><X /></IconBtn></div>
        <label class="field-l vh" for="reg">Region</label><select id="reg" class="input" value={av.region} onChange={(e) => { const r = e.currentTarget.value as Region | 'all'; change((v) => { v.region = r; v.selected = []; v.isolate = [] }); atlas().frame(r === 'all' ? [] : regionIds(r), { pad: 1.15 }) }}><option value="all">Whole body</option><For each={REGIONS}>{(r) => <option value={r.id}>{r.label}</option>}</For></select>
        <ul class="tray-l"><For each={SYSTEMS}>{(s) => { const on = () => s.sys.some((k) => av.systems[k] !== false); const flip = () => change((v) => { const n = !on(); for (const k of s.sys) v.systems[k] = n }); return <li class="row"><span class="swatch" style={{ '--sw': `var(${s.token})` }} /><button type="button" class="grow tray-n" data-tip="Show only this" onClick={() => change((v) => { const only = SYSTEMS.every((x) => x === s ? x.sys.some((k) => v.systems[k] !== false) : x.sys.every((k) => v.systems[k] === false)); for (const x of SYSTEMS) for (const k of x.sys) v.systems[k] = only || x === s })}>{s.label}</button><Switch label={s.label} on={on()} onChange={flip} /></li> }}</For></ul>
        <Show when={av.mode === 'action'}><ul class="tray-l act"><For each={ACTIONS}>{(a) => <li class="row small"><span class="swatch" style={{ '--sw': `var(${a.token})` }} />{a.label}</li>}</For></ul></Show>
        <Show when={av.hidden.length}><Btn sm wide onClick={() => change((v) => { v.hidden = [] })}>Show {av.hidden.length} hidden</Btn></Show>
      </div>
    </section>
    <div class="depth" classList={{ aside: av.selected.length > 0 || tutorOpen() }}><Strata /></div>
    <Show when={strip()}><div class="strip glass">
      <Show when={strip() === 'section' && av.section} fallback={<><span class="small strip-l">Pull apart</span><Slider label="Pull apart" min={0} max={1} value={av.explode} text={`${Math.round(av.explode * 100)}%`} onInput={(x) => change((v) => { v.explode = x }, 'explode')} /></>}>
        <Glide label="Plane" value={av.section!.axis} onChange={(x) => change((v) => { const a = AXES.find((k) => k.value === x)!; v.section = { axis: x, at: x === 'z' ? 1.2 : (a.lo + a.hi) / 2, flip: false } })} items={AXES.map((a) => ({ value: a.value, label: a.label }))} />
        <Slider label="Position of the cut" min={ax().lo} max={ax().hi} value={av.section!.at} onInput={(x) => change((v) => { v.section!.at = x }, 'cut')} /><IconBtn label="Look at the other side" onClick={() => change((v) => { v.section!.flip = !v.section!.flip })}><FlipHorizontal2 /></IconBtn>
      </Show><IconBtn label="Close" onClick={() => openStrip(strip() as 'section')}><X /></IconBtn></div></Show>
    <div ref={tools} class="tools glass" role="toolbar" aria-label="Atlas tools">
      <IconBtn label="Layers" keys="L" on={layers()} onClick={() => setLayers(!layers())}><Layers /></IconBtn><span class="sep" />
      <IconBtn label="Undo" keys="Ctrl Z" disabled={!canUndo()} onClick={undo}><Undo2 /></IconBtn><IconBtn label="Redo" keys="Ctrl Y" class="desk" disabled={!canRedo()} onClick={redo}><Redo2 /></IconBtn><span class="sep" />
      <IconBtn label={av.isolate.length ? 'Show everything again' : 'Isolate'} keys="I" on={av.isolate.length > 0} disabled={!av.selected.length && !av.isolate.length} onClick={isolate}><Focus /></IconBtn>
      <IconBtn label="Hide" keys="H" disabled={!av.selected.length} onClick={hide}><EyeOff /></IconBtn>
      <IconBtn label="See through" keys="X" on={av.xray} onClick={() => change((v) => { v.xray = !v.xray })}><ArrowLeftRight /></IconBtn>
      <IconBtn label="Section" class="desk" on={strip() === 'section'} onClick={() => openStrip('section')}><Scissors /></IconBtn><IconBtn label="Pull apart" class="desk" on={strip() === 'explode'} onClick={() => openStrip('explode')}><Move3d /></IconBtn>
      <IconBtn label={sel()?.sys === 'muscle' ? 'Origin and insertion' : 'Muscle attachments'} class="desk" on={att()} onClick={toggleAtt}><Spline /></IconBtn><span class="sep" />
      <IconBtn label="Start again" keys="0" onClick={reset}><RotateCcw /></IconBtn>
      <Menu label="More" items={more} trigger={(t) => <IconBtn {...t} label="More"><Ellipsis /></IconBtn>} />
    </div>
    <div class="labels" aria-hidden="true" classList={{ secret: secret() }}><div ref={hov} class="hov" classList={{ on: hovId() >= 0 && !av.selected.includes(hovId()) }}>{hovId() >= 0 && B[hovId()] ? fullName(B[hovId()]!) : ''}</div><Show when={av.selected.length}><div ref={pin} class="pin"><span>{fullName(B[av.selected[0]!]!)}</span></div></Show></div>
    <p class="vh" aria-live="polite">{secret() ? 'A structure is highlighted' : sel() ? `${sel()!.name} selected` : `${BANDS[Math.min(7, Math.floor(av.peel))]!.label}, ${av.region === 'all' ? 'whole body' : regionLabel(av.region as Region)}`}</p>
    <Show when={!secret() && !(small() && (tutorOpen() || voiceOpen()))}><Inspector onClose={() => change((v) => { v.selected = [] })} /></Show>
    <Dialog open={saving()} onClose={() => setSaving(false)} title="Save this view" footer={<><Btn onClick={() => setSaving(false)}>Cancel</Btn><Btn kind="primary" busy={busy()} onClick={save}>Save view</Btn></>}>
      <Field id="vn" label="Name" error={verr()} hint="Find it again under More, or share its link."><input id="vn" class="input" value={vname()} aria-invalid={!!verr()} aria-describedby={verr() ? 'vn-e' : 'vn-h'} maxlength="60" onInput={(e) => { setVname(e.currentTarget.value); setVerr('') }} onKeyDown={(e) => e.key === 'Enter' && void save()} /></Field>
    </Dialog>
  </main>
}
