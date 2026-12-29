import { A } from '@solidjs/router'
import { AlertCircle, Check, RotateCw, WifiOff, X } from 'lucide-solid'
import { createEffect, createSignal, createUniqueId, For, type JSX, Match, on, onCleanup, onMount, type ParentProps, Show, splitProps, Switch as Sw } from 'solid-js'
import { Portal } from 'solid-js/web'
import type { ApiError, Query } from '../lib/api'
import { run, Spring } from '../lib/motion'
import { isReduced } from '../lib/settings'

type BtnProps = JSX.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'danger'; sm?: boolean; wide?: boolean; busy?: boolean; href?: string; tip?: string }
export function Btn(p: BtnProps) {
  const [l, r] = splitProps(p, ['kind', 'sm', 'wide', 'busy', 'children', 'class', 'href', 'tip', 'onClick'])
  const cls = () => `btn ${l.kind ?? ''} ${l.sm ? 'sm' : ''} ${l.wide ? 'wide' : ''} ${l.class ?? ''}`
  return (
    <Show when={l.href} fallback={
      <button type="button" {...r} class={cls()} data-tip={l.tip} aria-busy={l.busy || undefined} onClick={(e) => { if (l.busy) { e.preventDefault(); return } (l.onClick as ((e: MouseEvent) => void) | undefined)?.(e) }}>
        <span class="lbl">{l.children}</span><Show when={l.busy}><span class="busy"><span class="spin" /></span></Show>
      </button>
    }><A href={l.href!} class={cls()} data-tip={l.tip} onClick={l.onClick as never}><span class="lbl">{l.children}</span></A></Show>
  )
}
export function IconBtn(p: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; keys?: string; sm?: boolean; on?: boolean }) {
  const [l, r] = splitProps(p, ['label', 'keys', 'sm', 'on', 'class'])
  return <button type="button" {...r} class={`icon-btn ${l.sm ? 'sm' : ''} ${l.class ?? ''}`} aria-label={l.label} aria-pressed={l.on} data-tip={l.label} data-keys={l.keys} />
}

export type GlideItem<T extends string = string> = { value: T; label: string; icon?: () => JSX.Element; count?: number; disabled?: boolean; href?: string }
/**
 * One selection, many labels. The labels never move: a second layer in the active colour is revealed
 * through a clip whose leading edge is stiffer than its trailing edge, so it stretches the way it travels.
 */
export function Glide<T extends string>(p: { items: GlideItem<T>[]; value: T | ''; onChange?: (v: T) => void; label: string; vertical?: boolean; block?: boolean; soft?: boolean; scroll?: boolean; nav?: boolean; class?: string; iconOnly?: boolean; radius?: number }) {
  let box!: HTMLDivElement, base!: HTMLDivElement, top!: HTMLDivElement
  const edge = [new Spring(), new Spring(), new Spring(), new Spring()] // left, top, right, bottom
  const paint = () => { const [l, t, r, b] = edge.map((s) => s.x), w = top.offsetWidth, h = top.offsetHeight; top.style.clipPath = `inset(${t}px ${w - r!}px ${h - b!}px ${l}px round ${p.radius ?? 999}px)` }
  let first = true
  const place = (jump = false) => {
    const el = base.querySelector<HTMLElement>('[data-on="true"]')
    if (!el) { top.style.opacity = '0'; first = true; return }
    top.style.opacity = '1'
    const l = el.offsetLeft, t = el.offsetTop, r = l + el.offsetWidth, b = t + el.offsetHeight, to = [l, t, r, b]
    if (first || jump || isReduced()) { edge.forEach((s, i) => s.jump(to[i]!)); paint(); first = false; if (p.scroll) box.scrollLeft = l - (box.clientWidth - el.offsetWidth) / 2; return }
    const fwd = to[0]! + to[1]! >= edge[0]!.to + edge[1]!.to
    edge.forEach((s, i) => { const lead = fwd ? i > 1 : i < 2; s.k = lead ? 560 : 260; s.c = lead ? 41 : 28; s.to = to[i]! })
    run((dt) => { let live = false; for (const s of edge) if (s.step(dt)) live = true; paint(); return live })
    if (p.scroll) el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }
  createEffect(on(() => [p.value, p.items.length], () => queueMicrotask(() => place())))
  onMount(() => { const ro = new ResizeObserver(() => place(true)); ro.observe(base); onCleanup(() => ro.disconnect()); void document.fonts?.ready.then(() => place(true)) })
  const inner = (i: GlideItem<T>) => <>{i.icon?.()}<Show when={!p.iconOnly}><span class="trunc">{i.label}</span></Show><Show when={i.count !== undefined}><span class="num glide-n">{i.count}</span></Show></>
  const key = (e: KeyboardEvent) => {
    const d = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0
    if (!d || p.nav) return
    e.preventDefault(); const on = p.items.filter((i) => !i.disabled), k = on.findIndex((i) => i.value === p.value), n = on[(k + d + on.length) % on.length]!
    p.onChange?.(n.value); queueMicrotask(() => base.querySelector<HTMLElement>('[data-on="true"]')?.focus())
  }
  const layers = <><div class="glide-base" ref={base}>
    <For each={p.items}>{(i) => p.nav
      ? <A href={i.href!} class="glide-i" data-on={p.value === i.value} aria-current={p.value === i.value ? 'page' : undefined} aria-label={i.label} noScroll>{inner(i)}</A>
      : <button type="button" role="radio" class="glide-i" data-on={p.value === i.value} aria-checked={p.value === i.value} tabIndex={p.value === i.value || (!p.value && i === p.items[0]) ? 0 : -1} disabled={i.disabled} aria-label={p.iconOnly ? i.label : undefined} data-tip={p.iconOnly ? i.label : undefined} onClick={() => p.onChange?.(i.value)}>{inner(i)}</button>}</For>
  </div><div class="glide-top" ref={top} aria-hidden="true"><For each={p.items}>{(i) => <span class="glide-i">{inner(i)}</span>}</For></div></>
  return <div ref={box} class={`glide ${p.vertical ? 'v' : ''} ${p.block ? 'block' : ''} ${p.soft ? 'soft' : ''} ${p.scroll ? 'scroll' : ''} ${p.class ?? ''}`} role={p.nav ? undefined : 'radiogroup'} aria-label={p.label} onKeyDown={key}>{layers}</div>
}

export const Switch = (p: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) => <button type="button" role="switch" class="sw" aria-checked={p.on} aria-label={p.label} disabled={p.disabled} onClick={() => p.onChange(!p.on)} />
export function Slider(p: { value: number; min: number; max: number; step?: number; label: string; text?: string; onInput: (v: number) => void; onCommit?: (v: number) => void }) {
  return <span class="slider" style={{ '--p': (p.value - p.min) / (p.max - p.min || 1) }}><input type="range" min={p.min} max={p.max} step={p.step ?? 'any'} value={p.value} aria-label={p.label} aria-valuetext={p.text} onInput={(e) => p.onInput(+e.currentTarget.value)} onChange={(e) => p.onCommit?.(+e.currentTarget.value)} /><i /><b /></span>
}
export function Field(p: ParentProps<{ label: string; error?: string; hint?: string; id: string }>) {
  return <div class="field"><label for={p.id}>{p.label}</label>{p.children}<Show when={p.error} fallback={<Show when={p.hint}><span class="hint" id={`${p.id}-h`}>{p.hint}</span></Show>}><span class="err" id={`${p.id}-e`} role="alert"><AlertCircle />{p.error}</span></Show></div>
}
export const Meter = (p: { value: number; label: string; color?: string }) => <span class="meter" role="img" aria-label={`${p.label}: ${Math.round(p.value * 100)}%`} style={{ '--p': Math.max(0, Math.min(1, p.value)), '--mc': p.color, display: 'block' }}><i /></span>
export const Skel = (p: { h?: number; w?: string; r?: number }) => <div class="skel" style={{ height: `${p.h ?? 14}px`, width: p.w ?? '100%', 'border-radius': p.r ? `${p.r}px` : undefined }} />
export const SkelRows = (p: { n?: number; h?: number }) => <div class="col gap3" aria-hidden="true"><For each={Array.from({ length: p.n ?? 5 })}>{(_, i) => <Skel h={p.h ?? 44} w={`${100 - ((i() * 7) % 18)}%`} r={12} />}</For></div>

export function Empty(p: ParentProps<{ icon: () => JSX.Element; title: string; body: string; mid?: boolean }>) { return <div class={`state ${p.mid ? 'mid' : ''}`}>{p.icon()}<h3>{p.title}</h3><p class="muted">{p.body}</p>{p.children}</div> }
export function Failed(p: { error?: Error; retry?: () => void; what: string; mid?: boolean }) {
  const off = () => (p.error as ApiError | undefined)?.code === 'offline'
  return <div class={`state ${p.mid ? 'mid' : ''}`} role="alert">{off() ? <WifiOff /> : <AlertCircle />}<h3>{off() ? 'You are offline' : `${p.what} did not load`}</h3><p class="muted">{(p.error?.message ?? 'Something went wrong on the way.').replace(/^You are offline\. /, '')}</p><Show when={p.retry}><Btn onClick={() => p.retry!()}><RotateCw />Try again</Btn></Show></div>
}
/** Loading, error, empty and full states for one region. */
export function Load<T>(p: { q: Query<T>; what: string; /** the region is a whole screen, so a failure needs its own page around it */ page?: boolean; mid?: boolean; skeleton: JSX.Element; empty?: (d: T) => JSX.Element | false; children: (d: () => T) => JSX.Element }) {
  return <Sw>
    <Match when={p.q.error() && p.q.data() === undefined}>{(() => { const f = () => <Failed error={p.q.error()} retry={p.q.retry} what={p.what} mid={p.mid} />; return p.page ? <main class="page"><div class="wrap narrow">{f()}</div></main> : f() })()}</Match>
    <Match when={p.q.data() === undefined}><div aria-busy="true" aria-label={`Loading ${p.what.toLowerCase()}`}>{p.skeleton}</div></Match>
    <Match when={true}>{(() => { const e = p.empty; const isEmpty = () => e?.(p.q.data() as T); return <Show when={isEmpty()} fallback={p.children(() => p.q.data() as T)}>{isEmpty() as JSX.Element}</Show> })()}</Match>
  </Sw>
}

/** Where the last press happened, so overlays can grow out of it. */
let press = { x: innerWidth / 2, y: innerHeight / 2 }
addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY } }, true)

export function Dialog(p: ParentProps<{ open: boolean; onClose: () => void; title: string; wide?: boolean; footer?: JSX.Element; sheet?: boolean; bare?: boolean }>) {
  let d!: HTMLDialogElement
  const id = createUniqueId()
  createEffect(on(() => p.open, (o) => {
    if (o && !d.open) { d.style.setProperty('--fx', `${(press.x - innerWidth / 2) * 0.16}px`); d.style.setProperty('--fy', `${(press.y - innerHeight / 2) * 0.16}px`); d.showModal(); d.querySelector<HTMLElement>('.dlg-b input:not([type=checkbox], [type=radio]), .dlg-b textarea')?.focus() }
    else if (!o && d.open) d.close()
  }))
  onCleanup(() => d.open && d.close())
  return <Portal><dialog ref={d} class={`dlg ${p.wide ? 'wide' : ''} ${p.sheet ? 'as-sheet' : ''}`} aria-labelledby={id} onClose={() => p.open && p.onClose()} onCancel={(e) => { e.preventDefault(); p.onClose() }} onPointerDown={(e) => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) p.onClose() } }}>
    <Show when={!p.bare} fallback={<><h2 id={id} class="vh">{p.title}</h2>{p.children}</>}>
      <div class="dlg-h"><h2 id={id}>{p.title}</h2><IconBtn label="Close" onClick={() => p.onClose()}><X /></IconBtn></div>
      <div class="dlg-b">{p.children}</div><Show when={p.footer}><div class="dlg-f">{p.footer}</div></Show>
    </Show>
  </dialog></Portal>
}

export type MenuItem = { label: string; icon?: () => JSX.Element; on?: () => void; href?: string; danger?: boolean; checked?: boolean; hint?: string; disabled?: boolean } | 'line'
export function Menu(p: { items: () => MenuItem[]; trigger: (a: { onClick: (e: MouseEvent) => void; 'aria-haspopup': 'menu'; 'aria-expanded': boolean; ref: (e: HTMLElement) => void }) => JSX.Element; label: string }) {
  let m!: HTMLDivElement, b!: HTMLElement
  const [open, setOpen] = createSignal(false)
  const show = () => {
    // the entries have to be there before the menu is measured, or it opens past the edge of the window
    setOpen(true); m.showPopover()
    const r = b.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight, below = r.bottom + 6 + h < innerHeight || r.top < h, left = Math.max(10, Math.min(innerWidth - w - 10, r.left + w > innerWidth - 10 ? r.right - w : r.left))
    m.style.left = `${left}px`; m.style.top = `${Math.max(10, Math.min(innerHeight - h - 10, below ? r.bottom + 6 : r.top - h - 6))}px`
    m.style.setProperty('--ox', `${r.left + r.width / 2 - left}px`); m.style.setProperty('--oy', below ? '0%' : '100%')
    m.querySelector<HTMLElement>('.mi')?.focus()
  }
  const key = (e: KeyboardEvent) => { const it = [...m.querySelectorAll<HTMLElement>('.mi:not([disabled])')], k = it.indexOf(document.activeElement as HTMLElement); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); it[(k + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % it.length]?.focus() } else if (e.key === 'Home') it[0]?.focus(); else if (e.key === 'End') it.at(-1)?.focus(); else if (e.key === 'Tab') m.hidePopover() }
  const pick = (i: Exclude<MenuItem, 'line'>) => { m.hidePopover(); b.focus(); i.on?.() }
  return <>{p.trigger({ onClick: () => (open() ? m.hidePopover() : show()), 'aria-haspopup': 'menu', get 'aria-expanded'() { return open() }, ref: (e) => (b = e) })}
    <div ref={m} popover="auto" class="menu" role="menu" aria-label={p.label} onKeyDown={key} onToggle={(e) => { const o = (e as unknown as ToggleEvent).newState === 'open'; setOpen(o); if (!o && m.contains(document.activeElement)) b.focus() }}>
      <Show when={open()}><For each={p.items()}>{(i) => i === 'line' ? <hr class="rule" style={{ margin: '6px 4px' }} /> : i.href
        ? <A class={`mi ${i.danger ? 'danger' : ''}`} role="menuitem" href={i.href} onClick={() => pick(i)}>{i.icon?.()}<span class="grow">{i.label}</span><Show when={i.hint}><span class="kbd">{i.hint}</span></Show></A>
        : <button type="button" class={`mi ${i.danger ? 'danger' : ''}`} role={i.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={i.checked} disabled={i.disabled} onClick={() => pick(i)}>{i.icon?.()}<span class="grow">{i.label}</span><Show when={i.checked}><Check /></Show><Show when={i.hint}><span class="kbd">{i.hint}</span></Show></button>}</For></Show>
    </div></>
}

type ToastT = { id: number; text: string; bad?: boolean; act?: string; on?: () => void; out?: boolean }
const [toasts, setToasts] = createSignal<ToastT[]>([])
let tid = 0
export const dismiss = (id: number) => { setToasts((t) => t.map((x) => (x.id === id ? { ...x, out: true } : x))); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), isReduced() ? 0 : 160) }
/** For failures and effects you cannot see. An action keeps it up longer. */
export function toast(text: string, o: { bad?: boolean; act?: string; on?: () => void } = {}) { const id = ++tid; setToasts((t) => [...t.slice(-2), { id, text, ...o }]); setTimeout(() => dismiss(id), o.act ? 7000 : 4200); return id }
export const Toasts = () => <Portal><div class="toasts" role="status" aria-live="polite"><For each={toasts()}>{(t) => <div class={`toast ${t.bad ? 'bad' : ''} ${t.out ? 'out' : ''}`}><span class="grow">{t.text}</span><Show when={t.act} fallback={<button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={15} /></button>}><button type="button" onClick={() => { t.on?.(); dismiss(t.id) }}>{t.act}</button></Show></div>}</For></div></Portal>
/** Run a write; on failure say so and offer the same action again. */
export async function attempt(f: () => Promise<unknown>, retry = true): Promise<boolean> { try { await f(); return true } catch (e) { toast((e as Error).message, { bad: true, ...(retry ? { act: 'Try again', on: () => void attempt(f) } : {}) }); return false } }

/** One tooltip for the whole app; reads data-tip and data-keys. */
export function Tips() {
  const [t, setT] = createSignal<{ text: string; keys?: string; x: number; y: number }>()
  let timer = 0, warm = 0
  const hide = () => { clearTimeout(timer); if (t()) warm = performance.now(); setT(undefined) }
  const over = (e: Event) => {
    const el = (e.target as Element).closest?.<HTMLElement>('[data-tip]')
    if (!el || (e instanceof PointerEvent && e.pointerType !== 'mouse')) return
    clearTimeout(timer)
    timer = window.setTimeout(() => { if (!el.isConnected || el.getAttribute('aria-expanded') === 'true') return; const r = el.getBoundingClientRect(), side = r.left < 90 && innerWidth > 899; setT({ text: el.dataset.tip!, keys: el.dataset.keys, x: side ? r.right + 10 : Math.max(60, Math.min(innerWidth - 60, r.left + r.width / 2)), y: side ? r.top + r.height / 2 : r.top > 60 ? r.top - 8 : r.bottom + 34 }) }, performance.now() - warm < 400 ? 60 : 800)
  }
  onMount(() => { addEventListener('pointerover', over); addEventListener('pointerout', hide); addEventListener('pointerdown', hide, true); addEventListener('keydown', hide, true); onCleanup(() => { removeEventListener('pointerover', over); removeEventListener('pointerout', hide); removeEventListener('pointerdown', hide, true); removeEventListener('keydown', hide, true) }) })
  return <Portal><Show when={t()}>{(v) => <div class="tip" role="tooltip" style={{ left: `${v().x}px`, top: `${v().y}px`, translate: v().x < 110 && innerWidth > 899 ? '0 -50%' : '-50% -100%' }}>{v().text}<Show when={v().keys}><span class="kbd">{v().keys}</span></Show></div>}</Show></Portal>
}
export const ago = (t: number) => { const m = (Date.now() - t) / 60000; return m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 2880 ? 'yesterday' : m < 43200 ? `${Math.floor(m / 1440)} days ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }
export const day = (t: number | string) => new Date(typeof t === 'string' ? `${t}T12:00:00` : t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
export const pct = (x: number) => `${Math.round(x * 100)}%`
export const initials = (name: string) => name.split(' ').filter((x) => !/^(dr|van|den)$/i.test(x)).map((x) => x[0]).slice(0, 2).join('')
export const Avatar = (p: { name: string; size?: number; color?: string }) => <span class="ava" aria-hidden="true" style={{ width: `${p.size ?? 32}px`, height: `${p.size ?? 32}px`, 'font-size': `${(p.size ?? 32) * 0.38}px`, '--h': p.color ?? `var(--c${((p.name.charCodeAt(0) + p.name.length) % 5) + 1})` }}>{initials(p.name)}</span>
