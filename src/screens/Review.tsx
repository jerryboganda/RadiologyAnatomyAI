import { A, useLocation, useSearchParams } from '@solidjs/router'
import { ArrowRight, AudioWaveform, CircleCheckBig, FileImage, FileText, Flag, ScanLine } from 'lucide-solid'
import { createMemo, For, Show } from 'solid-js'
import { plateSrc } from '../content/plates'
import { api, useQuery } from '../lib/api'
import { regionLabel } from '../lib/body'
import { type ReviewItem } from '../lib/db'
import { thumb } from '../lib/scans'
import { go, open, setContext, setTitle } from '../lib/ui'
import { ago, Btn, Empty, Glide, Load, SkelRows } from '../ui/kit'

export const KIND = { plate: 'Dissection plate', labels: 'Scan labels', text: 'Text', lesson: 'Lesson' } as const
export const Status = (p: { s: ReviewItem['status'] }) => <span class={`tag ${{ waiting: '', changes: 'warn', approved: 'good', published: 'good' }[p.s]}`}>{{ waiting: 'Waiting', changes: 'Changes asked', approved: 'Approved', published: 'Published' }[p.s]}</span>
const Pic = (p: { r: ReviewItem }) => <span class="rq-i"><Show when={p.r.type !== 'text' && p.r.type !== 'lesson'} fallback={p.r.type === 'lesson' ? <AudioWaveform /> : <FileText />}><img src={p.r.type === 'plate' ? plateSrc(p.r.ref, 't') : thumb(p.r.ref)} alt="" loading="lazy" /></Show></span>
const order = (a: ReviewItem, b: ReviewItem) => +(b.priority === 'high') - +(a.priority === 'high') || a.at - b.at
const Item = (p: { r: ReviewItem }) => <li><A href={`/review/${p.r.id}`} class="lrow rq" onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); void open(`/review/${p.r.id}`, e.currentTarget.querySelector<HTMLElement>('.rq-i')) }}><Pic r={p.r} /><span class="grow col" style={{ gap: '1px' }}><b class="trunc">{p.r.title}</b><span class="small muted trunc">{KIND[p.r.type]}, {regionLabel(p.r.region).toLowerCase()}, from {p.r.by}</span></span><Show when={p.r.priority === 'high' && p.r.status === 'waiting'}><span class="tag bad"><Flag />Urgent</span></Show><Show when={p.r.comments.length}><span class="small faint num rq-c">{p.r.comments.length} {p.r.comments.length === 1 ? 'comment' : 'comments'}</span></Show><time class="small faint num rq-t">{ago(p.r.at)}</time></A></li>

export default function Review() {
  const l = useLocation(), done = createMemo(() => l.pathname.endsWith('/published')), [qs, setQs] = useSearchParams<{ kind?: string }>(), kind = () => (qs.kind && qs.kind in KIND ? (qs.kind as ReviewItem['type']) : 'all')
  setContext({ kind: 'page', title: 'Review' })
  const q = useQuery(() => { setTitle(done() ? 'Published' : 'Review queue'); return api.read('reviews', (d) => d.reviews, [] as ReviewItem[]) }, done)
  const said = useQuery(() => (__PREVIEW__ ? Promise.resolve([]) : api.reports.list())), told = () => said.data()?.filter((r) => !r.done).length ?? 0
  const mine = createMemo(() => (q.data() ?? []).filter((r) => (r.status === 'published') === done())), list = createMemo(() => mine().filter((r) => kind() === 'all' || r.type === kind()))
  const waiting = createMemo(() => list().filter((r) => r.status === 'waiting').sort(order)), GROUPS = () => [{ t: 'Waiting for you', l: waiting() }, { t: 'Approved, not published yet', l: list().filter((r) => r.status === 'approved') }, { t: __PREVIEW__ ? 'Back with the author' : 'Changes asked', l: list().filter((r) => r.status === 'changes') }].filter((g) => g.l.length)
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>{done() ? 'Published' : 'Review queue'}</h1><Show when={!__PREVIEW__ && !done()}><Btn href="/review/reports"><Flag />{told() ? `Reports, ${told()} open` : 'Reports'}</Btn></Show><Show when={!done() && waiting().length}><Btn kind="primary" onClick={() => go(`/review/${waiting()[0]!.id}`)}>Start with the next one<ArrowRight /></Btn></Show>
      <p>{done() ? 'What learners see now. Open an item to correct it or take it down.' : __PREVIEW__ ? 'Nothing reaches learners until it has been checked here. Urgent items first, then the oldest.' : 'Learners already see these landmarks and texts. AI wrote them, and each one says who checked it. Your corrections reach learners when you publish. To check a scan outline, select it on the scan.'}</p></header>
    <Glide scroll label="Kind" value={kind()} onChange={(v) => setQs({ kind: v === 'all' ? undefined : v }, { replace: true })} items={[{ value: 'all', label: 'All', count: mine().length }, { value: 'plate', label: 'Plates', icon: () => <FileImage />, count: mine().filter((r) => r.type === 'plate').length }, { value: 'labels', label: 'Scan labels', icon: () => <ScanLine />, count: mine().filter((r) => r.type === 'labels').length }, { value: 'text', label: 'Text', icon: () => <FileText />, count: mine().filter((r) => r.type === 'text').length }, ...(__PREVIEW__ ? [] : [{ value: 'lesson' as const, label: 'Lessons', icon: () => <AudioWaveform />, count: mine().filter((r) => r.type === 'lesson').length }])]} />
    <Load q={q} what={done() ? 'Published items' : 'The queue'} skeleton={<div style={{ 'margin-top': '28px' }}><SkelRows n={7} h={58} /></div>} empty={() => !list().length && <Empty icon={() => <CircleCheckBig />} title={done() ? 'Nothing published here yet' : 'The queue is clear'} body={done() ? 'Approved items appear here once you publish them.' : kind() === 'all' ? 'New submissions show up here on their own.' : 'Nothing of this kind is waiting.'}><Show when={kind() !== 'all'} fallback={<Btn href={done() ? '/review' : '/review/published'}>{done() ? 'Open the queue' : 'See what is published'}</Btn>}><Btn onClick={() => setQs({ kind: undefined })}>Show everything</Btn></Show></Empty>}>{() =>
      <Show when={!done()} fallback={<ul class="res-l rq-l"><For each={[...list()].sort((a, b) => b.at - a.at)}>{(r) => <Item r={r} />}</For></ul>}><For each={GROUPS()}>{(g) => <section class="rq-g"><h2>{g.t} <span class="num faint">{g.l.length}</span></h2><ul class="res-l"><For each={g.l}>{(r) => <Item r={r} />}</For></ul></section>}</For></Show>}</Load>
  </div></main>
}
