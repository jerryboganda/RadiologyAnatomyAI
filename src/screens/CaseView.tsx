import { A, useParams } from '@solidjs/router'
import { Check, ChevronLeft, Eye, Info, MessageCircle, RotateCcw, Search, X } from 'lucide-solid'
import { batch, createEffect, createMemo, For, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { type Case, CASES } from '../content/cases'
import type { Pane, ScanEngine } from '../engine/scan'
import { api } from '../lib/api'
import { db } from '../lib/db'
import { CASE_SCANS, PRESETS } from '../lib/scans'
import { caseScore, nearest } from '../lib/score'
import { askTutor, setContext, setTitle } from '../lib/ui'
import { visited } from '../lib/view'
import { attempt, Btn, Empty, Glide, IconBtn, Menu, Slider } from '../ui/kit'
import { Checked, Sources } from '../ui/checked'
import { ScanHost } from '../ui/scanhost'

type Stage = 'look' | 'think' | 'answer'
function Play(p: { c: Case }) {
  const c = p.c, blank = () => ({ stage: 'look' as Stage, plane: c.plane as Pane | 'quad', preset: c.preset, swipe: 1, mark: null as [number, number, number] | null, tries: 0, found: false, say: '', signs: [] as number[], pick: -1, err: '', busy: false, ready: false, two: false, score: { look: 0, signs: 0, think: 0, total: 0 }, lit: 0 })
  const [st, set] = createStore(blank())
  let e: ScanEngine | undefined, panel!: HTMLElement
  setTitle(c.title); createEffect(() => setContext({ kind: 'case', title: c.title, ref: c.id, detail: st.stage })); visited({ ref: c.id, title: c.title, kind: 'Case', href: `/cases/${c.id}` })
  const ready = (x: ScanEngine) => {
    e = x; const m = x.data!.meta, pr = PRESETS[m.mod].find((q) => q.label === c.preset) ?? PRESETS[m.mod][0]!
    x.win = { c: pr.c, w: pr.w }; x.layout = st.plane; x.names = 'off'; x.hidden = new Set(m.labels.map((l) => l.l)); x.palette(); x.setColours(0)
    x.onTap = (t) => { if (st.stage !== 'look') return; set({ mark: t.vox, say: '' }); x.spots = [{ vox: t.vox }]; x.touch() }
    set({ ready: true, two: !!x.data!.vol2, preset: pr.label }); x.touch()
  }
  createEffect(() => { const l = st.plane; if (e) { e.layout = l; e.touch() } }); createEffect(() => { const s = st.swipe; if (e) { e.swipe = s; e.touch() } })
  const preset = (label: string) => { const pr = PRESETS[e!.data!.meta.mod].find((q) => q.label === label)!; e!.win = { c: pr.c, w: pr.w }; set('preset', label); e!.touch() }
  const reveal = (label?: number) => { if (!e) return; const ls = label ? [label] : c.target.length ? c.target : c.around ? [c.around.label] : []; for (const l of ls) e.hidden.delete(l); e.setColours(1); if (ls[0]) { e.palette(); if (c.around) { e.sel = ls[0]; e.go(c.around.at) } else e.goLabel(ls[0]) } set('lit', ls[0] ?? 0); e.touch() }
  const toThink = () => { set('stage', 'think'); panel.scrollTo(0, 0); reveal() }
  const check = () => {
    if (!st.mark) { set('say', 'Tap the scan to place a mark first.'); return }
    const d = e!.data!, z = c.around, mm = nearest(d.lab, d.meta.dim, d.meta.zoom, st.mark, z ? [z.label] : c.target, 60, z?.z), ok = mm <= c.near, tries = st.tries + 1
    e!.spots = [{ vox: st.mark, ok }]; e!.touch(); set('tries', tries)
    if (ok) { batch(() => { set({ found: true, say: 'That is it.' }) }); toThink() } else if (tries >= 2) { set('say', 'Not there. The scan now shows you where it was.'); toThink() } else set('say', Number.isFinite(mm) ? `Close, but about ${Math.round(mm)} mm away. One more try.` : 'Not there. Scroll through the whole scan, then try once more.')
  }
  const commit = async () => {
    if (st.pick < 0) { set('err', 'Pick the diagnosis you would defend.'); return }
    if (st.busy) return
    set({ busy: true, err: '' }); const s = caseScore({ tries: st.tries, found: st.found, signs: c.signs.map((x) => x.ok), picked: [...st.signs], right: !!c.options[st.pick]!.ok })
    await attempt(async () => { await api.commit('case', (d) => { d.cases[c.id] = { at: Date.now(), score: s.total } }); set({ score: s, stage: 'answer' }); panel.scrollTo(0, 0) })
    set('busy', false)
  }
  const again = () => { set(blank()); if (e) { e.spots = []; e.sel = 0; e.hidden = new Set(e.data!.meta.labels.map((l) => l.l)); e.setColours(0); e.palette(); set({ ready: true, two: !!e.data!.vol2 }); e.touch() } panel.scrollTo(0, 0) }
  const next = () => CASES[(CASES.indexOf(c) + 1) % CASES.length]!, step = () => ({ look: 0, think: 1, answer: 2 })[st.stage]
  return <main class="scanv casev list">
    <header class="scanv-h"><A href="/cases" class="icon-btn" aria-label="All cases"><ChevronLeft /></A><h1 class="grow trunc">{c.title}</h1><ol class="case-n" aria-label="Progress"><For each={['Find it', 'Decide', 'Answer']}>{(t, i) => <li aria-current={step() === i() ? 'step' : undefined} classList={{ on: step() >= i() }}>{t}</li>}</For></ol></header>
    <section class="scanv-m"><div class="scanv-c" style={{ 'view-transition-name': 'hero' }}><ScanHost id={c.scan} onReady={ready} /></div>
      <footer class="scanv-f"><Glide soft label="Plane" value={st.plane} onChange={(v) => set('plane', v)} items={[{ value: 'axial', label: 'Axial' }, { value: 'coronal', label: 'Coronal' }, { value: 'sagittal', label: 'Sagittal' }, { value: 'quad', label: 'All' }]} />
        <Show when={st.ready}><Menu label="Window" trigger={(t) => <Btn sm {...(t as object)}>{st.preset}</Btn>} items={() => PRESETS[e!.data!.meta.mod].map((q) => ({ label: q.label, checked: st.preset === q.label, on: () => preset(q.label) }))} /></Show>
        <Show when={st.two}><div class="row swipe-r"><span class="tiny muted">{c.second}</span><Slider label={`Slide between T1 and ${c.second}`} min={0} max={1} value={st.swipe} onInput={(v) => set('swipe', v)} /><span class="tiny muted">T1</span></div></Show><span class="small faint end desk">{CASE_SCANS[c.scan]}</span></footer></section>
    <aside class="scanv-l case-p" ref={panel} aria-label="Case">
      <Show when={st.stage === 'look'}><div class="case-b"><p class="lead">{c.history}</p><div class="note"><Search /><span>{c.ask}</span></div><Show when={st.say}><p class="small case-say" role="status">{st.say}</p></Show>
        <div class="row wrap"><Btn kind="primary" disabled={!st.ready} onClick={check}>Check my mark</Btn><Show when={st.tries > 0}><Btn kind="plain" onClick={() => { set('say', ''); toThink() }}><Eye />Show me</Btn></Show></div><Show when={db.cases[c.id]}>{(r) => <p class="small faint">Your last score here was {r().score}%.</p>}</Show></div></Show>
      <Show when={st.stage === 'think'}><div class="case-b"><p class={`note ${st.found ? 'good' : 'warn'}`} role="status">{st.found ? <Check /> : <Info />}<span>{st.say || 'The abnormality is outlined on the scan.'}</span></p>
        <fieldset class="case-f"><legend>What do you see? Tick all that apply.</legend><For each={c.signs}>{(s, i) => <label class="check"><input type="checkbox" checked={st.signs.includes(i())} onChange={() => set('signs', (l) => (l.includes(i()) ? l.filter((x) => x !== i()) : [...l, i()]))} /><span>{s.t}</span></label>}</For></fieldset>
        <fieldset class="case-f" aria-describedby={st.err ? 'case-e' : undefined}><legend>Most likely diagnosis</legend><For each={c.options}>{(o, i) => <label class="check"><input type="radio" name="dx" checked={st.pick === i()} onChange={() => set({ pick: i(), err: '' })} /><span>{o.t}</span></label>}</For><Show when={st.err}><p class="err" id="case-e" role="alert"><Info />{st.err}</p></Show></fieldset>
        <Btn kind="primary" busy={st.busy} onClick={() => void commit()}>Commit to it</Btn></div></Show>
      <Show when={st.stage === 'answer'}><div class="case-b"><div class="case-sc"><b class="num">{st.score.total}%</b><dl class="dl small"><dt>Finding it</dt><dd class="num">{st.score.look} of 40</dd><dt>Signs</dt><dd class="num">{st.score.signs} of 20</dd><dt>Diagnosis</dt><dd class="num">{st.score.think} of 40</dd></dl></div>
        <ul class="case-o"><For each={c.options}>{(o, i) => <li classList={{ ok: o.ok, bad: !o.ok && st.pick === i() }}><b class="row">{o.ok ? <Check /> : st.pick === i() ? <X /> : null}{o.t}</b><p class="small muted">{o.why}</p></li>}</For></ul>
        <section class="col"><h2>On the scan</h2><ul class="col"><For each={c.reveal}>{(r) => <li><Show when={r.label} fallback={<p class="lrow">{r.t}</p>}><button type="button" class="lrow" aria-current={st.lit === r.label} onClick={() => reveal(r.label)}><Eye /><span class="grow">{r.t}</span></button></Show></li>}</For></ul>
          <Show when={c.signs.some((s, i) => s.ok !== st.signs.includes(i))}><p class="small muted">Signs you missed or added: {c.signs.filter((s, i) => s.ok !== st.signs.includes(i)).map((s) => `${s.t.toLowerCase()} (${s.ok ? 'present' : 'not present'})`).join('; ')}.</p></Show></section>
        <section class="col"><h2>Take away</h2><ul class="case-t"><For each={c.teach}>{(t) => <li>{t}</li>}</For></ul></section>
        <div class="chips" style={{ 'margin-top': 0 }}><For each={c.links}>{(l) => <A class="chip" href={l.href}>{l.t}</A>}</For></div>
        <div class="row wrap"><Btn kind="primary" href={`/cases/${next().id}`}>Next case</Btn><Btn onClick={again}><RotateCcw />Try again</Btn><IconBtn label="Ask about this case" onClick={() => askTutor(`Why is this ${c.options.find((o) => o.ok)!.t.toLowerCase()}?`)}><MessageCircle /></IconBtn></div>
        <Sources id={`case-${c.id}`} /><Checked id={`case-${c.id}`} />
        <p class="tiny faint">For learning only. The story is fiction and the scan belongs to someone else.</p></div></Show>
    </aside>
  </main>
}
export default function CaseView() {
  const p = useParams<{ id: string }>(), c = createMemo(() => CASES.find((x) => x.id === p.id))
  return <Show when={c()} keyed fallback={<main class="page"><div class="wrap narrow"><Empty icon={() => <Search />} title="No case at this address" body="It may have been withdrawn for correction."><Btn href="/cases">All cases</Btn></Empty></div></main>}>{(x) => <Play c={x} />}</Show>
}
