import { A } from '@solidjs/router'
import { AudioLines, Eraser, Ellipsis, MousePointerClick, RotateCw, SendHorizontal, Square, X } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { entryFor } from '../content/structures'
import { topics } from '../lib/body'
import { db, newId, write } from '../lib/db'
import { run } from '../lib/motion'
import { isReduced } from '../lib/settings'
import { asked, context, go, setTutorOpen, setVoiceOpen, tutorOpen } from '../lib/ui'
import { Btn, IconBtn, Menu, toast } from '../ui/kit'
import { greet } from './brain'
import { converse, env, setQuiz, undoStudy } from './talk'

export const aboutName = () => { const c = context(); if (c.kind === 'plate' && c.detail) return c.detail; const n = c.ref ? (entryFor(c.ref)?.title ?? topics.get(c.ref)?.name) : ''; return n || c.title }
export default function Tutor() {
  const [out, setOut] = createSignal(false), [on1, setOn] = createSignal(false)
  createEffect(on(tutorOpen, (o) => { if (o) { setOut(false); setOn(true) } else if (untrack(on1)) { setOut(true); setTimeout(() => { if (!tutorOpen()) setOn(false) }, isReduced() ? 0 : 170) } }))
  return <Show when={on1()}><Panel out={out()} /></Show>
}

function Panel(p: { out: boolean }) {
  let log!: HTMLDivElement, box!: HTMLTextAreaElement, off: (() => void) | undefined
  const small = innerWidth < 900
  const [text, setText] = createSignal(''), [busy, setBusy] = createSignal(false), [live, setLive] = createSignal({ id: '', n: 0 }), [fail, setFail] = createSignal<{ text: string; why: string }>(), [peek, setPeek] = createSignal(false)
  const last = createMemo(() => db.chat.at(-1)), chips = createMemo(() => greet(context(), env()))
  const down = () => queueMicrotask(() => log?.scrollTo({ top: log.scrollHeight }))
  const stop = () => { off?.(); off = undefined; const l = live(); if (l.id) { setLive({ id: '', n: 0 }); write((d) => { const m = d.chat.find((x) => x.id === l.id); if (m && l.n < m.text.length) m.text = `${m.text.slice(0, l.n).trimEnd()}…` }) } }
  // words arrive quickly and can be stopped; nothing waits for them
  const type = (id: string, full: string) => { if (isReduced()) return; off?.(); let n = 0; setLive({ id, n: 0 }); off = run((dt) => { n += dt * 260; if (n >= full.length) { setLive({ id: '', n: 0 }); off = undefined; down(); return false } setLive({ id, n: Math.floor(n) }); down(); return true }) }
  const send = async (raw = text()) => {
    const s = raw.trim(); if (!s || busy()) return
    off?.(); setLive({ id: '', n: 0 }); setFail(undefined)
    if (s === '/undo-plan') { const ok = undoStudy(); write((d) => { d.chat.push({ id: newId('m'), who: 'tutor', at: Date.now(), text: ok ? 'Your plan is back the way it was.' : 'There is nothing left to undo.' }) }); down(); return }
    if (raw === text()) setText('')
    write((d) => { d.chat.push({ id: newId('m'), who: 'me', at: Date.now(), text: s }); if (d.chat.length > 80) d.chat.splice(0, d.chat.length - 80) }); down(); await answer(s)
  }
  const answer = async (s: string) => {
    setBusy(true); setFail(undefined)
    try { const r = await converse(s), id = newId('m'); write((d) => { d.chat.push({ id, who: 'tutor', at: Date.now(), text: r.text, did: r.did, chips: r.chips }) }); if (small && r.act?.length) setPeek(true); type(id, r.text) }
    catch (e) { setFail({ text: s, why: (e as Error).message }) } finally { setBusy(false); down() }
  }
  createEffect(on(asked, (a) => { if (a) void send(a.text) }))
  onMount(() => { down(); if (!small) box.focus({ preventScroll: true }) }); onCleanup(() => off?.())
  const press = (c: { label: string; say?: string; href?: string }) => { if (c.href) { go(c.href); if (small) setTutorOpen(false) } else void send(c.say ?? c.label) }
  const wipe = () => { const old = JSON.stringify(db.chat); setQuiz(undefined); write((d) => { d.chat = [] }); toast('Conversation cleared', { act: 'Undo', on: () => write((d) => { d.chat = JSON.parse(old) as typeof d.chat }) }) }
  return <aside class="tutor" classList={{ out: p.out, peek: peek() }} aria-label="Tutor">
    <Show when={small}><button type="button" class="tutor-grab" aria-label={peek() ? 'Show the whole conversation' : 'Make the tutor smaller'} onClick={() => { setPeek(!peek()); down() }}><i /></button></Show>
    <header class="tutor-h"><span class="orb" classList={{ think: busy() }} /><div class="grow col" style={{ gap: 0 }}><b>Tutor</b><span class="tiny faint">{__PREVIEW__ ? 'Preview: scripted' : 'Scripted'} from the Strata library, no live AI{__PREVIEW__ ? '' : ' yet'}</span></div>
      <Show when={__PREVIEW__}><IconBtn label="Talk instead" keys="V" onClick={() => { setTutorOpen(false); setVoiceOpen(true) }}><AudioLines /></IconBtn></Show><Menu label="Tutor options" trigger={(a) => <IconBtn {...a} label="Tutor options"><Ellipsis /></IconBtn>} items={() => [{ label: 'Clear the conversation', icon: () => <Eraser />, disabled: !db.chat.length, on: wipe }]} /><IconBtn label="Close the tutor" keys="Esc" onClick={() => setTutorOpen(false)}><X /></IconBtn></header>
    <div class="tutor-log" ref={log} role="log" aria-live="polite" aria-relevant="additions">
      <Show when={!db.chat.length}><div class="tutor-0"><h2>What are you working on?</h2><p class="muted small">I can move the body, open scans at the right slice, explain, quiz you, and change your plan.</p><div class="chips"><For each={chips()}>{(c) => <button type="button" class="chip" onClick={() => press(c)}>{c.label}</button>}</For></div></div></Show>
      <For each={db.chat}>{(m) => <div class={`msg ${m.who === 'me' ? 'me' : 'bot'}`}><Show when={m.did}><span class="did"><MousePointerClick />{m.did}</span></Show><span>{live().id === m.id ? <>{m.text.slice(0, live().n)}<i class="caret" /></> : m.text}</span>
        <Show when={m.chips?.length && last()?.id === m.id && live().id !== m.id && !busy()}><div class="chips"><For each={m.chips}>{(c) => <Show when={c.href} fallback={<button type="button" class="chip" onClick={() => press(c)}>{c.label}</button>}>{(h) => <A class="chip" href={h()} onClick={() => small && setTutorOpen(false)}>{c.label}</A>}</Show>}</For></div></Show></div>}</For>
      <Show when={busy()}><div class="msg bot"><span class="dots" role="status" aria-label="Thinking"><i /><i /><i /></span></div></Show>
      <Show when={fail()}>{(f) => <div class="msg bot" role="alert"><span>{f().why}</span><div class="chips"><button type="button" class="chip" onClick={() => void answer(f().text)}><RotateCw />Ask again</button></div></div>}</Show>
    </div>
    <form class="ask" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <textarea ref={box} rows="1" value={text()} aria-label="Ask the tutor" placeholder={context().kind === 'page' || (context().kind === 'atlas' && !context().ref) ? 'Ask about any structure' : `Ask about ${aboutName().toLowerCase()}`.slice(0, 44)} onInput={(e) => { setText(e.currentTarget.value); e.currentTarget.style.height = 'auto'; e.currentTarget.style.height = `${e.currentTarget.scrollHeight + 2}px` }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send() } }} />
      <Show when={live().id} fallback={<Btn kind="primary" type="submit" class="ask-b" disabled={!text().trim() || busy()} aria-label="Send"><SendHorizontal /></Btn>}><Btn type="button" class="ask-b" aria-label="Stop" onClick={stop}><Square /></Btn></Show>
    </form>
  </aside>
}
