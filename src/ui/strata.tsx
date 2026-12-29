/**
 * Signature control: a core sample of the body. Drag down through it and the body peels in the same order;
 * layers already passed slide out of the core, and the label of the current layer rides beside the handle.
 */
import { createEffect, createMemo, For, onCleanup, onMount } from 'solid-js'
import { bandAt, BANDS, PEEL_MAX } from '../lib/body'
import { clamp, run, Spring } from '../lib/motion'
import { av, change } from '../lib/view'

export function Strata() {
  let el!: HTMLDivElement, handle!: HTMLDivElement, tag!: HTMLDivElement
  const y = new Spring(av.peel, av.peel, 420, 38), kick = new Spring(0, 0, 300, 18)
  let dragging = false, stop: (() => void) | undefined
  const band = createMemo(() => bandAt(av.peel))
  const paint = () => {
    const h = el.clientHeight, v = ((y.x + 0.5) / BANDS.length) * h
    handle.style.transform = `translateY(${v}px)`; tag.style.transform = `translateY(${clamp(v, 10, h - 10)}px)`
    el.querySelectorAll<HTMLElement>('.core-b').forEach((b, i) => { const out = clamp(y.x - i), t = out * out * (3 - 2 * out); b.style.transform = `translateX(${t * -15 - (Math.abs(i - y.x) < 1 ? kick.x : 0)}px) scaleX(${1 - t * 0.45})`; b.style.opacity = String(1 - t * 0.62) })
  }
  const go = () => { stop ??= run((dt) => { const a = y.step(dt), b = kick.step(dt); paint(); if (!a && !b) stop = undefined; return a || b }) }
  createEffect(() => { const v = av.peel; y.to = v; if (dragging) y.x = v; go() })
  createEffect((was: number | undefined) => { const b = band(); if (was !== undefined && was !== b) { kick.v = 46; go(); if (dragging && matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(4) } return b })
  const at = (e: PointerEvent) => { const r = el.getBoundingClientRect(); return clamp(((e.clientY - r.top) / r.height) * BANDS.length - 0.5, 0, PEEL_MAX) }
  const set = (v: number) => change((a) => { a.peel = clamp(v, 0, PEEL_MAX) }, 'peel')
  const down = (e: PointerEvent) => { if (e.button) return; el.setPointerCapture(e.pointerId); const v = at(e); if (Math.abs(v - av.peel) < 0.5) dragging = true; set(v); requestAnimationFrame(() => { dragging = true }) }
  const move = (e: PointerEvent) => { if (el.hasPointerCapture(e.pointerId)) set(at(e)) }
  // let go near the middle of a block and it settles there, so a layer is either whole or gone
  const up = () => { dragging = false; const n = Math.round(av.peel); if (Math.abs(n - av.peel) < 0.17) set(n) }
  const key = (e: KeyboardEvent) => { const d = { ArrowDown: 0.25, ArrowRight: 0.25, ArrowUp: -0.25, ArrowLeft: -0.25, PageDown: 1, PageUp: -1 }[e.key]; if (d !== undefined) { e.preventDefault(); set(Math.abs(d) === 1 ? Math.round(av.peel) + d : av.peel + d) } else if (e.key === 'Home') { e.preventDefault(); set(0) } else if (e.key === 'End') { e.preventDefault(); set(PEEL_MAX) } }
  onMount(() => { const ro = new ResizeObserver(paint); ro.observe(el); paint(); onCleanup(() => { ro.disconnect(); stop?.() }) })
  return <div class="strata">
    <div ref={el} class="core" role="slider" tabIndex={0} aria-orientation="vertical" aria-label="Depth: peel the body layer by layer" aria-valuemin={0} aria-valuemax={PEEL_MAX} aria-valuenow={Math.round(av.peel * 100) / 100} aria-valuetext={BANDS[band()]!.label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
      <For each={BANDS}>{(b) => <div class="core-b" style={{ '--b': `var(${b.token})` }} />}</For>
      <div ref={handle} class="core-h"><i /></div>
    </div>
    <div ref={tag} class="core-t glass" aria-hidden="true"><div class="core-r" style={{ '--i': band() }}><For each={BANDS}>{(b) => <span>{b.label}</span>}</For></div></div>
  </div>
}
