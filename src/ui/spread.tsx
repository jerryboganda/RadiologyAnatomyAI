/** Two ways to see a class at a glance: every student as a dot, and scores as columns. */
import { createMemo, For, Show } from 'solid-js'

export function Strip(p: { items: { id: string; label: string; v: number; hot?: boolean }[]; label: string; h?: number; onPick?: (id: string) => void; axis?: boolean }) {
  const N = 48, dots = createMemo(() => { const n = Array.from({ length: N }, () => 0); return [...p.items].sort((a, b) => a.v - b.v).map((i) => { const b = Math.min(N - 1, Math.floor(i.v * N)); return { ...i, x: ((b + 0.5) / N) * 100, k: n[b]!++ } }) }), top = () => Math.max(3, ...dots().map((d) => d.k + 1))
  const mid = createMemo(() => { const s = p.items.map((i) => i.v).sort((a, b) => a - b); return s.length ? (s[Math.floor((s.length - 1) / 2)]! + s[Math.ceil((s.length - 1) / 2)]!) / 2 : undefined })
  return <figure class="spr" style={{ '--h': `${p.h ?? 54}px` }}><div class="spr-p" role="img" aria-label={`${p.label}: ${p.items.length} students${mid() === undefined ? '' : `, middle value ${Math.round(mid()! * 100)}%`}`}>
    <Show when={mid() !== undefined}><i class="spr-m" style={{ left: `${mid()! * 100}%` }} /></Show>
    <For each={dots()}>{(d) => <span class="dot" classList={{ hot: d.hot, pick: !!p.onPick }} data-tip={`${d.label}, ${Math.round(d.v * 100)}%`} style={{ left: `${d.x}%`, bottom: `${Math.min(d.k * 10, (d.k / top()) * ((p.h ?? 54) - 9))}px` }} onClick={() => p.onPick?.(d.id)} />}</For></div>
    <Show when={p.axis}><figcaption class="tiny faint row between"><span>0%</span><span>{p.label}</span><span>100%</span></figcaption></Show></figure>
}

export function Hist(p: { scores: number[]; mid?: number; label: string }) {
  const n = createMemo(() => { const b = Array.from({ length: 10 }, () => 0); for (const s of p.scores) b[Math.min(9, Math.floor(s / 10))]!++; return b }), top = () => Math.max(1, ...n())
  return <figure class="hist"><div class="hist-p" role="img" aria-label={`${p.label}: ${n().map((v, i) => `${v} between ${i * 10} and ${i === 9 ? 100 : i * 10 + 9}`).join(', ')}`}><For each={n()}>{(v, i) => <span style={{ '--p': v / top() }} data-tip={`${i() * 10} to ${i() === 9 ? 100 : i() * 10 + 9}%: ${v} ${v === 1 ? 'student' : 'students'}`}><i /><Show when={v}><b class="num tiny">{v}</b></Show></span>}</For>
    <Show when={p.scores.length > 1 && p.mid !== undefined}><u style={{ left: `${p.mid}%` }}><em class="tiny num">Middle {Math.round(p.mid!)}%</em></u></Show></div>
    <figcaption class="tiny faint row between"><span>0%</span><span>{p.label}</span><span>100%</span></figcaption></figure>
}
