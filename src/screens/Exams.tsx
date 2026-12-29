/** Practice exams: what there is, what is under way, what is over, and how this person reads. */
import { A, useSearchParams } from '@solidjs/router'
import { AudioLines, CalendarCheck, Contrast, ExternalLink, FileText, Files, ListChecks, MapPin, Timer, Trash2, UserPlus } from 'lucide-solid'
import { createMemo, createSignal, For, type JSX, onMount, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { api, guest, useQuery } from '../lib/api'
import { db } from '../lib/db'
import { type Ask, clockText, FORMATS, minutes, type Mode, type ModeInfo, modeOf, MODES, reading, type Shelf, type Stats, trust } from '../lib/exams'
import { go, setContext, setTitle } from '../lib/ui'
import { ago, attempt, Btn, Dialog, Empty, Field, Glide, IconBtn, Load, SkelRows, Switch, toast } from '../ui/kit'
import { Bars } from '../ui/plot'

const ICON: Record<Mode, () => JSX.Element> = { daily: () => <CalendarCheck />, read: () => <Contrast />, rapid: () => <Timer />, spot: () => <MapPin />, best: () => <ListChecks />, short: () => <FileText />, long: () => <Files />, oral: () => <AudioLines /> }
const open = async (a: Ask) => attempt(async () => { const e = await api.exams.start(a); go(`/practice/exams/${e.id}`) })

/** A plan or a teacher's link can say which kind, how many and which field. */
type Preset = { mode?: string; n?: string; part?: string }
export default function Exams() {
  setTitle('Practice exams'); setContext({ kind: 'page', title: 'Practice exams' })
  const [qs, setQs] = useSearchParams<Preset & { tab?: string; task?: string }>(), tab = () => (qs.tab === 'results' ? 'results' : 'all')
  return <main class="page"><div class="wrap mid prac">
    <header class="head"><h1>Practice exams</h1><p>Marked by the server, with every answer explained afterwards.</p></header>
    <Show when={!__PREVIEW__ && !guest()} fallback={<Empty icon={() => <UserPlus />} title={__PREVIEW__ ? 'Not in this preview' : 'An account comes first'} body={__PREVIEW__ ? 'Practice exams need the real server.' : 'Exams are kept and marked on the server, so they need a free account.'}><Show when={!__PREVIEW__}><Btn kind="primary" href="/signin?new=1&next=/practice/exams">Create a free account</Btn></Show></Empty>}>
      <Show when={qs.task} fallback={<><div class="row"><Glide soft label="Practice exams" value={tab()} onChange={(v) => setQs({ tab: v === 'all' ? undefined : v })} items={[{ value: 'all', label: 'Practise' }, { value: 'results', label: 'Your results' }]} /></div><Show when={tab() === 'results'} fallback={<All mode={qs.mode} n={qs.n} part={qs.part} />}><Mine /></Show></>}>{(t) => <Task id={t()} />}</Show></Show>
  </div></main>
}

/** Work a teacher set. It opens where it was left. */
function Task(p: { id: string }) {
  const [busy, setBusy] = createSignal(false), at = () => p.id.split('.'), k = () => db.classes.find((c) => c.id === at()[0]), a = () => k()?.assignments.find((x) => x.id === at()[1]), m = () => modeOf(a()?.ref ?? '')
  return <Show when={a()} fallback={<Empty icon={() => <ListChecks />} title="This work is not here" body="It may be closed, or it was set for another class."><Btn href="/practice/exams">Practice exams</Btn></Empty>}><section class="panel prac-c ex-task"><div class="col gap3"><h2>{a()!.title}</h2><p class="muted">{m().t}, {a()!.count} {m().unit[a()!.count === 1 ? 0 : 1]}, set by {k()!.name}.{m().secs ? ` You have ${minutes(m().secs * a()!.count)}. The clock starts when you press Start and does not stop.` : ' There is no clock.'} The result goes to your class.</p><div class="row wrap"><Btn kind="primary" busy={busy()} onClick={async () => { setBusy(true); await open({ task: at().join('/') }); setBusy(false) }}>Start</Btn></div></div></section></Show>
}

function All(p: Preset) {
  const q = useQuery(() => api.exams.list()), [set, setSet] = createSignal<ModeInfo>(), [busy, setBusy] = createSignal('')
  const drop = async (id: string) => { setBusy(id); if (await attempt(() => api.exams.drop(id))) { toast('Thrown away.'); q.retry() } setBusy('') }
  return <Load q={q} what="Practice exams" skeleton={<SkelRows n={6} h={60} />}>{(d) => { const open_ = createMemo(() => d().list.filter((x) => !x.ended)), past = createMemo(() => d().list.filter((x) => x.ended)), today = () => d().list.find((x) => x.today)
    const daily = async () => { const t = today(); if (t) { go(`/practice/exams/${t.id}`, { replace: p.mode === 'daily' }); return } setBusy('daily'); await open({ mode: 'daily', n: 5 }); setBusy('') }
    onMount(() => { if (p.mode === 'daily') { if (d().have.length) void daily() } else if (MODES.some((m) => m.id === p.mode)) setSet(modeOf(p.mode!)) })
    return <><Show when={open_().length}><section><div class="shelf-h"><h2>Under way</h2></div><ul class="res-l"><For each={open_()}>{(x) => <li class="row ex-o"><A class="lrow" href={`/practice/exams/${x.id}`}>{ICON[x.mode]()}<span class="grow col" style={{ gap: 0 }}><b>{modeOf(x.mode).t}</b><span class="small muted num">{x.answered} of {x.of} answered, begun {ago(x.started)}{x.ends ? ', the clock is running' : ''}</span></span><span class="small link">Go on</span></A><IconBtn label="Throw away" disabled={busy() === x.id} onClick={() => void drop(x.id)}><Trash2 /></IconBtn></li>}</For></ul></section></Show>
      <section><ul class="ways ex-w"><For each={MODES}>{(m) => { const done = () => m.id === 'daily' && today()?.ended, none = () => (m.id === 'spot' ? !d().spots : !d().have.length)
        return <li><button type="button" class="way" disabled={none() || !!busy()} aria-busy={busy() === m.id || undefined} onClick={async () => { if (m.id === 'daily') await daily(); else setSet(m) }}>{ICON[m.id]()}<span class="grow col" style={{ gap: 0 }}><b>{m.t}</b><span class="small muted">{none() ? 'Coming once its questions are checked.' : done() ? `Done for today: ${today()!.total}%. New ones come tomorrow.` : m.s}</span></span><Show when={done()}><span class="tag good">Done</span></Show></button></li> }}</For></ul></section>
      <Show when={past().length}><section><div class="shelf-h"><h2>Finished</h2><A class="link small" href="/practice/exams?tab=results">Your results</A></div><ul class="res-l"><For each={past().slice(0, 12)}>{(x) => <li><A href={`/practice/exams/${x.id}`} class="lrow"><span class="grow trunc">{modeOf(x.mode).t}, <span class="num">{x.of}</span> {modeOf(x.mode).unit[x.of === 1 ? 0 : 1]}</span><span class="num small faint">{ago(x.ended!)}</span><b class="num prac-s">{x.total}%</b></A></li>}</For></ul></section></Show>
      <section class="col gap2 small muted"><p>Only cases that somebody has checked come up here. Every answer says who checked it. Strata has no link with any exam board. It follows public formats, as they were on {FORMATS.read}: <For each={FORMATS.links}>{(l, i) => <>{i() ? ', ' : ''}<a class="link" href={l.href} target="_blank" rel="noreferrer">{l.t}<ExternalLink /></a></>}</For>. Read the official page before you sit an exam, because formats change.</p></section>
      <Setup m={set()} n={p.n} part={p.part} shelf={d()} close={() => setSet(undefined)} /></> }}</Load>
}

function Setup(p: { m?: ModeInfo; n?: string; part?: string; shelf: Shelf; close: () => void }) {
  const [f, set] = createStore({ n: p.n ?? '', timed: true, specialty: p.shelf.have.some((h) => h.specialty === p.part) ? p.part! : '', modality: '' }), [busy, setBusy] = createSignal(false), m = () => p.m ?? MODES[1]!, spot = () => m().id === 'spot'
  // only what there is, with how many
  const fits = (s: string, k: string) => p.shelf.have.filter((h) => (!s || h.specialty === s) && (!k || h.modality === k)).reduce((a, h) => a + h.n, 0), kind = () => m().fixed ?? f.modality, there = createMemo(() => (spot() ? p.shelf.spots : fits(f.specialty, kind())))
  const list = (k: 'specialty' | 'modality') => [...new Set(p.shelf.have.map((h) => h[k]))].map((v) => ({ v, n: k === 'specialty' ? fits(v, kind()) : fits(f.specialty, v) })).filter((x) => x.n), sizes = createMemo(() => { const l = m().n.filter((v) => v <= there()); return l.length ? l : there() ? [there()] : [] }), size = () => (sizes().includes(+f.n) ? +f.n : (sizes()[Math.min(1, sizes().length - 1)] ?? 0)), clock = () => (m().always || f.timed) && m().secs > 0
  const start = async () => { if (!size()) return; setBusy(true); if (await open({ mode: m().id, n: size(), timed: clock(), ...(spot() ? {} : { specialty: f.specialty, modality: m().fixed ? '' : f.modality }) })) p.close(); setBusy(false) }
  return <Dialog open={!!p.m} onClose={p.close} title={m().t} footer={<><Btn onClick={p.close}>Cancel</Btn><Btn kind="primary" busy={busy()} disabled={!size()} onClick={() => void start()}>Start</Btn></>}><div class="col gap4">
    <p>{m().s}</p><Show when={m().like}><p class="small muted">{m().like} Strata has no link with the exam board.</p></Show>
    <Show when={!spot()}><Field id="ex-sp" label="Part of radiology"><select id="ex-sp" class="input" value={f.specialty} onChange={(e) => set('specialty', e.currentTarget.value)}><option value="">All of it</option><For each={list('specialty')}>{(x) => <option value={x.v}>{x.v} ({x.n})</option>}</For></select></Field>
      <Show when={!m().fixed}><Field id="ex-mo" label="Kind of picture"><select id="ex-mo" class="input" value={f.modality} onChange={(e) => set('modality', e.currentTarget.value)}><option value="">All kinds</option><For each={list('modality')}>{(x) => <option value={x.v}>{x.v} ({x.n})</option>}</For></select></Field></Show></Show>
    <Show when={sizes().length} fallback={<p class="note">There are no checked questions for this choice yet. Choose something wider.</p>}><div class="col gap2"><span class="field-l">How many {m().unit[1]}?</span><Glide soft block label="How many" value={String(size())} onChange={(v) => set('n', v)} items={sizes().map((v) => ({ value: String(v), label: String(v) }))} /></div></Show>
    <Show when={m().secs && !m().always}><div class="row between"><span class="col" style={{ gap: 0 }}><b>Against the clock</b><span class="small muted">Leave it off to take your time.</span></span><Switch label="Against the clock" on={f.timed} onChange={(v) => set('timed', v)} /></div></Show>
    <p class="small muted num" aria-live="polite">{clock() ? `You have ${minutes(m().secs * size())}. The clock is on the server and does not stop when you leave.` : 'No clock. You can leave and go on later.'}</p></div></Dialog>
}

function Mine() {
  const q = useQuery(() => api.exams.stats()), pc = (a: number, b: number) => Math.round((100 * a) / Math.max(1, b))
  const bars = (l: Stats['topic']) => [...l].filter((x) => x.k).sort((a, b) => pc(a.ok, a.n) - pc(b.ok, b.n) || b.n - a.n).map((x) => ({ label: x.k, value: pc(x.ok, x.n), note: `${x.ok} of ${x.n}` }))
  return <Load q={q} what="Your results" skeleton={<SkelRows n={6} h={44} />} empty={(d) => !d.n && <Empty icon={() => <ListChecks />} title="Nothing to show yet" body="Finish an exam or a case, and you see here what you are good at and what to practise."><Btn kind="primary" href="/practice/exams">Choose an exam</Btn></Empty>}>{(d) => { const s = d(), r = reading(s.read), weak = bars(s.topic).filter((x) => +x.note.split(' of ')[1]! >= 3)[0]
    return <><header class="res-h"><b class="num res-n">{pc(s.ok, s.n)}%</b><div class="col gap1"><h2>Right over {s.n} questions</h2><p class="muted">{weak && weak.value < 80 ? `Practise ${weak.label.toLowerCase()} next: ${weak.note} right so far.` : 'No single weak point stands out yet.'} Spoken exams are not counted, because you judge those yourself.</p></div></header>
      <Show when={s.read.tp + s.read.fn + s.read.tn + s.read.fp}><section class="res-s"><h2>Normal or not</h2><div class="ex-3"><Show when={r.sens !== null}><div class="panel"><b class="num">{r.sens}%</b><span class="small">of abnormal examinations found</span><span class="tiny faint num">Sensitivity, {s.read.tp} of {s.read.tp + s.read.fn}</span></div></Show><Show when={r.spec !== null}><div class="panel"><b class="num">{r.spec}%</b><span class="small">of normal ones called normal</span><span class="tiny faint num">Specificity, {s.read.tn} of {s.read.tn + s.read.fp}</span></div></Show><Show when={r.placed !== null}><div class="panel"><b class="num">{r.placed}%</b><span class="small">of findings marked in the right place</span><span class="tiny faint num">{s.read.placed} of {s.read.tp + s.read.fn}</span></div></Show></div></section></Show>
      <section class="res-s"><h2>By finding</h2><Bars label="Share right by finding" items={bars(s.topic)} max={100} f={(v) => `${v}%`} /></section>
      <div class="prac-2"><section class="res-s"><h2>By part of radiology</h2><Bars label="Share right by part of radiology" items={bars(s.specialty)} max={100} f={(v) => `${v}%`} /></section><section class="res-s"><h2>By kind of picture</h2><Bars label="Share right by kind of picture" items={bars(s.modality)} max={100} f={(v) => `${v}%`} /></section></div>
      <section class="res-s"><h2>How far you can trust yourself</h2><p class="muted">{trust(s.sure)}</p><Bars label="Share right by how sure you were" items={s.sure.filter((x) => x.n).map((x) => ({ label: ['A guess', 'Fairly sure', 'Certain'][x.sure - 1]!, value: pc(x.ok, x.n), note: `${x.ok} of ${x.n}` }))} max={100} f={(v) => `${v}%`} /></section>
      <Show when={s.pace.length}><section class="res-s"><h2>Your pace</h2><ul class="res-l"><For each={s.pace}>{(x) => <li class="lrow"><span class="grow">{modeOf(x.mode).t}</span><span class="num small muted">{modeOf(x.mode).secs ? `${clockText(modeOf(x.mode).secs * 1000)} allowed` : ''}</span><b class="num prac-s">{clockText(x.seconds * 1000)}</b></li>}</For></ul></section></Show></> }}</Load>
}
