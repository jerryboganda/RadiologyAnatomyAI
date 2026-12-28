/** A lesson's own first curve at normal settings, small enough for a list. */
import { onMount } from 'solid-js'
import { defaults, MODELS } from '../content/models'

const memo = new Map<string, string>()
/** A few lessons start at rest, which draws a flat line; show them doing something. */
const SHOW: Record<string, Record<string, number>> = { 'action-potential': { i: 20 } }
function curve(id: string) {
  const c = memo.get(id)
  if (c) return c
  const m = MODELS[id]!, o = m.run({ ...defaults(m), ...SHOW[id] }), s = o.plots[0]!, g = id === 'pv-loop' ? s.series.at(-1)! : s.series.find((x) => !x.ghost) ?? s.series[0]!, [x0, x1] = s.xd, [y0, y1] = s.yd, lx = (v: number) => (s.log ? Math.log(v / x0) / Math.log(x1 / x0) : (v - x0) / (x1 - x0))
  const step = Math.max(1, Math.floor(g.x.length / 90)); let d = ''
  for (let i = 0; i < g.x.length; i += step) if (Number.isFinite(g.y[i]!)) d += `${d ? 'L' : 'M'}${(3 + lx(g.x[i]!) * 82).toFixed(1)} ${(45 - ((g.y[i]! - y0) / (y1 - y0)) * 42).toFixed(1)}`
  memo.set(id, d); return d
}
export function Spark(p: { id: string }) {
  let path!: SVGPathElement
  // solving a model takes a millisecond or two, so do it after the list is on screen
  onMount(() => { const go = () => path.setAttribute('d', curve(p.id)); memo.has(p.id) ? go() : (window.requestIdleCallback ?? setTimeout)(go) })
  return <svg class="spark" viewBox="0 0 88 48" aria-hidden="true"><path ref={path} fill="none" stroke="var(--c1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" /></svg>
}
