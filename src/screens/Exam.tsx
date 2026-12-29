/** One practice exam: sitting it, its result, and every question again with its answer. */
import { A, useParams, useSearchParams } from '@solidjs/router'
import { Check, ChevronLeft, ChevronRight, Info, Layers2, Search, Timer, X } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, Switch, Match, untrack } from 'solid-js'
import { createStore, unwrap } from 'solid-js/store'
import { api, type ApiError, useQuery } from '../lib/api'
import { cases, type Room } from '../lib/cases'
import { answered, clockText, type Item, type Mine, modeOf, type Put, type Sitting } from '../lib/exams'
import { setContext, setPalette, setSitting, setTitle, setTutorOpen } from '../lib/ui'
import { Choices, PictureCredits, Points, SURE } from '../ui/answers'
import { Stamp } from '../ui/checked'
import { attempt, Btn, Dialog, Empty, Field, Glide, IconBtn, Load, toast } from '../ui/kit'
import { Bars } from '../ui/plot'
import { Reader } from '../ui/reader'
import { ReportLink } from '../ui/report'

const PARTS = ['Findings', 'What is normal', 'Conclusion']
/** What somebody typed and has not handed in yet. It stays in this browser, so that a refresh loses nothing. */
type Draft = { free: string; parts: string[] }
const [form, setForm] = createSignal<'free' | 'parts'>('free')
const blank = (): Draft => ({ free: '', parts: PARTS.map(() => '') })
const written = (d: Draft) => (form() === 'free' ? d.free.trim() : d.parts.map((t, i) => (t.trim() ? `${PARTS[i]}: ${t.trim()}` : '')).filter(Boolean).join('\n'))

/** The reader of cases, fed with one question. */
function roomOf(x: Item, done: boolean): Room {
  const marks = (x.at ? [{ study: 0, ...x.at }] : done && x.mine.mark ? [{ ...x.mine.mark, ok: !!x.key?.placed }] : []) as Room['marks']
  return { attempt: '', id: '', n: 1, stage: done ? 'done' : x.k === 'read' ? 'look' : 'think', tries: 0, found: false, counts: false, marks, title: '', region: 'thorax', modality: x.modality ?? '', specialty: '', level: '', minutes: 0, age: x.age ?? '', history: x.history ?? '', ask: '', studies: x.studies ?? [], ...(done || x.k !== 'read' ? { think: { signs: [], dx: [], next: [], finds: (x.finds ?? []).filter((f) => f.p.length), labels: {}, write: false, normal: false } } : {}) }
}

function Play(p: { first: Sitting }) {
  const id = p.first.id, m = modeOf(p.first.mode), n = p.first.items.length, KEEP = `strata.exam.${id}`, skew = p.first.now - Date.now()
  const [e, setE] = createSignal(p.first), [qs, setQs] = useSearchParams<{ q?: string }>(), [mine, setMine] = createStore<Mine[]>(p.first.items.map((x) => ({ ...x.mine }))), [drafts, setDrafts] = createStore<Record<number, Draft>>({}), [busy, setBusy] = createSignal(''), [late, setLate] = createSignal(false), [sure, setSure] = createSignal(false), [now, setNow] = createSignal(Date.now())
  if (!p.first.done) try { setDrafts(JSON.parse(localStorage.getItem(KEEP) ?? '{}') as Record<number, Draft>) } catch { /* nothing kept */ }
  setTitle(m.t); setContext({ kind: 'page', title: m.t }); if (!p.first.done) { setTutorOpen(false); setPalette(false) }
  createEffect(() => setSitting(!e().done)); onCleanup(() => setSitting(false))
  const has = (i: number) => answered(e().items[i]!.k, mine[i]!, e().items[i]!.of), begin = Math.max(0, p.first.items.findIndex((_, i) => !has(i)))
  const at = createMemo(() => { const k = Math.trunc(Number(qs.q)); return k >= 1 && k <= n ? k - 1 : e().done ? -1 : begin }), item = () => e().items[at()]!, open = createMemo(() => e().items.filter((x, i) => !x.gone && !has(i)).length)
  const spent = p.first.items.map((x) => x.mine.ms ?? 0); let since = Date.now()
  const count = () => { if (!document.hidden && at() >= 0) spent[at()]! += Date.now() - since; since = Date.now() }
  const move = (k: number) => { count(); setQs({ q: k < 0 ? undefined : String(k + 1) }, { replace: true, scroll: false }) }

  // ---- saving: every change goes out on its own, in order, and again after a lost connection ----
  const dirty = new Set<number>(); let line: Promise<unknown> = Promise.resolve(), timer = 0
  const turn = <T,>(f: () => Promise<T>) => { const r = line.then(f, f); line = r.catch(() => {}); return r }, code = (x: unknown) => (x as ApiError).code
  const body = (i: number): Put => { const v = unwrap(mine[i]!), k = e().items[i]!.k, base = { i, ms: Math.round(spent[i]!) }; return k === 'oral' ? { ...base, ticks: v.said?.at(-1)?.ticks } : { ...base, sure: v.sure, ...(k === 'read' ? { normal: v.normal, ...(v.normal === false && v.mark ? { mark: v.mark } : {}) } : k === 'report' ? { pick: v.pick, next: v.next } : { pick: v.pick }) } }
  const save = () => turn(async () => { for (const i of [...dirty]) { dirty.delete(i); try { await api.exams.answer(id, body(i)) } catch (x) { if (code(x) !== 'invalid') dirty.add(i); throw x } } })
  const over = async () => { const x = await api.exams.read(id); setE(x); if (x.done) { move(-1); toast('The time is over. Your answers were marked.') } }
  const kick = () => { clearTimeout(timer); void save().then(() => setLate(false), (x) => { if (code(x) === 'conflict') { void over().catch(() => {}); return } if (code(x) === 'auth') return; if (code(x) === 'invalid') { toast((x as Error).message, { bad: true }); return } setLate(true); timer = window.setTimeout(kick, 3000) }) }
  const change = (v: Partial<Mine>) => { const i = at(); if (e().done || busy() === 'end') return; count(); setMine(i, v); dirty.add(i); clearTimeout(timer); timer = window.setTimeout(kick, 250) }
  const typed = (i: number, d: Partial<Draft>) => { setDrafts(i, (o) => ({ ...(o ?? blank()), ...d })); try { localStorage.setItem(KEEP, JSON.stringify(unwrap(drafts))) } catch { /* private mode */ } }
  /** Words are handed in for good, because the answer to them comes back. */
  const tell = async (i: number, text: string) => {
    if (busy()) return; count(); setBusy('say')
    await attempt(async () => { try { await save(); const x = await turn(() => api.exams.answer(id, { i, text, ms: Math.round(spent[i]!) })); setE((o) => ({ ...o, items: o.items.map((y, k) => (k === i ? x : y)) })); setMine(i, { ...x.mine }); typed(i, blank()) } catch (x) { if (code(x) !== 'conflict') throw x; await over() } }); setBusy('')
  }
  /** Marks it. A report that was typed but not handed in counts as it stands. */
  const finish = async () => {
    if (busy() === 'end' || e().done) return; setSure(false); count(); setBusy('end'); clearTimeout(timer)
    const ok = await attempt(async () => {
      try { await save(); for (const [i, x] of e().items.entries()) { const t = drafts[i] && x.k === 'report' && !mine[i]!.said?.length ? written(drafts[i]!) : ''; if (t) await api.exams.answer(id, { i, text: t, ms: Math.round(spent[i]!) }) } } catch (x) { if (code(x) !== 'conflict') throw x }
      const x = await api.exams.finish(id); setE(x); move(-1); scrollTo(0, 0)
    }); setBusy(''); if (ok) try { localStorage.removeItem(KEEP) } catch { /* private mode */ }
    return ok
  }
  const left = createMemo(() => { const t = e().ends; return t === null || e().done ? null : t - now() - skew }), ask = () => (open() ? setSure(true) : void finish())
  onMount(() => {
    const t = setInterval(() => { setNow(Date.now()); const l = left(); if (l !== null && l <= 0 && !busy() && !e().done) void finish().then((ok) => { if (!ok) setTimeout(() => setNow(Date.now()), 3000) }) }, 250), seen = () => { if (document.hidden) { spent[at()]! += Date.now() - since } since = Date.now() }
    const key = (k: KeyboardEvent) => {
      const g = k.target as HTMLElement; if (k.defaultPrevented || k.ctrlKey || k.metaKey || k.altKey || /^(TEXTAREA|SELECT)$/.test(g.tagName) || (g.tagName === 'INPUT' && !/^(radio|checkbox)$/.test((g as HTMLInputElement).type)) || document.querySelector('dialog[open]') || at() < 0) return
      if (k.key === '.' && at() < n - 1) { move(at() + 1); return } if (k.key === ',' && at() > 0) { move(at() - 1); return } if (e().done) return
      const x = item(), d = +k.key; if (x.k === 'read') { if (k.key === 'n') change({ normal: true, mark: undefined }); else if (k.key === 'x') change({ normal: false }) } else if (x.opts && d >= 1 && d <= x.opts.length) change({ pick: d - 1 })
    }
    addEventListener('keydown', key); document.addEventListener('visibilitychange', seen); onCleanup(() => { clearInterval(t); clearTimeout(timer); removeEventListener('keydown', key); document.removeEventListener('visibilitychange', seen); if (dirty.size && !e().done) void save().catch(() => {}) })
  })

  return <Show when={at() >= 0} fallback={<Result e={e()} open={move} />}>
    <main class="scanv casev exam list">
      <header class="scanv-h"><Show when={e().done} fallback={<A href="/practice/exams" class="icon-btn" aria-label="Leave, and go on later"><ChevronLeft /></A>}><IconBtn label="Back to the result" onClick={() => move(-1)}><ChevronLeft /></IconBtn></Show><h1 class="grow trunc">{m.t}</h1><span class="num small muted ex-c">{at() + 1} of {n}</span>
        <Show when={left() !== null}><span class="num ex-t row" classList={{ warn: left()! < 60_000 }} role="timer" aria-label="Time left"><Timer />{clockText(left()!)}</span></Show><Show when={!e().done}><Btn sm kind={open() ? undefined : 'primary'} busy={busy() === 'end'} onClick={ask}>Hand in</Btn></Show></header>
      <Show when={`${at()}${e().done}`} keyed>{(_k) => { const i = untrack(at); return <Question e={e()} i={i} mine={mine[i]!} draft={drafts[i] ?? blank()} change={change} typed={(d) => typed(i, d)} tell={tell} busy={busy()} late={late()} nav={<>
        <div class="row between"><Btn sm disabled={at() === 0} onClick={() => move(at() - 1)}><ChevronLeft />Before</Btn><Show when={at() < n - 1} fallback={<Show when={!e().done} fallback={<Btn sm onClick={() => move(-1)}>The result</Btn>}><Btn sm kind="primary" busy={busy() === 'end'} onClick={ask}>Hand in</Btn></Show>}><Btn sm kind={!e().done && has(at()) ? 'primary' : undefined} onClick={() => move(at() + 1)}>Next<ChevronRight /></Btn></Show></div>
        <Show when={n > 1}><ol class="ex-n" aria-label="Questions"><For each={e().items}>{(_, i) => { const r = () => e().result?.items[i()]; return <li><button type="button" class="num" aria-current={i() === at() ? 'step' : undefined} aria-label={`Question ${i() + 1}, ${e().done ? (r()?.ok ? 'right' : 'not right') : has(i()) ? 'answered' : 'open'}`} classList={{ on: !e().done && has(i()), ok: e().done && !!r()?.ok, bad: e().done && !r()?.ok }} onClick={() => move(i())}>{i() + 1}</button></li> }}</For></ol></Show></>} /> }}</Show>
    </main>
    <Dialog open={sure()} onClose={() => setSure(false)} title="Hand it in?" footer={<><Btn onClick={() => setSure(false)}>Go on</Btn><Btn kind="primary" onClick={() => void finish()}>Hand in</Btn></>}><p>{open() === 1 ? 'One question has' : `${open()} questions have`} no full answer yet. They count as wrong, and nothing can be changed afterwards.</p></Dialog>
  </Show>
}

type QP = { e: Sitting; i: number; mine: Mine; draft: Draft; change: (v: Partial<Mine>) => void; typed: (d: Partial<Draft>) => void; tell: (i: number, text: string) => Promise<void>; busy: string; late: boolean; nav: unknown }
function Question(p: QP) {
  let panel!: HTMLElement
  const x = createMemo(() => p.e.items[p.i]!), done = p.e.done, room = createMemo(() => roomOf(x(), done)), nothing = 'Marks inside the outline count.'
  const Options = (o: { name: string; legend: string; l: string[]; v?: number; set: (i: number) => void }) => <fieldset class="case-f"><legend>{o.legend}</legend><For each={o.l}>{(t, i) => <label class="check"><input type="radio" name={o.name} checked={o.v === i()} onChange={() => o.set(i())} /><span>{t}</span></label>}</For></fieldset>
  const Sure = () => <div class="col gap2"><span class="small muted">How sure are you?</span><Glide soft block label="How sure are you?" value={p.mine.sure ? (String(p.mine.sure) as '1') : ''} onChange={(v) => p.change({ sure: +v })} items={SURE} /></div>
  createEffect(on(() => x().past?.length, () => panel?.querySelector('.ex-now')?.scrollIntoView({ block: 'nearest' }), { defer: true }))
  return <><Show when={!x().gone && x().studies?.length} fallback={<section class="scanv-m" aria-label="Pictures"><Empty mid icon={() => <Search />} title="This question was taken out" body="Its pictures are being corrected. Leave it out, nobody loses by it." /></section>}>
      <Reader room={room()} mark={x().k === 'read' && p.mine.normal === false ? p.mine.mark : undefined} lit={done && room().think?.finds.length ? { k: 1, find: 0 } : undefined} onMark={(k) => { if (!done && x().k === 'read') p.change({ normal: false, mark: k }) }} /></Show>
    <aside class="scanv-l case-p" ref={panel} aria-label="Question"><div class="case-b">
      <Show when={p.late}><p class="note warn" role="status"><Info /><span>Your last answer is not saved yet. Strata keeps trying, so stay on this page.</span></p></Show>
      <Show when={x().history}><p class={x().k === 'read' ? '' : 'lead'}>{x().history}</p></Show>
      <Show when={!done} fallback={<Answer x={x()} />}><Switch>
        <Match when={x().k === 'read'}><div class="col gap3"><span class="field-l">Is this normal?</span><div class="ex-2" role="group" aria-label="Is this normal?"><Btn aria-pressed={p.mine.normal === true} data-keys="N" tip="Normal" onClick={() => p.change({ normal: true, mark: undefined })}>Normal</Btn><Btn aria-pressed={p.mine.normal === false} data-keys="X" tip="Abnormal" onClick={() => p.change({ normal: false })}>Abnormal</Btn></div>
          <p class="small muted" role="status">{p.mine.normal === false ? (p.mine.mark ? `Your mark is on the picture. Tap again to move it. ${nothing}` : 'Now tap the place on the picture. The place is half of the mark.') : 'If something is wrong, tap it on the picture.'}</p></div><Sure /></Match>
        <Match when={x().opts && x().k !== 'report'}><Options name="pick" legend={x().q ?? ''} l={x().opts!} v={p.mine.pick} set={(i) => p.change({ pick: i })} /><Sure /></Match>
        <Match when={x().k === 'report'}><Show when={x().mine.said?.length} fallback={<><div class="col gap2"><Glide soft block label="How to write" value={form()} onChange={setForm} items={[{ value: 'free', label: 'Free text' }, { value: 'parts', label: 'With headings' }]} /></div>
            <Show when={form() === 'free'} fallback={<For each={PARTS}>{(t, i) => <Field id={`ex-w${i()}`} label={t}><textarea id={`ex-w${i()}`} class="input ex-s" rows={3} maxLength={1300} value={p.draft.parts[i()]} onInput={(k) => p.typed({ parts: p.draft.parts.map((v, j) => (j === i() ? k.currentTarget.value : v)) })} /></Field>}</For>}><Field id="ex-w" label="Your report" hint="Short is fine: what it is, where, how it looks, what follows."><textarea id="ex-w" class="input" rows={8} maxLength={4000} value={p.draft.free} onInput={(k) => p.typed({ free: k.currentTarget.value })} /></Field></Show>
            <div class="row wrap"><Btn kind="primary" busy={p.busy === 'say'} disabled={!written(p.draft)} onClick={() => void p.tell(p.i, written(p.draft))}>Hand in the report</Btn></div><p class="small muted">After that you choose the diagnosis and the next step. The report cannot be changed any more.</p></>}>
          <div class="case-m small"><b>Your report</b><p>{x().mine.said![0]!.text}</p></div><Options name="pick" legend="Most likely diagnosis" l={x().opts ?? []} v={p.mine.pick} set={(i) => p.change({ pick: i })} /><Show when={x().nexts?.length}><Options name="next" legend="Best next step" l={x().nexts!} v={p.mine.next} set={(i) => p.change({ next: i })} /></Show><Sure /></Show></Match>
        <Match when={x().k === 'oral'}><For each={x().past}>{(s, k) => <section class="col gap3 ex-p" classList={{ 'ex-now': k() === x().past!.length - 1 }}><h2>{s.q}</h2><div class="case-m small"><b>You said</b><p>{s.text || 'Nothing'}</p></div><Show when={s.model}><p class="small ex-l">{s.model}</p></Show>
              <fieldset class="case-f"><legend class="small">{k() === x().past!.length - 1 ? 'Did you say it? Correct the ticks, honestly.' : 'What you said'}</legend><For each={s.points}>{(q, j) => <label class="check"><input type="checkbox" disabled={k() !== x().past!.length - 1} checked={p.mine.said?.[k()]?.ticks[j()] ?? q.ok} onChange={(c) => { const said = p.mine.said!.map((o, a) => (a === k() ? { ...o, ticks: s.points.map((_, b) => (b === j() ? c.currentTarget.checked : !!o.ticks[b])) } : o)); p.change({ said }) }} /><span>{q.t}</span></label>}</For></fieldset></section>}</For>
          <Show when={x().q} fallback={<p class="note good"><Check /><span>That was the last question on this case.</span></p>}>{(q) => <section class="col gap3 ex-now"><p class="small muted num">Question {(x().past?.length ?? 0) + 1} of {x().of}</p><h2>{q()}</h2><Field id="ex-o" label="Say it aloud first, then write down your main points"><textarea id="ex-o" class="input ex-s" rows={4} maxLength={4000} value={p.draft.free} onInput={(k) => p.typed({ free: k.currentTarget.value })} /></Field><div class="row wrap"><Btn kind="primary" busy={p.busy === 'say'} onClick={() => void p.tell(p.i, p.draft.free.trim())}>{p.draft.free.trim() ? 'That is my answer' : 'I do not know'}</Btn></div></section>}</Show></Match>
      </Switch></Show>
      {p.nav as never}</div></aside></>
}

/** What was right, once the exam is over. */
function Answer(p: { x: Item }) {
  const x = p.x, k = x.key, right = (l: string[] | undefined, w: string[] | undefined, at: number | null | undefined) => (l ?? []).map((t, i) => ({ t, ok: i === at, why: w?.[i] ?? '' })), seal = createMemo(() => k?.seal ?? cases().find((c) => c.id === x.case?.id)?.seal)
  const said = () => { const called = x.mine.normal; return k?.normal ? (called ? 'It is normal, and you said so.' : called === false ? 'It is normal. You saw something that is not there.' : 'It is normal. You gave no answer.') : called ? `It is not normal: ${x.name ?? ''}. You called it normal.` : called === undefined ? `It is not normal: ${x.name ?? ''}. You gave no answer.` : k?.placed ? `Right, and in the right place: ${x.name ?? ''}.` : `Right, it is not normal: ${x.name ?? ''}. ${x.mine.mark ? 'Your mark was somewhere else.' : 'You did not show where.'}` }
  return <Show when={k || x.past} fallback={<p class="muted">There is nothing to show for this question any more.</p>}>
    <Show when={x.k === 'read'}><p class={`note ${(k!.normal ? x.mine.normal === true : k!.placed && x.mine.normal === false) ? 'good' : 'warn'}`}>{(k!.normal ? x.mine.normal === true : k!.placed && x.mine.normal === false) ? <Check /> : <Info />}<span>{said()}</span></p><Show when={k!.reveal?.length}><ul class="case-t"><For each={k!.reveal}>{(t) => <li>{t}</li>}</For></ul></Show></Show>
    <Show when={x.k === 'spot'}><section class="col gap3"><h2>{x.q}</h2><Choices l={right(x.opts, undefined, k!.pick)} mine={x.mine.pick} /><Show when={k!.note}><p>{k!.note}</p></Show><Show when={k!.slug}><p><A class="link" href={`/atlas?s=${k!.slug}`}>See it on the body</A></p></Show></section></Show>
    <Show when={x.k === 'dx' || x.k === 'next'}><section class="col gap3"><h2>{x.q}</h2><Choices l={right(x.opts, k!.why, k!.pick)} mine={x.mine.pick} /></section></Show>
    <Show when={x.k === 'report'}><Show when={x.mine.said?.[0]?.text}><div class="case-m small"><b>You wrote</b><p>{x.mine.said![0]!.text}</p></div></Show><Points l={k!.words ?? []} yes=", in your report" no=", not in your report" /></Show>
    <Show when={(x.k === 'read' || x.k === 'report') && k?.describe}><section class="col gap3"><h2>In a report</h2><p>{k!.describe}</p></section></Show>
    <Show when={x.k === 'report'}><section class="col gap3"><h2>Diagnosis</h2><Choices l={right(x.opts, k!.why, k!.pick)} mine={x.mine.pick} /></section><Show when={x.nexts?.length}><section class="col gap3"><h2>What to do next</h2><Choices l={right(x.nexts, k!.whyNext, k!.next)} mine={x.mine.next} /></section></Show></Show>
    <Show when={x.k === 'oral'}><For each={x.past} fallback={<p class="muted">You did not answer this one.</p>}>{(s) => <section class="col gap3 ex-p"><h2>{s.q}</h2><div class="case-m small"><b>You said</b><p>{s.text || 'Nothing'}</p></div><Show when={s.model}><p class="small ex-l">{s.model}</p></Show><Points l={s.points.map((q) => ({ t: q.t, hit: q.ok }))} yes=", said" no=", not said" /></section>}</For></Show>
    <Show when={x.mine.sure === 3 && x.k !== 'oral' && (x.k === 'read' ? x.mine.normal !== k?.normal : x.mine.pick !== k?.pick)}><p class="small muted">You were certain here. This one is worth a second look.</p></Show>
    <Show when={x.case}>{(c) => <div class="row wrap"><Btn sm href={`/cases/${c().id}`}>Open the whole case</Btn></div>}</Show>
    <PictureCredits studies={x.studies ?? []} /><Stamp seal={seal()} /><Show when={x.case || k?.slug !== undefined}><ReportLink id={x.case ? `case-${x.case.id}` : `spot-${k?.slug || 'picture'}`} title={x.case?.title ?? x.studies?.[0]?.title} /></Show>
  </Show>
}

function Result(p: { e: Sitting; open: (i: number) => void }) {
  const m = modeOf(p.e.mode), r = p.e.result!, l = r.items, own = p.e.mode === 'oral', reads = l.filter((d) => d.normal !== undefined && d.normal !== null && d.answered), odd = reads.filter((d) => !d.normal), fine = reads.filter((d) => d.normal), missed = l.some((d) => !d.ok && d.answered && !d.own)
  const secs = Math.round(l.reduce((a, d) => a + d.ms, 0) / 1000), group = (f: (d: (typeof l)[number]) => string) => [...new Set(l.map(f))].map((k) => { const x = l.filter((d) => f(d) === k); return { label: k, value: Math.round((100 * x.filter((d) => d.ok).length) / x.length), note: `${x.filter((d) => d.ok).length} of ${x.length}` } })
  setContext({ kind: 'page', title: `${m.t}, ${r.total}%` })
  return <main class="page"><div class="wrap narrow"><header class="res-h"><b class="num res-n">{r.total}%</b><div class="col gap1"><h1>{m.t}</h1><p class="muted num">{own ? 'This is how you judged yourself.' : `${r.right} of ${r.of} fully right`}{!own && secs >= 5 ? ` in ${clockText(secs * 1000)}.` : own ? '' : '.'}{p.e.task ? ' Your class has it.' : ''}</p></div></header>
    <div class="row wrap res-a"><Btn kind="primary" href="/practice/exams">Another one</Btn><Show when={missed}><Btn href="/practice/cards"><Layers2 />What you missed is on cards</Btn></Show><Btn kind="plain" href="/practice/exams?tab=results">All my results</Btn></div>
    <Show when={reads.length}><section class="res-s"><h2>Normal or not</h2><ul class="case-y"><Show when={odd.length}><li class={odd.every((d) => d.called === false) ? '' : 'no'}>{odd.every((d) => d.called === false) ? <Check /> : <X />}You found {odd.filter((d) => d.called === false).length} of {odd.length} abnormal ones, {odd.filter((d) => d.placed).length} of them in the right place.</li></Show><Show when={fine.length}><li class={fine.every((d) => d.called) ? '' : 'no'}>{fine.every((d) => d.called) ? <Check /> : <X />}You called {fine.filter((d) => d.called).length} of {fine.length} normal ones normal.</li></Show></ul></section></Show>
    <Show when={!own && group((d) => d.topic).length > 1 && l.length > 4}><section class="res-s"><h2>By finding</h2><Bars label="Share right by finding" items={group((d) => d.topic)} max={100} f={(v) => `${v}%`} /></section></Show>
    <section class="res-s"><h2>Every question</h2><ul class="res-l"><For each={p.e.items}>{(x, i) => { const d = l[i()]; return <li><button type="button" class="lrow" onClick={() => p.open(i())}><span class={`res-i ${d?.ok ? 'ok' : ''}`}>{d?.ok ? <Check /> : <X />}</span><span class="grow col" style={{ gap: 0 }}><b>{d?.n || x.name || x.q || 'Taken out'}</b><span class="small muted">{[d?.modality, !d?.answered ? 'no answer' : !d.ok && d.got > 0 ? `${Math.round(d.got * 100)}%` : ''].filter(Boolean).join(', ')}</span></span><ChevronRight /></button></li> }}</For></ul></section>
    <p class="tiny faint">For learning only. This is not an official exam, and the result says nothing about one.</p></div></main>
}

export default function Exam() {
  const p = useParams<{ id: string }>(), q = useQuery(() => api.exams.read(p.id), () => p.id)
  return <Show when={!/not here any more/.test(q.error()?.message ?? '')} fallback={<main class="page"><div class="wrap narrow"><Empty icon={() => <Search />} title="No exam at this address" body="It may have been thrown away."><Btn href="/practice/exams">Practice exams</Btn></Empty></div></main>}>
    <Load page q={q} what="The exam" skeleton={<main class="scanv casev list"><div class="run-w" role="status"><span class="spin" />Opening the exam</div></main>}>{(d) => <Show when={d()?.id} keyed><Play first={d()} /></Show>}</Load></Show>
}
