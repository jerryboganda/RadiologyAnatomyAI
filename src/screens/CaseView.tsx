import { A, useParams, useSearchParams } from '@solidjs/router'
import { Check, ChevronLeft, CircleDashed, ExternalLink, Eye, Info, Layers2, MessageCircle, RotateCcw, Search, X } from 'lucide-solid'
import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { api, useQuery } from '../lib/api'
import { cases, type Choice, type Mark, type Room, setShownCase } from '../lib/cases'
import { db } from '../lib/db'
import { askTutor, setContext, setTitle } from '../lib/ui'
import { visited } from '../lib/view'
import { Cites, Stamp } from '../ui/checked'
import { attempt, Btn, Empty, Glide, IconBtn, Load } from '../ui/kit'
import { ProGate } from '../ui/pro'
import { type Lit, Reader } from '../ui/reader'
import { ReportLink } from '../ui/report'

const SURE = [{ value: '1', label: 'A guess' }, { value: '2', label: 'Fairly sure' }, { value: '3', label: 'Certain' }]
/** What the last look came to, in words. */
function said(r: Room): string {
  const m = r.marks.at(-1), some = !!r.think?.finds.length
  if (r.stage === 'look') return !m ? '' : m.mm ? `Close, but about ${m.mm} mm away. One more try.` : 'Not there. Look through the whole study, then try once more.'
  if (r.found) return m?.none ? 'Right, there is nothing abnormal to find.' : 'That is it.'
  return !some ? 'There is nothing abnormal to mark here.' : !m ? 'The abnormality is outlined on the picture.' : m.none ? 'There is something to find. It is outlined on the picture now.' : 'Not there. The picture now shows you where it was.'
}
function Reasons(p: { c: Choice }) { return <><p class="small muted">{p.c.why}</p><Show when={p.c.for?.length || p.c.against?.length}><ul class="case-y small"><For each={p.c.for}>{(t) => <li><Check />{t}</li>}</For><For each={p.c.against}>{(t) => <li class="no"><X />{t}</li>}</For></ul></Show></> }
const Choices = (p: { l: Choice[]; mine?: number | null; also?: number[] }) => <ul class="case-o"><For each={p.l}>{(o, i) => <li classList={{ ok: o.ok, bad: !o.ok && p.mine === i() }}><b class="row">{o.ok ? <Check /> : p.mine === i() ? <X /> : null}{o.t}</b><Reasons c={o} /><Show when={o.keep && !o.ok}><p class="small faint">{p.also?.includes(i()) ? 'You kept this in mind, and it belongs on the list.' : 'This one belongs on the list too.'}</p></Show></li>}</For></ul>

function Play(p: { first: Room; preview: boolean; again: () => void }) {
  const [r, setR] = createSignal(p.first), id = p.first.id, seal = createMemo(() => cases().find((c) => c.id === id)?.seal)
  const [st, set] = createStore({ mark: undefined as Mark | undefined, ready: false, busy: '', hint: '', wrote: false, text: '', signs: [] as number[], dx: -1, also: [] as number[], next: -1, sure: '' as '' | '1' | '2' | '3', err: {} as { dx?: string; next?: string }, lit: undefined as Lit | undefined })
  let panel!: HTMLElement
  setTitle(p.first.title); createEffect(() => setContext({ kind: 'case', title: p.first.title, ref: id, detail: r().stage })); if (!p.preview) visited({ ref: id, title: p.first.title, kind: 'Case', href: `/cases/${id}` })
  createEffect(() => setShownCase(r().stage === 'done' ? r() : undefined)); onCleanup(() => setShownCase(undefined))
  const show = (x: Omit<Lit, 'k'>) => set('lit', (l) => ({ k: (l?.k ?? 0) + 1, find: undefined, label: undefined, ...x })), first = () => { if (r().think?.finds.length) show({ find: 0 }) }
  if (p.first.stage !== 'look') first()
  const step = async (what: string, f: () => Promise<Room>) => {
    if (st.busy) return; set({ busy: what, hint: '' }); const was = r().stage
    await attempt(async () => { const x = await f(); batch(() => { setR(x); set('mark', undefined); if (was !== x.stage) { if (was === 'look') first(); panel.scrollTo(0, 0) } }) }); set('busy', '')
  }
  const check = () => { if (!st.mark) { set('hint', 'Tap the picture to place a mark first.'); return } void step('mark', () => api.cases.look(r(), { mark: st.mark! })) }
  const flip = (k: 'signs' | 'also', i: number) => set(k, (l) => (l.includes(i) ? l.filter((x) => x !== i) : [...l, i]))
  const commit = () => {
    const err = { dx: st.dx < 0 ? 'Pick the diagnosis you would defend.' : undefined, next: r().think!.next.length && st.next < 0 ? 'Pick what you would do next.' : undefined }; set('err', err); if (err.dx || err.next) { queueMicrotask(() => panel.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' })); return }
    void step('decide', () => api.cases.decide(r(), { signs: [...st.signs], dx: st.dx, also: st.also.filter((i) => i !== st.dx), next: st.next < 0 ? null : st.next, text: st.text.trim(), sure: st.sure ? +st.sure : null }))
  }
  const next = () => { const l = cases(), i = l.findIndex((c) => c.id === id); return l[(i + 1) % l.length] }, at = () => ({ look: 0, think: 1, done: 2 })[r().stage]
  const tone = () => (r().found ? 'good' : 'warn'), films = createMemo(() => r().studies.flatMap((s) => (s.media?.source ? [{ t: s.title, ...s.media.source }] : [])))
  return <main class="scanv casev list">
    <header class="scanv-h"><A href={p.preview ? `/author/cases/${id}` : '/cases'} class="icon-btn" aria-label={p.preview ? 'Back to the draft' : 'All cases'}><ChevronLeft /></A><h1 class="grow trunc">{p.first.title}</h1><Show when={p.preview}><span class="tag warn">Preview, nothing is saved</span></Show><ol class="case-n" aria-label="Progress"><For each={['Find it', 'Decide', 'Answer']}>{(t, i) => <li aria-current={at() === i() ? 'step' : undefined} classList={{ on: at() >= i() }}>{t}</li>}</For></ol></header>
    <Reader room={r()} mark={st.mark} lit={st.lit} onReady={(ok) => set('ready', ok)} onMark={(m) => { if (r().stage === 'look' && !st.busy) set({ mark: m, hint: '' }) }} />
    <aside class="scanv-l case-p" ref={panel} aria-label="Case">
      <Show when={r().stage === 'look'}><div class="case-b"><p class="lead">{r().history}</p><div class="note"><Search /><span>{r().ask}</span></div><Show when={st.hint || said(r())}>{(t) => <p class="small case-say" role="status">{t()}</p>}</Show>
        <div class="row wrap"><Btn kind="primary" disabled={!st.ready} busy={st.busy === 'mark'} onClick={check}>Check my mark</Btn><Btn disabled={!st.ready} busy={st.busy === 'none'} onClick={() => void step('none', () => api.cases.look(r(), { none: true }))}>I see nothing abnormal</Btn><Show when={r().tries > 0}><Btn kind="plain" busy={st.busy === 'show'} onClick={() => void step('show', () => api.cases.look(r(), { show: true }))}><Eye />Show me</Btn></Show></div>
        <Show when={!p.preview && !r().counts}><p class="note"><CircleDashed /><span>Nobody has checked this case yet, so it does not count towards your results.</span></p></Show><Show when={!p.preview && db.cases[id]}>{(x) => <p class="small faint">Your last score here was {x().score}%.</p>}</Show></div></Show>
      <Show when={r().stage === 'think' && r().think}>{(t) => <Show when={!t().write || st.wrote} fallback={<div class="case-b"><p class={`note ${tone()}`} role="status">{r().found ? <Check /> : <Info />}<span>{said(r())}</span></p>
          <div class="field"><label for="case-w">Describe what you see, as you would in a report</label><textarea id="case-w" class="input" rows={7} maxLength={4000} value={st.text} onInput={(e) => set('text', e.currentTarget.value)} placeholder="Where it is, how large, its edges and density, and what is normal" /><span class="hint">Your words are compared with the key points of the answer. You can leave this empty.</span></div>
          <Btn kind="primary" onClick={() => { set('wrote', true); panel.scrollTo(0, 0) }}>{st.text.trim() ? 'Next' : 'Go on without writing'}</Btn></div>}>
        <div class="case-b"><Show when={!t().write}><p class={`note ${tone()}`} role="status">{r().found ? <Check /> : <Info />}<span>{said(r())}</span></p></Show>
          <Show when={t().signs.length}><fieldset class="case-f"><legend>What do you see? Tick all that apply.</legend><For each={t().signs}>{(s, i) => <label class="check"><input type="checkbox" checked={st.signs.includes(i())} onChange={() => flip('signs', i())} /><span>{s}</span></label>}</For></fieldset></Show>
          <fieldset class="case-f" aria-describedby={st.err.dx ? 'case-e' : undefined}><legend>Most likely diagnosis</legend><For each={t().dx}>{(o, i) => <label class="check"><input type="radio" name="dx" checked={st.dx === i()} onChange={() => { set('dx', i()); set('err', 'dx', undefined) }} /><span>{o}</span></label>}</For><Show when={st.err.dx}><p class="err" id="case-e" role="alert"><Info />{st.err.dx}</p></Show></fieldset>
          <Show when={t().next.length}><Show when={st.dx >= 0}><fieldset class="case-f"><legend>What else would you keep in mind? Leave empty if nothing.</legend><For each={t().dx}>{(o, i) => <Show when={i() !== st.dx}><label class="check"><input type="checkbox" checked={st.also.includes(i())} onChange={() => flip('also', i())} /><span>{o}</span></label></Show>}</For></fieldset></Show>
            <fieldset class="case-f" aria-describedby={st.err.next ? 'case-e2' : undefined}><legend>Best next step</legend><For each={t().next}>{(o, i) => <label class="check"><input type="radio" name="next" checked={st.next === i()} onChange={() => { set('next', i()); set('err', 'next', undefined) }} /><span>{o}</span></label>}</For><Show when={st.err.next}><p class="err" id="case-e2" role="alert"><Info />{st.err.next}</p></Show></fieldset></Show>
          <div class="col gap2"><span class="small muted">How sure are you?</span><Glide soft block label="How sure are you?" value={st.sure} onChange={(v) => set('sure', v as '1')} items={SURE} /></div>
          <Btn kind="primary" busy={st.busy === 'decide'} onClick={commit}>Commit to it</Btn></div></Show>}</Show>
      <Show when={r().stage === 'done' && r().done}>{(d) => { const sc = d().score, mine = d().answer, off = d().signs.filter((s, i) => s.ok !== mine.signs.includes(i)); return <div class="case-b"><div class="case-sc"><b class="num">{sc.total}%</b><dl class="dl small"><For each={([['Finding it', sc.look], ['Signs', sc.signs], ['Diagnosis', sc.dx], ['Next step', sc.next]] as const).filter((x) => x[1][1] > 0)}>{([t, [a, of]]) => <><dt>{t}</dt><dd class="num">{a} of {of}</dd></>}</For></dl></div>
        <Show when={!p.preview && !r().counts}><p class="note"><CircleDashed /><span>Nobody has checked this case yet, so this result is not kept.</span></p></Show>
        <Show when={d().normal}><p class="note good"><Check /><span>This examination is normal.</span></p></Show>
        <Show when={mine.sure === 3 && !d().dx[mine.dx ?? -1]?.ok}><p class="small muted">You were certain here. Cases like this one are worth a second look.</p></Show>
        <Choices l={d().dx} mine={mine.dx} also={mine.also} />
        <Show when={d().reveal.length || off.length}><section class="col"><h2>{r().studies.some((s) => s.media) ? 'On the picture' : 'On the scan'}</h2><ul class="col"><For each={d().reveal}>{(x) => <li><Show when={x.label || typeof x.find === 'number'} fallback={<p class="lrow">{x.t}</p>}><button type="button" class="lrow" aria-current={x.label ? st.lit?.label === x.label : st.lit?.find === x.find} onClick={() => show(x.label ? { label: x.label } : { find: x.find! })}><Eye /><span class="grow">{x.t}</span></button></Show></li>}</For></ul>
          <Show when={off.length}><p class="small muted">Signs you missed or added: {off.map((s) => `${s.t.toLowerCase()} (${s.ok ? 'present' : 'not present'})`).join('; ')}.</p></Show></section></Show>
        <Show when={d().describe}><section class="col gap3"><h2>In a report</h2><p>{d().describe}</p><Show when={mine.text}><div class="case-m small"><b>You wrote</b><p>{mine.text}</p></div></Show><Show when={d().words.length}><ul class="case-y small"><For each={d().words}>{(w) => <li class={w.hit ? '' : 'no'}>{w.hit ? <Check /> : <X />}{w.t}<span class="vh">{w.hit ? ', in your text' : ', not in your text'}</span></li>}</For></ul></Show></section></Show>
        <Show when={d().next.length}><section class="col gap3"><h2>What to do next</h2><Choices l={d().next} mine={mine.next} /></section></Show>
        <Show when={d().teach.length}><section class="col"><h2>Take away</h2><ul class="case-t"><For each={d().teach}>{(t) => <li>{t}</li>}</For></ul></section></Show>
        <Show when={d().cards.length}><p class="note"><Layers2 /><span>{d().cards.length === 1 ? 'What you missed is a card now.' : `What you missed is on ${d().cards.length} cards now.`} <A class="link" href="/practice/cards">Review them</A></span></p></Show>
        <Show when={d().links.length}><div class="chips" style={{ 'margin-top': 0 }}><For each={d().links}>{(l) => <A class="chip" href={l.href}>{l.t}</A>}</For></div></Show>
        <div class="row wrap"><Show when={!p.preview && next()} fallback={<Btn kind="primary" href={p.preview ? `/author/cases/${id}` : '/cases'}>{p.preview ? 'Back to the draft' : 'All cases'}</Btn>}>{(n) => <Btn kind="primary" href={`/cases/${n().id}`}>Next case</Btn>}</Show><Btn onClick={p.again}><RotateCcw />Try again</Btn><IconBtn label="Ask about this case" onClick={() => askTutor(`Why is this ${d().dx.find((o) => o.ok)!.t.toLowerCase()}?`)}><MessageCircle /></IconBtn></div>
        <Cites list={d().sources} /><Show when={films().length}><section class="col gap1 src"><h4>Pictures</h4><ul class="col gap1 small"><For each={films()}>{(f) => <li>{f.t}: {f.author}, <Show when={f.url} fallback={f.licence}><a class="link" href={f.url} target="_blank" rel="noreferrer">{f.licence}<ExternalLink /></a></Show><Show when={f.note}>. {f.note}</Show></li>}</For></ul></section></Show>
        <Stamp seal={seal()} /><Show when={!p.preview}><ReportLink id={`case-${id}`} /></Show><p class="tiny faint">For learning only. The story is fiction and the {r().studies.some((s) => s.media) ? 'pictures belong' : 'scan belongs'} to someone else.</p></div> }}</Show>
    </aside>
  </main>
}
function Open(p: { id: string; preview: boolean }) {
  const [again, setAgain] = createSignal(0), q = useQuery(() => api.cases.start(p.id, { preview: p.preview || undefined, again: again() > 0 || undefined }), again)
  const [room, setRoom] = createSignal<Room>(); createEffect(on(q.data, (d) => d && setRoom(d)))
  return <Show when={(q.error() as { code?: string } | undefined)?.code !== 'invalid'} fallback={<main class="page"><div class="wrap narrow"><Empty icon={() => <Search />} title="No case at this address" body={q.error()!.message.replace('There is no case at this address. ', '')}><Btn href="/cases">All cases</Btn></Empty></div></main>}>
    <Load page q={q} what="The case" skeleton={<main class="scanv casev list"><div class="run-w" role="status"><span class="spin" />Opening the case</div></main>}>{() => <Show when={room()} keyed>{(r) => <Play first={r} preview={p.preview} again={() => setAgain((n) => n + 1)} />}</Show>}</Load></Show>
}
export default function CaseView() {
  const p = useParams<{ id: string }>(), [qs] = useSearchParams<{ preview?: string }>(), row = createMemo(() => cases().find((x) => x.id === p.id))
  return <ProGate need={row()?.pro} title={row()?.title ?? 'Case'} other={{ label: 'Free cases', href: '/cases' }}><Show when={p.id} keyed>{(id) => <Open id={id} preview={!!qs.preview} />}</Show></ProGate>
}
