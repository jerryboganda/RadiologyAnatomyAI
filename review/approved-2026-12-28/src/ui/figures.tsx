/** Small living diagrams for the physiology lessons. Each one is redrawn from the numbers its model just solved. */
import { createMemo, For, type JSX, Match, Show, Switch } from 'solid-js'
import type { Fig } from '../content/models'
import { clamp } from '../lib/num'

type V = Record<string, number>
const T = (p: { x: number; y: number; children: JSX.Element; a?: 'start' | 'middle' | 'end' }) => <text class="fg-t" x={p.x} y={p.y} text-anchor={p.a ?? 'middle'}>{p.children}</text>

function Membrane(p: { v: V }) {
  const inside = () => `color-mix(in oklab, var(--c1) ${clamp((-p.v.v! - 20) / 70) * 60}%, var(--c2) ${clamp((p.v.v! + 20) / 70) * 60}%)`
  const Gate = (g: { x: number; o: number; c: string; name: string; down: boolean }) => { const w = () => 3 + g.o * 15; return <g>
    <rect x={g.x - 21} y={84} width={21 - w() / 2} height={52} rx={7} fill={g.c} /><rect x={g.x + w() / 2} y={84} width={21 - w() / 2} height={52} rx={7} fill={g.c} />
    <For each={[0, 1, 2, 3]}>{(i) => <circle class="fg-ion" classList={{ up: !g.down }} style={{ 'animation-delay': `${-i * 0.32}s`, opacity: clamp(g.o * 2.4 - 0.12) }} cx={g.x} cy={110} r={4} fill={g.c} stroke="var(--surface-1)" stroke-width={1.5} />}</For>
    <T x={g.x} y={72}>{g.name}</T></g> }
  return <svg viewBox="0 0 360 200" role="img" aria-label={`Cell membrane at ${p.v.v!.toFixed(0)} millivolts`}>
    <rect x={0} y={136} width={360} height={64} fill={inside()} opacity={0.35} />
    <For each={Array.from({ length: 30 }, (_, i) => i * 12 + 6)}>{(x) => <g class="fg-lip"><circle cx={x} cy={90} r={4.6} /><circle cx={x} cy={130} r={4.6} /><path d={`M${x - 2} 95v12M${x + 2} 95v12M${x - 2} 125v-12M${x + 2} 125v-12`} /></g>}</For>
    <Gate x={120} o={clamp(p.v.na!)} c="var(--c2)" name="Sodium in" down /><Gate x={240} o={clamp(p.v.k!)} c="var(--c1)" name="Potassium out" down={false} />
    <T x={12} y={22} a="start">Outside</T><T x={12} y={186} a="start">Inside</T><text class="fg-n" x={348} y={188} text-anchor="end">{p.v.v!.toFixed(0)} mV</text>
  </svg>
}
function Heart(p: { v: V }) {
  const r = () => 30 + 34 * Math.cbrt(clamp(p.v.vol! / 200, 0.05, 1.4)), wall = () => 34 - (r() - 30) * 0.42, cx = 176, cy = 128
  const hot = () => `color-mix(in oklab, var(--tissue-artery) ${20 + clamp(p.v.lv! / 160) * 80}%, var(--surface-1))`
  return <svg viewBox="0 0 360 220" role="img" aria-label={`Left ventricle, ${p.v.vol!.toFixed(0)} millilitres, ${p.v.lv!.toFixed(0)} millimetres of mercury`}>
    <path d={`M${cx + 22} 70V22q0-14 14-14h24`} class="fg-pipe" /><path d={`M${cx - 26} 70V34q0-12-12-12h-40`} class="fg-pipe" style={{ stroke: 'var(--c5)' }} />
    <ellipse cx={cx} cy={cy + 6} rx={r() + wall()} ry={(r() + wall()) * 1.08} fill="var(--tissue-muscle)" /><ellipse cx={cx} cy={cy} rx={r()} ry={r() * 1.12} fill={hot()} />
    <g class="fg-valve"><path d={p.v.aortic ? `M${cx + 8} 72l4 -20M${cx + 38} 72l-4 -20` : `M${cx + 8} 68l14 8 16 -8`} /><path d={p.v.mitral ? `M${cx - 40} 62l5 20M${cx - 12} 62l-5 20` : `M${cx - 40} 70l14 -8 14 8`} /></g>
    <T x={cx + 70} y={20} a="start">Aorta, valve {p.v.aortic ? 'open' : 'shut'}</T><T x={cx - 88} y={52} a="end">Atrium,</T><T x={cx - 88} y={67} a="end">valve {p.v.mitral ? 'open' : 'shut'}</T>
    <text class="fg-n dark" x={cx} y={cy + 2} text-anchor="middle">{p.v.vol!.toFixed(0)} mL</text><text class="fg-s dark" x={cx} y={cy + 20} text-anchor="middle">{p.v.lv!.toFixed(0)} mmHg</text>
  </svg>
}
function Sarcomere(p: { v: V }) {
  const k = 82, c = 180, half = () => (p.v.L! / 2) * k, thin = k * 1.0, thick = 0.82 * k
  const ov = () => Math.max(0, Math.min(thick, half() - 0) - Math.max(half() - thin, 0.08 * k))
  return <svg viewBox="0 0 360 170" role="img" aria-label={`Sarcomere ${p.v.L!.toFixed(2)} micrometres long`}>
    <For each={[0, 1, 2, 3]}>{(i) => <g transform={`translate(0 ${26 + i * 30})`}>
      <rect class="fg-m" x={c - half()} y={0} width={thin} height={4} fill="var(--c1)" rx={2} /><rect class="fg-m" x={c + half() - thin} y={0} width={thin} height={4} fill="var(--c1)" rx={2} />
      <Show when={i < 3}><rect x={c - thick} y={13} width={thick * 2} height={9} fill="var(--c2)" rx={4} /><rect x={c - 0.08 * k} y={13} width={0.16 * k} height={9} fill="var(--surface-1)" opacity={0.4} /></Show></g>}</For>
    <rect x={c - half() - 3} y={12} width={6} height={118} rx={3} fill="var(--ink-2)" /><rect x={c + half() - 3} y={12} width={6} height={118} rx={3} fill="var(--ink-2)" />
    <T x={c} y={156}>{ov() < 2 ? 'No overlap, no grip' : half() < thin - 0.04 * k ? 'Thin filaments collide in the middle' : `${Math.round((ov() / (thick - 0.08 * k)) * 100)}% of the heads can reach a thin filament`}</T>
  </svg>
}
function Eye(p: { v: V }) {
  const lx = 214, rx = 318, cy = 96, f = () => clamp(rx + p.v.blur! * 9, lx + 34, 420), ox = () => clamp(150 - Math.log(p.v.d! / 7) * 31, 12, 150), bulge = () => 9 + p.v.use! * 0.9
  const hit = (s: number) => cy + s * 24 * (1 - (rx - lx) / (f() - lx))
  return <svg viewBox="0 0 360 190" role="img" aria-label="Rays from an object through the lens of the eye">
    <circle cx={262} cy={cy} r={58} class="fg-eye" /><path d={`M206 ${cy - 30}q-16 30 0 60`} class="fg-eye" /><path d={`M${rx - 6} ${cy - 24}q12 24 0 48`} stroke="var(--c2)" stroke-width={4} fill="none" stroke-linecap="round" />
    <For each={[-1, 0, 1]}>{(s) => <path d={`M${ox()} ${cy}L${lx} ${cy + s * 24}L${Math.min(rx, f())} ${f() <= rx ? cy : hit(s)}${f() < rx ? `L${rx} ${cy + -s * 24 * ((rx - f()) / (f() - lx))}` : ''}`} stroke="var(--c4)" stroke-width={1.6} fill="none" opacity={0.95} />}</For>
    <ellipse cx={lx} cy={cy} rx={bulge()} ry={27} fill="var(--c1)" opacity={0.55} stroke="var(--c1)" />
    <Show when={p.v.gl}><path d={p.v.gl! > 0 ? `M182 ${cy - 30}q14 30 0 60q-14 -30 0 -60` : `M176 ${cy - 30}h12q-8 30 0 60h-12q8 -30 0 -60`} fill="var(--c3)" opacity={0.6} /><T x={182} y={cy + 48}>Glasses</T></Show>
    <path d={`M${ox()} ${cy + 14}v-26m-6 8l6 -8l6 8`} stroke="var(--ink)" stroke-width={2.5} fill="none" stroke-linecap="round" stroke-linejoin="round" />
    <T x={Math.max(30, ox())} y={cy + 34}>{p.v.d! >= 100 ? `${(p.v.d! / 100).toFixed(1)} m` : `${p.v.d!.toFixed(0)} cm`}</T><T x={262} y={178}>{Math.abs(p.v.blur!) < 0.25 ? 'Focus on the retina' : p.v.blur! > 0 ? 'Focus behind the retina' : 'Focus in front of the retina'}</T>
  </svg>
}
function Lungs(p: { v: V }) {
  const s = () => 0.8 + clamp(p.v.v! / 1200, 0, 0.5) * 0.5, q = () => p.v.q!
  return <svg viewBox="0 0 360 200" role="img" aria-label="Lungs filling and emptying">
    <path d="M180 14v44m0 0q0 16 -22 24m22 -24q0 16 22 24" class="fg-pipe thin" />
    <g style={{ transform: `scale(${s()})`, 'transform-origin': '180px 92px' }}><path d="M160 60q-52 8 -62 84q-2 34 30 26q30 -8 36 -30q4 -40 -4 -80z" fill="var(--tissue-organ)" /><path d="M200 60q52 8 62 84q2 34 -30 26q-30 -8 -36 -30q-4 -40 4 -80z" fill="var(--tissue-organ)" /></g>
    <Show when={Math.abs(q()) > 2}><path d={q() > 0 ? 'M180 2v18m-6 -7l6 7l6 -7' : 'M180 20v-18m-6 7l6 -7l6 7'} stroke="var(--c1)" stroke-width={3} fill="none" stroke-linecap="round" stroke-linejoin="round" /></Show>
    <T x={230} y={18} a="start">{Math.abs(q()) <= 2 ? 'No flow' : q() > 0 ? 'Air going in' : 'Air coming out'}</T><text class="fg-n" x={348} y={190} text-anchor="end">{p.v.v!.toFixed(0)} mL</text>
  </svg>
}
function Nephron(p: { v: V }) {
  const w = (t: number) => clamp(17 / Math.sqrt(Math.sqrt(t)), 5, 26), dots = () => Math.round(clamp(p.v.g! / 12, 0, 16))
  return <svg viewBox="0 0 360 200" role="img" aria-label={`Glomerulus filtering ${p.v.g!.toFixed(0)} millilitres a minute`}>
    <path d="M124 92a58 58 0 1 1 92 40q14 26 60 26h70" fill="none" stroke="var(--c4)" stroke-width={5} opacity={0.75} />
    <path d="M10 62H120" stroke="var(--tissue-artery)" stroke-width={w(p.v.a!)} stroke-linecap="round" class="fg-w" /><path d="M10 122H124" stroke="var(--tissue-vein)" stroke-width={w(p.v.e!)} stroke-linecap="round" class="fg-w" />
    <g fill="none" stroke="var(--tissue-artery)" stroke-width={9} stroke-linecap="round"><path d="M122 64q40 -34 62 -4q-10 30 -46 14q30 -30 58 12q-30 34 -72 34" /></g>
    <For each={Array.from({ length: dots() }, (_, i) => i)}>{(i) => <circle class="fg-drop" cx={232 + (i % 8) * 14} cy={i < 8 ? 154 : 162} r={2.6} fill="var(--c4)" style={{ 'animation-delay': `${-i * 0.17}s` }} />}</For>
    <T x={12} y={40} a="start">In, afferent</T><T x={12} y={150} a="start">Out, efferent</T><T x={346} y={142} a="end">Filtrate</T><text class="fg-n" x={346} y={192} text-anchor="end">{p.v.pg!.toFixed(0)} mmHg in the filter</text>
  </svg>
}
export function Figure(p: { fig: Fig; f: number }) {
  const v = createMemo(() => p.fig.at(p.f)), k = createMemo(() => p.fig.kind)
  return <div class="fig"><Switch>
    <Match when={k() === 'membrane'}><Membrane v={v()} /></Match><Match when={k() === 'heart'}><Heart v={v()} /></Match><Match when={k() === 'sarcomere'}><Sarcomere v={v()} /></Match><Match when={k() === 'eye'}><Eye v={v()} /></Match><Match when={k() === 'lungs'}><Lungs v={v()} /></Match><Match when={k() === 'nephron'}><Nephron v={v()} /></Match>
  </Switch></div>
}
