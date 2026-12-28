import { MessageSquareText, Volume2, VolumeX, X } from 'lucide-solid'
import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { newId, write } from '../lib/db'
import { run, Spring } from '../lib/motion'
import { isReduced, onTheme, setSettings, settings, tokenCss } from '../lib/settings'
import { context, go, setTutorOpen, setVoiceOpen, tutorOpen } from '../lib/ui'
import { IconBtn } from '../ui/kit'
import { type Chip, greet } from './brain'
import { converse, env, undoStudy } from './talk'

type Mode = 'ready' | 'hearing' | 'thinking' | 'speaking'
/**
 * Voice mode. The microphone is simulated: pick a phrase or type one and it plays as if you had said it.
 * Answers use a voice that already lives on the device. Browser speech recognition is avoided because it sends audio away.
 */
export default function Voice() {
  const [mode, setMode] = createSignal<Mode>('ready'), [heard, setHeard] = createSignal(''), [said, setSaid] = createSignal(''), [at, setAt] = createSignal(0), [chips, setChips] = createSignal<Chip[]>(greet(context(), env())), [typed, setTyped] = createSignal(''), [bad, setBad] = createSignal(false), [voice, setVoice] = createSignal<SpeechSynthesisVoice>()
  let cv!: HTMLCanvasElement, card!: HTMLElement, n = 0, timer = 0
  const from = document.activeElement as HTMLElement | null, hush = () => { clearInterval(timer); if ('speechSynthesis' in window) speechSynthesis.cancel() }
  setTutorOpen(false)
  const pickVoice = () => { const l = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith('en')); setVoice(l.find((v) => v.lang === 'en-GB') ?? l[0]) }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener('voiceschanged', pickVoice); onCleanup(() => speechSynthesis.removeEventListener('voiceschanged', pickVoice)) }
  const speak = (text: string, k: number) => {
    setSaid(text); setAt(0); setMode('speaking'); const end = () => { if (k === n) { setMode('ready'); setAt(text.length) } }
    if (settings.voice && voice()) { const u = new SpeechSynthesisUtterance(text.replace(/\n+/g, ' ')); u.voice = voice()!; u.rate = 1.04; u.onboundary = (e) => k === n && setAt(e.charIndex); u.onend = end; u.onerror = end; speechSynthesis.speak(u) }
    else if (isReduced()) end(); else { let c = 0; timer = window.setInterval(() => { c += 5; if (k !== n) return clearInterval(timer); setAt(c); if (c >= text.length) { clearInterval(timer); end() } }, 60) }
  }
  const hear = async (text: string, show = text) => {
    const k = ++n, s = text.trim(); if (!s) return
    hush(); setBad(false); setTyped(''); setSaid(''); setHeard(''); setMode('hearing')
    if (s === '/undo-plan') { undoStudy(); speak('Your plan is back the way it was.', k); setChips(greet(context(), env())); return }
    const w = show.split(' '); if (!isReduced()) for (let i = 1; i <= w.length; i++) { await new Promise((r) => setTimeout(r, 70)); if (k !== n) return; setHeard(w.slice(0, i).join(' ')) }
    setHeard(show); setMode('thinking')
    try {
      const r = await converse(s); if (k !== n) return
      write((d) => { d.chat.push({ id: newId('m'), who: 'me', at: Date.now(), text: show }, { id: newId('m'), who: 'tutor', at: Date.now(), text: r.text, did: r.did, chips: r.chips }) }); setChips(r.chips?.length ? r.chips : greet(context(), env())); speak(r.text, k)
    } catch (e) { if (k !== n) return; setBad(true); setMode('ready'); setSaid((e as Error).message); setChips([{ label: 'Say it again', say: s }]) }
  }
  const quit = () => { n++; hush(); setVoiceOpen(false) }
  onMount(() => {
    const c = cv.getContext('2d')!, amp = new Spring(0.08, 0.08, 120, 16); let w = 0, h = 0, t = 0, col = ['', '', '']
    const paint = () => { col = [tokenCss('--accent-line'), tokenCss('--c3'), tokenCss('--c1')] }, size = () => { const r = devicePixelRatio || 1; w = cv.clientWidth; h = cv.clientHeight; cv.width = w * r; cv.height = h * r; c.setTransform(r, 0, 0, r, 0, 0) }
    paint(); size(); const offTheme = onTheme(paint)
    const draw = (dt: number) => {
      const m = mode(); t += dt * (m === 'thinking' ? 1.4 : 1); amp.to = m === 'hearing' ? 0.5 + 0.42 * Math.abs(Math.sin(t * 7.3) * Math.sin(t * 3.1)) : m === 'speaking' ? 0.42 + 0.34 * Math.abs(Math.sin(t * 5.2) * Math.cos(t * 2.3)) : m === 'thinking' ? 0.16 : 0.07; amp.step(dt)
      c.clearRect(0, 0, w, h); c.lineCap = 'round'
      for (let k = 2; k >= 0; k--) { c.beginPath(); c.strokeStyle = col[k]!; c.lineWidth = k ? 1.5 : 2.5; c.globalAlpha = k ? 0.55 : 1; for (let x = 0; x <= w; x += 3) { const u = x / w, env1 = Math.sin(Math.PI * u) ** 2, y = h / 2 + env1 * h * 0.44 * amp.x * Math.sin(u * (9 + k * 4) + t * (4.4 - k * 1.3) + k * 1.9); if (x) c.lineTo(x, y); else c.moveTo(x, y) } c.stroke() }
      c.globalAlpha = 1; return !isReduced()
    }
    const off = run(draw); createEffect(on(mode, () => { if (isReduced()) draw(0) })); addEventListener('resize', size)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); quit() } }
    addEventListener('keydown', key, true); card.focus({ preventScroll: true })
    onCleanup(() => { off(); offTheme(); removeEventListener('resize', size); removeEventListener('keydown', key, true); n++; hush(); if (from?.isConnected) from.focus({ preventScroll: true }) })
  })
  createEffect(on(tutorOpen, (o) => o && quit(), { defer: true }))
  const label = () => ({ ready: heard() ? 'Go on, or pick a phrase' : 'Pick a phrase to say', hearing: 'Listening', thinking: 'Thinking', speaking: 'Speaking, tap the wave to stop' })[mode()]
  return <div class="voice"><section ref={card} tabIndex={-1} class="glass voice-card" role="dialog" aria-label="Voice mode">
    <header class="row voice-h"><span class="small muted grow" role="status">{label()}</span><IconBtn sm label={settings.voice ? 'Turn spoken answers off' : 'Turn spoken answers on'} aria-pressed={settings.voice} onClick={() => { if (settings.voice) hush(); setSettings('voice', !settings.voice); if (mode() === 'speaking') setMode('ready') }}>{settings.voice ? <Volume2 /> : <VolumeX />}</IconBtn><IconBtn sm label="Switch to the chat" keys="T" onClick={() => { quit(); setTutorOpen(true) }}><MessageSquareText /></IconBtn><IconBtn sm label="Close voice mode" keys="Esc" onClick={quit}><X /></IconBtn></header>
    <button type="button" class="voice-w" aria-label={mode() === 'speaking' ? 'Stop speaking' : 'Voice level'} onClick={() => { if (mode() === 'speaking') { n++; hush(); setMode('ready'); setAt(said().length) } }}><canvas ref={cv} /></button>
    <Show when={heard()}><p class="voice-q">{heard()}</p></Show>
    <Show when={said()}><p class="voice-a" classList={{ err: bad() }} role={bad() ? 'alert' : undefined}><span>{said().slice(0, mode() === 'speaking' ? at() : undefined)}</span><Show when={mode() === 'speaking'}><span class="faint">{said().slice(at())}</span></Show></p></Show>
    <div class="chips voice-s"><For each={chips().slice(0, 4)}>{(c) => <button type="button" class="chip" disabled={mode() === 'hearing' || mode() === 'thinking'} onClick={() => { if (c.href) { quit(); go(c.href) } else void hear(c.say ?? c.label, c.say?.startsWith('/') ? c.label : (c.say ?? c.label)) }}>{c.label}</button>}</For></div>
    <form class="voice-f" onSubmit={(e) => { e.preventDefault(); void hear(typed()) }}><input class="input" value={typed()} onInput={(e) => setTyped(e.currentTarget.value)} placeholder="Or type what you would say" aria-label="Type what you would say" /></form>
    <p class="tiny faint">Preview: the microphone is simulated, nothing is recorded.{settings.voice && !voice() ? ' This device has no offline voice, so answers are shown as text.' : ''}</p>
  </section></div>
}
