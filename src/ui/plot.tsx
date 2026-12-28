/** Line chart for physiology and reports: one axis pair, thin lines, crosshair with values, table on request. */
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'

export type Series = { label: string; x: number[]; y: number[]; c?: 1 | 2 | 3 | 4 | 5; ghost?: boolean; dash?: boolean; fill?: boolean; end?: string }
export type Mark = { x?: number; y?: number; label?: string; dot?: boolean; c?: 1 | 2 | 3 | 4 | 5 }
export type Zone = { x?: [number, number]; y?: [number, number]; label?: string }
export type PlotSpec = { title: string; x: string; y: string; xd: [number, number]; yd: [number, number]; log?: boolean; series: Series[]; marks?: Mark[]; zones?: Zone[]; loop?: boolean; fx?: (v: number) => string; fy?: (v: number) => string }

const nice = (a: number, b: number, n: number) => { const s = (b - a) / n, p = 10 ** Math.floor(Math.log10(s || 1)), f = s / p, k = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p, o: number[] = []; for (let v = Math.ceil(a / k - 1e-9) * k; v <= b + k * 1e-6; v += k) o.push(Math.abs(v) < k * 1e-6 ? 0 : v); return o }
export const fmt = (v: number) => { const a = Math.abs(v); return a >= 10000 ? Math.round(v).toLocaleString('en-GB') : a >= 100 ? v.toFixed(0) : a >= 10 ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : a === 0 ? '0' : a >= 1 ? String(+v.toFixed(2)) : String(+v.toFixed(3)) }

export function Plot(p: { spec: PlotSpec; h?: number; sweep?: () => number; table?: boolean; onX?: (x: number) => void }) {
  let box!: HTMLDivElement
  const [w, setW] = createSignal(560), [hx, setHx] = createSignal<number>(), [tab, setTab] = createSignal(false)
  onMount(() => { const ro = new ResizeObserver(([e]) => setW(Math.max(220, e!.contentRect.width))); ro.observe(box); onCleanup(() => ro.disconnect()) })
  const H = () => p.h ?? 240, L = 46, R = 14, T = 10, Bm = 34
  const sx = createMemo(() => { const [a, b] = p.spec.xd, W = w() - L - R, lg = p.spec.log; return lg ? (v: number) => L + ((Math.log10(Math.max(v, 1e-9)) - Math.log10(a)) / (Math.log10(b) - Math.log10(a))) * W : (v: number) => L + ((v - a) / (b - a)) * W })
  const ix = (px: number) => { const [a, b] = p.spec.xd, t = Math.min(1, Math.max(0, (px - L) / (w() - L - R))); return p.spec.log ? 10 ** (Math.log10(a) + t * (Math.log10(b) - Math.log10(a))) : a + t * (b - a) }
  const sy = createMemo(() => { const [a, b] = p.spec.yd, h = H() - T - Bm; return (v: number) => T + (1 - (v - a) / (b - a)) * h })
  const xt = createMemo(() => (p.spec.log ? [0.01, 0.1, 1, 10, 100, 1000, 10000].filter((v) => v >= p.spec.xd[0] && v <= p.spec.xd[1]) : nice(...p.spec.xd, Math.max(3, Math.min(8, w() / 90)))))
  const yt = createMemo(() => nice(...p.spec.yd, Math.max(3, H() / 60)))
  const path = (s: Series) => { const X = sx(), Y = sy(); let d = '', pen = false; for (let i = 0; i < s.x.length; i++) { const y = s.y[i]!; if (!Number.isFinite(y)) { pen = false; continue } d += `${pen ? 'L' : 'M'}${X(s.x[i]!).toFixed(1)} ${Y(y).toFixed(1)}`; pen = true } return d }
  const at = (s: Series, x: number) => { if (p.spec.loop) return undefined; const a = s.x; if (!a.length || x < a[0]! || x > a[a.length - 1]!) return undefined; let i = 0, j = a.length - 1; while (j - i > 1) { const m = (i + j) >> 1; if (a[m]! <= x) i = m; else j = m } const t = (x - a[i]!) / (a[j]! - a[i]! || 1); const v = s.y[i]! + (s.y[j]! - s.y[i]!) * t; return Number.isFinite(v) ? v : undefined }
  const live = () => p.spec.series.filter((s) => !s.ghost)
  const col = (s: { c?: number }) => `var(--c${s.c ?? 1})`
  const fx = (v: number) => (p.spec.fx ?? fmt)(v), fy = (v: number) => (p.spec.fy ?? fmt)(v)
  const id = `cl${Math.random().toString(36).slice(2, 8)}`
  let clip!: SVGRectElement, head!: SVGGElement
  createEffect(() => { const f = p.sweep; if (!f) return; const t = f(), x = L + t * (w() - L - R); clip.setAttribute('width', String(Math.max(0, x))); if (head) { const s = live()[0]; const v = s && at(s, ix(x)); if (v === undefined || t >= 0.999) head.style.opacity = '0'; else { head.style.opacity = '1'; head.setAttribute('transform', `translate(${x} ${sy()(v)})`) } } })
  const move = (e: PointerEvent) => { const r = (e.currentTarget as Element).getBoundingClientRect(), x = ix(e.clientX - r.left); setHx(x); if (e.buttons && p.onX) p.onX(x) }
  const key = (e: KeyboardEvent) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const [a, b] = p.spec.xd; setHx(Math.min(b, Math.max(a, (hx() ?? (a + b) / 2) + (d * (b - a)) / 60))) }
  return <figure class="plot" ref={box}>
    <figcaption class="plot-h"><span class="plot-t">{p.spec.title}</span><Show when={live().length > 1}><span class="plot-l"><For each={live()}>{(s) => <span class="key"><i style={{ background: col(s) }} classList={{ dash: s.dash }} />{s.label}</span>}</For></span></Show>
      <Show when={p.table !== false && !p.spec.loop}><button type="button" class="link tiny end" onClick={() => setTab(!tab())}>{tab() ? 'Chart' : 'Table'}</button></Show></figcaption>
    <Show when={!tab()} fallback={<div class="tbl-wrap" style={{ height: `${H()}px` }}><table class="tbl num"><thead><tr><th>{p.spec.x}</th><For each={live()}>{(s) => <th class="r">{s.label}</th>}</For></tr></thead><tbody><For each={Array.from({ length: 21 }, (_, i) => ix(L + (i / 20) * (w() - L - R)))}>{(x) => <tr><td>{fx(x)}</td><For each={live()}>{(s) => <td class="r">{at(s, x) === undefined ? '' : fy(at(s, x)!)}</td>}</For></tr>}</For></tbody></table></div>}>
      <div class="plot-b" style={{ height: `${H()}px` }}>
        <svg width={w()} height={H()} role="img" aria-label={`${p.spec.title}. ${p.spec.y} against ${p.spec.x}.`} tabIndex={0} onPointerMove={move} onPointerDown={(e) => { if (p.onX) { e.currentTarget.setPointerCapture(e.pointerId); p.onX(ix(e.clientX - e.currentTarget.getBoundingClientRect().left)) } }} onPointerLeave={() => setHx(undefined)} onKeyDown={key} onBlur={() => setHx(undefined)} classList={{ drag: !!p.onX }}>
          <defs><clipPath id={id}><rect ref={clip} x="0" y="0" width={w()} height={H()} /></clipPath><clipPath id={`${id}b`}><rect x={L} y={T - 4} width={w() - L - R} height={H() - T - Bm + 8} /></clipPath></defs>
          <For each={p.spec.zones}>{(z) => { const x = () => (z.x ? sx()(z.x[0]) : L), y = () => (z.y ? sy()(z.y[1]) : T); return <g><rect class="zone" x={x()} y={y()} width={Math.max(0, (z.x ? sx()(z.x[1]) : w() - R) - x())} height={Math.max(0, (z.y ? sy()(z.y[0]) : H() - Bm) - y())} /><Show when={z.label}><text class="ax" x={x() + 6} y={y() + 14}>{z.label}</text></Show></g> }}</For>
          <For each={yt()}>{(v) => <><line class="grid" x1={L} x2={w() - R} y1={sy()(v)} y2={sy()(v)} /><text class="ax num" x={L - 7} y={sy()(v) + 4} text-anchor="end">{fy(v)}</text></>}</For>
          <For each={xt()}>{(v) => <text class="ax num" x={sx()(v)} y={H() - Bm + 16} text-anchor="middle">{fx(v)}</text>}</For>
          <line class="base" x1={L} x2={w() - R} y1={H() - Bm} y2={H() - Bm} />
          <text class="ax" x={w() - R} y={H() - 3} text-anchor="end">{p.spec.x}</text>
          <g clip-path={`url(#${id}b)`}><g clip-path={`url(#${id})`}>
            <For each={p.spec.series}>{(s) => <><Show when={s.fill}><path d={`${path(s)}L${sx()(s.x.at(-1)!)} ${sy()(Math.max(p.spec.yd[0], 0))}L${sx()(s.x[0]!)} ${sy()(Math.max(p.spec.yd[0], 0))}Z`} fill={col(s)} opacity="0.13" /></Show><path d={path(s)} fill="none" stroke={s.ghost ? 'var(--ink-3)' : col(s)} stroke-width={s.ghost ? 1.5 : 2} stroke-dasharray={s.dash ? '6 5' : undefined} opacity={s.ghost ? 0.55 : 1} stroke-linejoin="round" stroke-linecap="round" /></>}</For>
          </g></g>
          <For each={p.spec.marks}>{(m) => <g><Show when={m.dot} fallback={<Show when={m.x !== undefined} fallback={<line class="mk" x1={L} x2={w() - R} y1={sy()(m.y!)} y2={sy()(m.y!)} />}><line class="mk" x1={sx()(m.x!)} x2={sx()(m.x!)} y1={T} y2={H() - Bm} /></Show>}><circle cx={sx()(m.x!)} cy={sy()(m.y!)} r="5" fill={col(m)} stroke="var(--surface-1)" stroke-width="2" /></Show>
            <Show when={m.label}><text class="mkl" x={m.x !== undefined ? Math.min(w() - R - 4, sx()(m.x) + 8) : w() - R - 4} y={m.y !== undefined ? Math.max(T + 10, sy()(m.y) - 7) : T + 11} text-anchor={m.x === undefined || sx()(m.x) > w() * 0.72 ? 'end' : 'start'} dx={m.x !== undefined && sx()(m.x) > w() * 0.72 ? -16 : 0}>{m.label}</text></Show></g>}</For>
          <g ref={head} style={{ opacity: 0 }}><circle r="5" fill={col(live()[0] ?? {})} stroke="var(--surface-1)" stroke-width="2" /></g>
          <Show when={hx() !== undefined && !p.spec.loop}><line class="cross" x1={sx()(hx()!)} x2={sx()(hx()!)} y1={T} y2={H() - Bm} /><For each={live()}>{(s) => <Show when={at(s, hx()!) !== undefined}><circle cx={sx()(hx()!)} cy={sy()(at(s, hx()!)!)} r="4" fill={col(s)} stroke="var(--surface-1)" stroke-width="2" /></Show>}</For></Show>
        </svg>
        <Show when={hx() !== undefined && !p.spec.loop}><div class="plot-tip" style={{ transform: `translateX(${Math.min(w() - 178, Math.max(0, sx()(hx()!) + (sx()(hx()!) > w() - 190 ? -176 : 12)))}px)` }}><div class="faint tiny num">{fx(hx()!)} <span>{p.spec.x.replace(/^.*\(|\).*$/g, '')}</span></div><For each={live()}>{(s) => <Show when={at(s, hx()!) !== undefined}><div class="row small"><i class="kd" style={{ background: col(s) }} /><span class="grow trunc">{s.label}</span><b class="num">{fy(at(s, hx()!)!)}</b></div></Show>}</For></div></Show>
      </div>
    </Show>
    <div class="tiny faint">{p.spec.y}</div>
  </figure>
}

/** Bars for reports; the value sits at the end of each bar, so no axis is needed. */
export function Bars(p: { items: { label: string; value: number; note?: string; href?: string; on?: () => void }[]; max?: number; f?: (v: number) => string; label: string }) {
  const max = () => p.max ?? Math.max(1e-9, ...p.items.map((i) => i.value))
  return <ul class="bars" aria-label={p.label}><For each={p.items}>{(i) => <li data-tip={i.note}><span class="bars-l trunc">{i.label}</span><span class="bars-t"><i style={{ '--p': i.value / max() }} /></span><span class="num small bars-v">{(p.f ?? fmt)(i.value)}</span></li>}</For></ul>
}
