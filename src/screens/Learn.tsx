import { A } from '@solidjs/router'
import { Search } from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { LESSONS } from '../content/lessons'
import { said, titled } from '../content/words'
import { MODELS } from '../content/models'
import { loadPlates, type Plate, plateSrc } from '../content/plates'
import { ENTRIES } from '../content/structures'
import { api, useQuery } from '../lib/api'
import { REGIONS } from '../lib/body'
import { cases, caseThumb } from '../lib/cases'
import { db } from '../lib/db'
import { go, open, restoreScroll, setContext, setTitle } from '../lib/ui'
import { Load, Skel } from '../ui/kit'
import { ProTag } from '../ui/pro'
import { Spark } from '../ui/spark'

const GUIDE_KINDS = [['Search order', 'Look at every study in the same order'], ['Differential', 'What it can be, and what decides'], ['Normal values', 'Sizes, lines and angles'], ['Report template', 'Frames for a clear report'], ['Scoring system', 'BI-RADS, Fleischner and others in plain words'], ['Physics and safety', 'Windows, artefacts, dose and contrast']] as const
const All = (p: { href: string; n: string }) => <A class="link small" href={p.href}>{p.n}</A>
export default function Learn() {
  setTitle('Learn'); setContext({ kind: 'page', title: 'Learn' })
  const q = useQuery(async () => { const l = await loadPlates(); return api.read('learn', () => l, [] as Plate[]) }), [text, setText] = createSignal('')
  // lessons already begun come first, then the ones never opened
  const lessons = createMemo(() => { const k = (id: string) => { const d = db.physio[id]?.done.length ?? 0, n = MODELS[id]!.steps.length; return d && d < n ? 0 : d ? 2 : 1 }; return [...LESSONS].sort((a, b) => k(a.id) - k(b.id)).slice(0, 6) })
  // new cases first, in the order of the list
  const shelf = createMemo(() => [...cases()].sort((a, b) => +!!db.cases[a.id] - +!!db.cases[b.id]).slice(0, 4))
  onMount(() => requestAnimationFrame(restoreScroll))
  return <main class="page"><div class="wrap learn">
    <header class="head"><h1>Learn</h1></header>
    <section><div class="shelf-h"><h2>Look at the real thing</h2><All href="/plates" n="All plates" /></div>
      <Load q={q} what="The plates" skeleton={<div class="reel"><For each={[300, 210, 340, 260]}>{(w) => <Skel h={230} w={`${w}px`} r={18} />}</For></div>} empty={(l) => !l.length && <p class="muted">No plates published yet.</p>}>{(l) => <div class="reel" tabIndex={0} role="group" aria-label="Dissection plates"><For each={l().slice(0, 9)}>{(p) => <A href={`/plates/${p.id}`} class="reel-i" onClick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); void open(`/plates/${p.id}`, e.currentTarget.querySelector('img')) }}><img src={plateSrc(p.id, 't')} alt="" width={p.w} height={p.h} style={{ 'aspect-ratio': `${p.w} / ${p.h}` }} loading="lazy" /><span>{p.title}</span></A>}</For></div>}</Load></section>
    <section class="learn-2"><div><div class="shelf-h"><h2>Watch the body work</h2><All href="/physiology" n={`All ${LESSONS.length} lessons`} /></div>
      <ul class="phy-l">{<For each={lessons()}>{(l) => <li><A href={`/physiology/${l.id}`} class="phy-i"><Spark id={l.id} /><span class="grow col gap1"><b>{titled(l.id)}</b><span class="small muted trunc">{said(l.id, 'about', l.about)}</span></span><Show when={l.pro}><ProTag /></Show><Show when={db.physio[l.id]?.done.length}><span class="small faint num">{db.physio[l.id]!.done.length} of {MODELS[l.id]!.steps.length}</span></Show></A></li>}</For>}</ul></div>
      <div><div class="shelf-h"><h2>Read a scan like a doctor</h2><All href="/cases" n="All cases" /></div>
        <ul class="col gap3">{<For each={shelf()}>{(c) => <li><A href={`/cases/${c.id}`} class="shot case-s"><img src={caseThumb(c)} alt="" width="84" height="64" loading="lazy" /><span class="col gap1 grow"><b>{c.title}</b><span class="small muted">{c.level}, {c.minutes} minutes</span></span><Show when={db.cases[c.id]}>{(r) => <span class="small num faint">{r().score}%</span>}</Show></A></li>}</For>}</ul></div></section>
    <A href="/voxel" class="vox-band"><img src="/img/voxel.webp" alt="" loading="lazy" /><span class="col gap1"><h2>Dig through a real torso</h2><span class="muted">A CT scan turned into blocks. Remove skin, fat and muscle by hand and see what each one was hiding.</span></span></A>
    <Show when={!__PREVIEW__}><section><div class="shelf-h"><h2>Reading guides</h2><All href="/guides" n="All guides" /></div><div class="gd-k"><For each={GUIDE_KINDS}>{([k, t]) => <A class="way" href={`/guides?kind=${encodeURIComponent(k)}`}><span class="col" style={{ gap: 0 }}><b>{k}</b><span class="small muted">{t}</span></span></A>}</For></div></section></Show>
    <section class="learn-l"><div class="col gap1"><h2>Look something up</h2><p class="muted small">{ENTRIES.length} structures have a written entry. All of them have a place in the 3D body.</p></div><form class="col gap3" onSubmit={(e) => { e.preventDefault(); go(`/library${text().trim() ? `?q=${encodeURIComponent(text().trim())}` : ''}`) }}><label class="find"><Search /><input type="search" value={text()} onInput={(e) => setText(e.currentTarget.value)} placeholder="Brachial plexus, spleen, foramen ovale" aria-label="Search the library" /></label><div class="chips" style={{ 'margin-top': 0 }}><For each={REGIONS}>{(r) => <A class="chip" href={`/library?region=${r.id}`}>{r.label}</A>}</For></div></form></section>
  </div></main>
}
