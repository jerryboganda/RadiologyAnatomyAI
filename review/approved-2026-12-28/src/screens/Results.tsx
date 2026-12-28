import { A, useParams } from '@solidjs/router'
import { Check, Layers2, RotateCcw, Search, X } from 'lucide-solid'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { regionLabel } from '../lib/body'
import { type Card, db, newId, type QItem, type Session } from '../lib/db'
import { refOf } from '../lib/quiz'
import { setContext, setTitle } from '../lib/ui'
import { attempt, Btn, Empty, Glide, Load, SkelRows, toast } from '../ui/kit'
import { Bars } from '../ui/plot'

const took = (s: number) => (s < 60 ? `${s} seconds` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim())
export function cardFrom(x: QItem): Card | null {
  const r = refOf(x.ref)
  if (r.kind === '3d' || (r.kind === 'scan' && r.slug)) return { id: newId('c'), kind: 'structure', ref: r.slug!, front: 'Name this structure', back: x.answer, region: x.region, added: Date.now() }
  if (r.kind === 'plate') return { id: newId('c'), kind: 'plate', ref: r.id!, label: r.at, front: 'Name this structure', back: x.answer, region: x.region, added: Date.now() }
  return { id: newId('c'), kind: 'scan', ref: r.id!, label: r.at, front: 'Name this structure', back: x.answer, region: x.region, added: Date.now() }
}
const has = (c: Card) => db.cards.some((k) => k.kind === c.kind && k.ref === c.ref && k.label === c.label)
export default function Results() {
  const par = useParams<{ id: string }>(); setTitle('Results')
  const q = useQuery(() => api.read('results', (d) => d.sessions.find((s) => s.id === par.id) ?? null, null as Session | null), () => par.id)
  const [only, setOnly] = createSignal<'all' | 'missed'>('all'), [busy, setBusy] = createSignal(false)
  return <main class="page"><div class="wrap narrow"><Load q={q} what="These results" skeleton={<SkelRows n={6} h={44} />} empty={(d) => !d && <Empty icon={() => <Search />} title="No results at this address" body="Results stay on this device in the preview, and a reset clears them."><Btn href="/practice">Practice</Btn></Empty>}>{(d) => {
    const s = d()!, missed = s.items.filter((x) => !x.ok), pc = Math.round((100 * s.correct) / Math.max(1, s.total)); setContext({ kind: 'page', title: `${s.title}, ${pc}%` })
    const before = db.sessions.filter((x) => x.mode === s.mode && x.at < s.at).slice(0, 5), avg = before.length ? Math.round(before.reduce((k, x) => k + (100 * x.correct) / Math.max(1, x.total), 0) / before.length) : null
    const by = createMemo(() => [...new Set(s.items.map((x) => x.region))].map((r) => { const l = s.items.filter((x) => x.region === r); return { label: regionLabel(r), value: Math.round((100 * l.filter((x) => x.ok).length) / l.length), href: `/practice/build?region=${r}` } }))
    const fresh = () => missed.map(cardFrom).filter((c): c is Card => !!c && !has(c))
    const keep = async () => { const l = fresh(); setBusy(true); const ok = await attempt(() => api.commit('cards', (k) => { k.cards.push(...l) })); setBusy(false); if (ok) toast(`${l.length} ${l.length === 1 ? 'card' : 'cards'} added. They come up tomorrow.`, { act: 'Undo', on: () => void attempt(() => api.commit('cards', (k) => { const ids = new Set(l.map((c) => c.id)); k.cards = k.cards.filter((c) => !ids.has(c.id)) })) }) }
    return <><header class="res-h"><b class="num res-n">{pc}%</b><div class="col gap1"><h1>{s.title}</h1><p class="muted num">{s.correct} of {s.total} right in {took(s.seconds)}{avg !== null && s.items.length === s.total ? pc > avg ? `, ${pc - avg} points above your last ${before.length} like this` : pc < avg ? `, ${avg - pc} points below your last ${before.length} like this` : ', the same as your recent ones' : ''}.</p></div></header>
      <div class="row wrap res-a"><Show when={missed.length} fallback={<Btn kind="primary" href="/practice/build">Build something harder</Btn>}><Btn kind="primary" href="/practice/run?mode=mistakes"><RotateCcw />Practise what you missed</Btn><Btn busy={busy()} disabled={!fresh().length} onClick={() => void keep()}><Layers2 />{fresh().length ? `Turn ${fresh().length} into cards` : 'Already in your cards'}</Btn></Show><Btn kind="plain" href="/practice">Done</Btn></div>
      <Show when={by().length > 1}><section class="res-s"><h2>By region</h2><Bars label="Share right by region" items={by()} max={100} f={(v) => `${v}%`} /></section></Show>
      <section class="res-s"><div class="row between wrap"><h2>Every question</h2><Show when={missed.length && s.items.length > missed.length}><Glide soft label="Filter" value={only()} onChange={setOnly} items={[{ value: 'all', label: 'All', count: s.items.length }, { value: 'missed', label: 'Missed', count: missed.length }]} /></Show></div>
        <ul class="res-l"><For each={only() === 'missed' ? missed : s.items}>{(x) => <li><A href={refOf(x.ref).href} class="lrow"><span class={`res-i ${x.ok ? 'ok' : ''}`}>{x.ok ? <Check /> : <X />}</span><span class="grow col" style={{ gap: 0 }}><b>{x.answer}</b><Show when={!x.ok}><span class="small muted">{/^(Skipped|Out of time)$/.test(x.given) ? x.given : `You chose ${x.given}`}</span></Show></span><span class="small faint desk">{{ '3d': '3D body', scan: 'Scan', plate: 'Plate' }[x.kind] ?? x.kind}</span></A></li>}</For></ul>
        <Show when={s.items.length < s.total}><p class="small faint">Only the answers you missed were kept for this older session.</p></Show></section></>
  }}</Load></div></main>
}
