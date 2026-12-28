import { A, useSearchParams } from '@solidjs/router'
import { CircleDashed, FilePlus2, Images, Plus } from 'lucide-solid'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import type { AuthorRow, Status } from '../lib/author'
import { caseThumb } from '../lib/cases'
import { go, setContext, setTitle } from '../lib/ui'
import { ago, attempt, Btn, Dialog, Empty, Field, Glide, Load, SkelRows } from '../ui/kit'

export const STAGE: Record<Status, string> = { draft: 'Draft', review: 'In review', published: 'Published', archived: 'Archived' }
export const Stage = (p: { s: Status; changed?: boolean }) => <span class={`tag ${{ draft: '', review: 'warn', published: 'good', archived: '' }[p.s]}`}>{p.changed ? 'Published, with changes' : STAGE[p.s]}</span>
const Item = (p: { r: AuthorRow }) => <li><A href={`/author/cases/${p.r.id}`} class="lrow rq"><span class="rq-i"><Show when={p.r.media || p.r.scan} fallback={<Images />}><img src={caseThumb({ media: p.r.media ?? undefined, scan: p.r.scan ?? undefined })} alt="" loading="lazy" /></Show></span>
  <span class="grow col" style={{ gap: '1px' }}><b class="trunc">{p.r.title || 'No title yet'}</b><span class="small muted trunc">{[p.r.modality, p.r.specialty, p.r.level].filter(Boolean).join(', ')}, last saved by {p.r.by}</span></span>
  <Show when={p.r.status === 'published'}><span class="small faint rq-c">{p.r.seal === 'radiologist' ? 'Checked by a radiologist' : p.r.seal === 'ai' ? 'Reviewed by AI' : <><CircleDashed class="rq-d" /> Not checked yet</>}</span></Show><Stage s={p.r.status} changed={p.r.changed && p.r.status === 'published'} /><time class="small faint num rq-t">{ago(p.r.at)}</time></A></li>

/** Every case that is being written, checked or shown. */
export default function Author() {
  const [qs, setQs] = useSearchParams<{ show?: string }>(), show = () => (qs.show && qs.show in STAGE ? (qs.show as Status) : 'all'), [open, setOpen] = createSignal(false), [title, setName] = createSignal(''), [err, setErr] = createSignal(''), [busy, setBusy] = createSignal(false)
  setTitle('Cases'); setContext({ kind: 'page', title: 'Cases' })
  const q = useQuery(() => api.author.list()), all = createMemo(() => q.data() ?? []), list = createMemo(() => all().filter((r) => show() === 'all' || r.status === show())), n = (s: Status) => all().filter((r) => r.status === s).length
  const start = async (e?: Event) => { e?.preventDefault(); const t = title().trim(); if (!t) { setErr('Give the case a title.'); document.getElementById('au-t')?.focus(); return } if (busy()) return; setBusy(true); let id = ''; if (await attempt(async () => { id = await api.author.create(t) }, false)) go(`/author/cases/${id}`); setBusy(false) }
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Cases</h1><Btn kind="primary" onClick={() => setOpen(true)}><Plus />New case</Btn><p>Upload pictures, mark what matters, ask the questions and write the answer. Learners see a case when it is published, and each case says who checked it.</p></header>
    <Glide scroll label="Show" value={show()} onChange={(v) => setQs({ show: v === 'all' ? undefined : v }, { replace: true })} items={[{ value: 'all', label: 'All', count: all().length }, ...(Object.keys(STAGE) as Status[]).map((s) => ({ value: s, label: STAGE[s], count: n(s) }))]} />
    <Load q={q} what="The cases" skeleton={<div style={{ 'margin-top': '28px' }}><SkelRows n={6} h={58} /></div>} empty={() => !list().length && <Empty icon={() => <FilePlus2 />} title={all().length ? 'Nothing here' : 'No cases yet'} body={all().length ? 'No case is at this step now.' : 'Start with a picture that has a clear answer.'}><Show when={all().length} fallback={<Btn kind="primary" onClick={() => setOpen(true)}><Plus />New case</Btn>}><Btn onClick={() => setQs({ show: undefined })}>Show all cases</Btn></Show></Empty>}>{() => <ul class="res-l rq-l"><For each={list()}>{(r) => <Item r={r} />}</For></ul>}</Load>
    <Dialog open={open()} onClose={() => setOpen(false)} title="New case" footer={<><Btn onClick={() => setOpen(false)}>Cancel</Btn><Btn kind="primary" busy={busy()} onClick={() => void start()}>Start writing</Btn></>}><form onSubmit={start}><Field id="au-t" label="Title" error={err()} hint="Learners read it before they look, so keep the diagnosis out of it."><input id="au-t" class="input" maxLength={120} placeholder="Cough for three weeks" value={title()} aria-invalid={!!err()} onInput={(e) => { setName(e.currentTarget.value); setErr('') }} /></Field></form></Dialog>
  </div></main>
}
