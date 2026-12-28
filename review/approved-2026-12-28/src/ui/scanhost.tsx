import { createEffect, createSignal, on, onCleanup, onMount, type ParentProps, Show } from 'solid-js'
import { loadScan, ScanEngine } from '../engine/scan'
import { api, scenario } from '../lib/api'
import { labelColour, labelTitle } from '../lib/scans'
import { Failed } from './kit'

/** One scan canvas with its loading, failure and retry states. The engine is handed over once pixels are ready. */
export function ScanHost(p: ParentProps<{ id: string; onReady: (e: ScanEngine) => void; onEngine?: (e: ScanEngine) => void; class?: string }>) {
  let host!: HTMLDivElement, ac: AbortController | undefined
  const e = new ScanEngine(), [prog, setProg] = createSignal(0), [err, setErr] = createSignal<Error>(), [ok, setOk] = createSignal(false)
  const load = async (id: string) => {
    ac?.abort(); const c = (ac = new AbortController()); setErr(undefined); setOk(false); setProg(0)
    try {
      if (e.failed) throw new Error(e.failed)
      await api.read('scan', () => 0)
      const d = await loadScan(id, setProg, c.signal)
      if (c.signal.aborted) return
      const L = new Map(d.meta.labels.map((l) => [l.l, l.n]))
      e.title = (l) => labelTitle(L.get(l) ?? ''); e.colour = (l) => labelColour(L.get(l) ?? '')
      e.use(d); setOk(true); p.onReady(e)
    } catch (x) { if (!c.signal.aborted) setErr(x as Error) }
  }
  onMount(() => { e.attach(host); p.onEngine?.(e) })
  createEffect(on([() => p.id, () => scenario.version], ([id]) => void load(id)))
  onCleanup(() => { ac?.abort(); e.destroy() })
  return <div ref={host} class={`scan-host ${p.class ?? ''}`} aria-busy={!ok() && !err()}>
    {p.children}
    <Show when={!ok() && !err()}><div class="scan-load" role="status"><span class="small">Loading the scan</span><span class="meter" style={{ '--p': prog(), '--mc': 'var(--fluor)' }}><i /></span></div></Show>
    <Show when={err()}><div class="scan-fail"><Failed mid what="The scan" error={err()} retry={() => void load(p.id)} /></div></Show>
  </div>
}
