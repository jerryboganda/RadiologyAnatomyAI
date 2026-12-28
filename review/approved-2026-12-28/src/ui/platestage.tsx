/** A photograph you can pan, zoom, name and look at in depth. Shared by the viewer, the practice runner and the plate editor. */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { type Plate, plateSrc } from '../content/plates'
import { clamp, run, Spring } from '../lib/motion'

export type PlateMode = 'flat' | 'tilt' | 'side' | 'red'
export type PlateApi = { fit: () => void; zoomBy: (f: number) => void; to: (i: number) => void }
type Pin = { n: string; x: number; y: number; ok?: boolean; bad?: boolean }

export function PlateStage(p: {
  plate: Pick<Plate, 'id' | 'title' | 'w' | 'h'>; pins: Pin[]; mode?: PlateMode; swap?: boolean
  /** all: names in the margins; sel: only the chosen one; none: dots only */
  names: 'all' | 'sel' | 'none'; sel: number; onSel: (i: number) => void
  onMove?: (i: number, x: number, y: number, done: boolean) => void; onAdd?: (x: number, y: number) => void
  api?: (a: PlateApi) => void; label?: string
}) {
  let host!: HTMLDivElement, inner!: HTMLDivElement, layer!: HTMLDivElement, lines!: SVGSVGElement, right: HTMLImageElement | undefined
  const X = new Spring(0, 0, 260, 32), Y = new Spring(0, 0, 260, 32), S = new Spring(1, 1, 260, 32)
  const [wide, setWide] = createSignal(true), [seen, setSeen] = createSignal(false), [bad, setBad] = createSignal(false)
  let W = 1, H = 1, base = 1, fitted = true, live: (() => void) | undefined, first = true
  // read once per change: these are used from the frame loop, where reading a prop directly would build a new memo each time
  const mode = createMemo(() => p.mode ?? 'flat'), how = createMemo(() => p.names), pins = createMemo(() => p.pins), margins = createMemo(() => how() === 'all' && wide() && pins().length > 0)

  function fitTo(jump = false) {
    const m = margins() ? 176 : 0
    base = Math.min((W - m * 2) / p.plate.w, (H - 24) / p.plate.h); if (base <= 0) return
    fitted = true; aim((W - p.plate.w * base) / 2, (H - p.plate.h * base) / 2, base, jump)
  }
  function aim(x: number, y: number, s: number, jump = false) { const f = (k: Spring, v: number) => (jump ? k.jump(v) : (k.to = v)); f(S, s); f(X, x); f(Y, y); wake() }
  const wake = () => { live ??= run((dt) => { const a = X.step(dt), b = Y.step(dt), c = S.step(dt); draw(); if (a || b || c) return true; live = undefined; return false }) }
  const hold = (x: number, y: number, s: number) => { const w = p.plate.w * s, h = p.plate.h * s, e = 60; return [w < W ? (W - w) / 2 : clamp(x, W - w - e, e), h < H ? (H - h) / 2 : clamp(y, H - h - e, e)] as const }
  function zoomAt(f: number, cx: number, cy: number, jump = false) { const s = clamp(S.to * f, base * 0.9, base * 9), k = s / S.to; const [x, y] = hold(cx - (cx - X.to) * k, cy - (cy - Y.to) * k, s); fitted = s <= base * 1.01; aim(x, y, s, jump) }
  const at = (i: number) => ({ x: X.x + (pins()[i]!.x / 100) * p.plate.w * S.x, y: Y.x + (pins()[i]!.y / 100) * p.plate.h * S.x })

  function draw() {
    if (!inner) return
    inner.style.transform = `translate(${X.x}px, ${Y.x}px) scale(${S.x})`
    const dots = layer.children, names = [...host.querySelectorAll<HTMLElement>('.pl-n')]
    for (let i = 0; i < pins().length; i++) { const q = at(i); (dots[i] as HTMLElement | undefined)?.style.setProperty('transform', `translate(${q.x}px, ${q.y}px)`) }
    let d = ''
    if (margins()) {
      const mid = X.x + (p.plate.w * S.x) / 2, L = names.map((el) => { const i = +el.dataset.i!, q = at(i); return { el, i, ...q, w: el.offsetWidth, l: q.x < mid, off: q.x < 0 || q.x > W || q.y < 0 || q.y > H } })
      for (const s of [true, false]) {
        const col = L.filter((o) => o.l === s && !o.off).sort((a, b) => a.y - b.y); let y = 8
        const pos = col.map((o) => (y = Math.max(y, o.y - 14)) && ((y += 31), y - 31)); let over = y + 4 - H
        for (let k = pos.length - 1; k >= 0 && over > 0; k--) { pos[k]! -= over; if (k && pos[k]! - 31 > pos[k - 1]!) break }
        for (let k = pos.length - 2; k >= 0; k--) pos[k] = Math.min(pos[k]!, pos[k + 1]! - 31)
        over = 0
        col.forEach((o, k) => { const x = s ? 12 : W - 12 - o.w, ex = s ? 12 + o.w + 6 : W - 18 - o.w; o.el.style.transform = `translate(${x}px, ${pos[k]}px)`; o.el.style.opacity = '1'; d += `M${ex} ${pos[k]! + 14}L${ex + (s ? 14 : -14)} ${pos[k]! + 14}L${o.x} ${o.y}` })
      }
      for (const o of L) if (o.off) o.el.style.opacity = '0'
    } else for (const el of names) { const q = at(+el.dataset.i!), w = el.offsetWidth; el.style.transform = `translate(${clamp(q.x + 14, 6, W - w - 6)}px, ${q.y > H - 60 ? q.y - 42 : q.y + 12}px)`; el.style.opacity = '1' }
    lines.firstElementChild!.setAttribute('d', d)
  }

  // pointer: drag to pan, two fingers to zoom, and in depth mode crossing the picture swaps the two eyes
  const pts = new Map<number, { x: number; y: number }>(); let moved = 0, gap = 0, grab = -1
  const rel = (e: PointerEvent | WheelEvent | MouseEvent) => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const eye = (x: number) => { if (right) right.style.opacity = Math.floor(clamp(x / W) * 9.99) % 2 ? '1' : '0' }
  const pct = (q: { x: number; y: number }) => [clamp(((q.x - X.x) / (p.plate.w * S.x)) * 100, 0, 100), clamp(((q.y - Y.x) / (p.plate.h * S.x)) * 100, 0, 100)] as const
  const down = (e: PointerEvent) => { if (mode() === 'side') return; const b = (e.target as HTMLElement).closest<HTMLElement>('.pl-d'); grab = b && p.onMove ? +b.dataset.i! : -1; if (b && !p.onMove) return; host.setPointerCapture(e.pointerId); pts.set(e.pointerId, rel(e)); moved = 0; if (pts.size === 2) { const [a, c] = [...pts.values()]; gap = Math.hypot(a!.x - c!.x, a!.y - c!.y) } }
  const move = (e: PointerEvent) => {
    const q = rel(e), o = pts.get(e.pointerId)
    if (mode() === 'tilt' && (e.pointerType === 'mouse' || (o && fitted))) eye(q.x)
    if (!o) return
    moved += Math.abs(q.x - o.x) + Math.abs(q.y - o.y); pts.set(e.pointerId, q)
    if (grab >= 0) { if (moved > 3) { const [x, y] = pct(q); p.onMove!(grab, x, y, false); draw() } return }
    if (pts.size === 2) { const [a, c] = [...pts.values()], g = Math.hypot(a!.x - c!.x, a!.y - c!.y); zoomAt(g / (gap || g), (a!.x + c!.x) / 2, (a!.y + c!.y) / 2, true); gap = g; return }
    if (S.to > base * 1.01 || p.plate.w * S.to > W) { fitted = false; const [x, y] = hold(X.to + q.x - o.x, Y.to + q.y - o.y, S.to); aim(x, y, S.to, true) }
  }
  const up = (e: PointerEvent) => { const q = pts.get(e.pointerId); pts.delete(e.pointerId); if (!q) return; if (grab >= 0) { const [x, y] = pct(q); if (moved > 3) p.onMove!(grab, x, y, true); p.onSel(grab); grab = -1; return } if (moved < 6 && e.type === 'pointerup') { if (p.onAdd) { const [x, y] = pct(q); if (q.x > X.x && q.x < X.x + p.plate.w * S.x) p.onAdd(x, y) } else p.onSel(-1) } }
  const wheel = (e: WheelEvent) => { if (mode() === 'side') return; e.preventDefault(); const q = rel(e); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.011 : 0.0016)), q.x, q.y) }
  const key = (e: KeyboardEvent) => {
    const step = 70, k = e.key
    const on1 = (document.activeElement as HTMLElement)?.closest<HTMLElement>('.pl-d')
    if (on1 && p.onMove && k.startsWith('Arrow')) { e.preventDefault(); const i = +on1.dataset.i!, d = e.shiftKey ? 1 : 0.2, q = p.pins[i]!; p.onMove(i, clamp(q.x + (k === 'ArrowRight' ? d : k === 'ArrowLeft' ? -d : 0), 0, 100), clamp(q.y + (k === 'ArrowDown' ? d : k === 'ArrowUp' ? -d : 0), 0, 100), true); draw(); return }
    if (k === '+' || k === '=') zoomAt(1.4, W / 2, H / 2); else if (k === '-') zoomAt(1 / 1.4, W / 2, H / 2); else if (k === '0') fitTo()
    else if (k.startsWith('Arrow') && !fitted) { const [x, y] = hold(X.to + (k === 'ArrowLeft' ? step : k === 'ArrowRight' ? -step : 0), Y.to + (k === 'ArrowUp' ? step : k === 'ArrowDown' ? -step : 0), S.to); aim(x, y, S.to) } else return
    e.preventDefault()
  }
  onMount(() => {
    const ro = new ResizeObserver(() => { W = host.clientWidth; H = host.clientHeight; setWide(W > 760); if (fitted || first) fitTo(first); else { const [x, y] = hold(X.to, Y.to, S.to); aim(x, y, S.to, true) } first = false })
    ro.observe(host); host.addEventListener('wheel', wheel, { passive: false })
    p.api?.({ fit: () => fitTo(), zoomBy: (f) => zoomAt(f, W / 2, H / 2), to: (i) => { if (fitted || !p.pins[i]) return; const q = p.pins[i]!, [x, y] = hold(W / 2 - (q.x / 100) * p.plate.w * S.to, H / 2 - (q.y / 100) * p.plate.h * S.to, S.to); aim(x, y, S.to) } })
    onCleanup(() => { ro.disconnect(); live?.() })
  })
  createEffect(on(() => [p.names, p.sel, p.pins.length, p.pins.map((q) => q.n).join(), mode()], () => queueMicrotask(() => (fitted ? fitTo() : 0, wake()))))
  createEffect(on(() => p.pins.map((q) => `${q.x},${q.y}`).join(), () => wake(), { defer: true }))
  createEffect(on(() => p.plate.id, () => { setSeen(false); setBad(false); first = true; if (host?.clientWidth) { fitTo(true); first = false } }))
  const pic = (v: '' | 'r') => <img src={plateSrc(p.plate.id, v)} alt="" draggable={false} width={p.plate.w} height={p.plate.h} onLoad={() => v || setSeen(true)} onError={() => v || setBad(true)} />
  return <div ref={host} class="pl" classList={{ free: !!p.onMove }} data-mode={mode()} tabIndex={0} role="group" aria-label={p.label ?? `${p.plate.title}. Plus and minus zoom, arrow keys move.`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} onDblClick={(e) => { const q = rel(e); if (!p.onAdd) fitted ? zoomAt(2.4, q.x, q.y) : fitTo() }}>
    <Show when={mode() === 'side'}><div class="pl-two" classList={{ swap: p.swap }}>{pic('')}{pic('r')}</div></Show>
    <div ref={inner} class="pl-in" hidden={mode() === 'side'} style={{ width: `${p.plate.w}px`, height: `${p.plate.h}px`, 'background-image': `url(${plateSrc(p.plate.id, 't')})` }}>
      <Show when={mode() === 'red'} fallback={<>{pic('')}<Show when={mode() === 'tilt'}><img ref={right} class="pl-r" src={plateSrc(p.plate.id, 'r')} alt="" draggable={false} width={p.plate.w} height={p.plate.h} /></Show></>}><span class="ana l">{pic('')}</span><span class="ana r">{pic('r')}</span></Show>
    </div>
    <svg ref={lines} class="pl-s" aria-hidden="true"><path /></svg>
    <div ref={layer} class="pl-p" hidden={mode() === 'side'}><For each={p.pins}>{(q, i) => <button type="button" class="pl-d" data-i={i()} classList={{ on: p.sel === i(), ok: q.ok, bad: q.bad }} aria-label={p.names === 'none' ? `Landmark ${i() + 1}` : q.n} aria-pressed={p.sel === i()} onClick={(e) => { e.stopPropagation(); if (!p.onMove) p.onSel(i()) }}><i /></button>}</For></div>
    <Show when={mode() !== 'side'}><Show when={margins()} fallback={<Show when={p.names !== 'none' && p.pins[p.sel]}><span class="pl-n on" data-i={p.sel}>{p.pins[p.sel]!.n || 'New landmark'}</span></Show>}><For each={p.pins}>{(q, i) => <button type="button" class="pl-n" data-i={i()} classList={{ on: p.sel === i() }} tabIndex={-1} onClick={(e) => { e.stopPropagation(); p.onSel(i()) }} onPointerDown={(e) => e.stopPropagation()}>{q.n || 'New landmark'}</button>}</For></Show></Show>
    <Show when={!seen() && !bad()}><span class="vh" role="status">Loading the photograph</span></Show>
    <Show when={bad()}><p class="pl-bad" role="alert">This photograph did not load. Check the connection and open it again.</p></Show>
  </div>
}
