import { type Accessor, createEffect, createSignal, on, onCleanup, onMount, type ParentProps, Show } from 'solid-js'
import { FilmEngine } from '../engine/film'
import { loadScan, ScanEngine } from '../engine/scan'
import { api, scenario } from '../lib/api'
import type { FilmMeta, Win } from '../lib/film'
import { labelColour, labelTitle } from '../lib/scans'
import { Failed } from './kit'

/** Loading, failure and retry for one canvas. `get` resolves when the first picture can be drawn. */
function useCanvas(e: { failed: string }, id: () => string, get: (id: string, on: (x: number) => void, s: AbortSignal) => Promise<void>) {
  let ac: AbortController | undefined; const [prog, setProg] = createSignal(0), [err, setErr] = createSignal<Error>(), [ok, setOk] = createSignal(false)
  const load = async () => {
    ac?.abort(); const c = (ac = new AbortController()); setErr(undefined); setOk(false); setProg(0)
    try { if (e.failed) throw new Error(e.failed); await api.read('scan', () => 0); if (c.signal.aborted) return; await get(id(), (x) => { if (!c.signal.aborted) setProg(x) }, c.signal); if (!c.signal.aborted) setOk(true) } catch (x) { if (!c.signal.aborted) setErr(x as Error) }
  }
  createEffect(on([id, () => scenario.version], () => void load())); onCleanup(() => ac?.abort())
  return { prog, err, ok, load }
}
const States = (p: { s: { prog: Accessor<number>; err: Accessor<Error | undefined>; ok: Accessor<boolean>; load: () => Promise<void> }; what: string }) => <>
  <Show when={!p.s.ok() && !p.s.err()}><div class="scan-load" role="status"><span class="small">Loading {p.what.toLowerCase()}</span><span class="meter" style={{ '--p': p.s.prog(), '--mc': 'var(--fluor)' }}><i /></span></div></Show>
  <Show when={p.s.err()}><div class="scan-fail"><Failed mid what={p.what} error={p.s.err()} retry={() => void p.s.load()} /></div></Show></>

/** One scan canvas with its loading, failure and retry states. The engine is handed over once pixels are ready. */
export function ScanHost(p: ParentProps<{ id: string; onReady: (e: ScanEngine) => void; onEngine?: (e: ScanEngine) => void; class?: string }>) {
  let host!: HTMLDivElement; const e = new ScanEngine()
  const s = useCanvas(e, () => p.id, async (id, on, signal) => {
    const d = await loadScan(id, on, signal); if (signal.aborted) return
    const L = new Map(d.meta.labels.map((l) => [l.l, l.n])); e.title = (l) => labelTitle(L.get(l) ?? ''); e.colour = (l) => labelColour(L.get(l) ?? ''); e.use(d); p.onReady(e)
  })
  onMount(() => { e.attach(host); p.onEngine?.(e) }); onCleanup(() => e.destroy())
  return <div ref={host} class={`scan-host ${p.class ?? ''}`} aria-busy={!s.ok() && !s.err()}>{p.children}<States s={s} what="The scan" /></div>
}
/** The same for single pictures and series. */
export function FilmHost(p: ParentProps<{ id: string; meta: FilmMeta; win?: Win | null; f?: number; onReady: (e: FilmEngine) => void }>) {
  let host!: HTMLDivElement; const e = new FilmEngine()
  const s = useCanvas(e, () => p.id, async (id, on, signal) => { await e.open(id, p.meta, { win: p.win, f: p.f }, on); if (!signal.aborted) p.onReady(e) })
  onMount(() => e.attach(host)); onCleanup(() => e.destroy())
  return <div ref={host} class="scan-host" aria-busy={!s.ok() && !s.err()}>{p.children}<States s={s} what="The picture" /></div>
}
