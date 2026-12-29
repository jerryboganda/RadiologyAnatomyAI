import { Activity, BookOpen, Box, FileImage, Layers, ScanLine, Search, Settings2, Stethoscope } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, type JSX, on, onMount, Show } from 'solid-js'
import { LESSONS } from '../content/lessons'
import { loadPlates, plates } from '../content/plates'
import { bodyReady, loadBody, normal, regionLabel, score, searchTopics, SYS_LABEL, SYSTEMS } from '../lib/body'
import { cases } from '../lib/cases'
import { db } from '../lib/db'
import { pathOf } from '../lib/level'
import { SCANS } from '../lib/scans'
import { isDark, setSettings } from '../lib/settings'
import { askTutor, go, setPalette, setTutorOpen, setVoiceOpen } from '../lib/ui'

type Hit = { key: string; title: string; sub: string; icon: () => JSX.Element; run: () => void; tag?: string }
const PAGES: [string, string, string][] = [['Study plan', '/plan', 'schedule exam calendar'], ['Flashcards', '/practice/cards', 'review cards due'], ['Build a quiz', '/practice/build', 'test practice'], ['Mistakes to revisit', '/practice/mistakes', 'wrong errors'], ...(__PREVIEW__ ? [] : [['Practice exams', '/practice/exams', 'test rapid reporting frcr viva oral spotting single best answer'] as [string, string, string], ['Study record', '/practice/record', 'export list cases read cpd cme log'] as [string, string, string], ['Reading guides', '/guides', 'search order differential normal values report template score physics safety'] as [string, string, string]]), ['Voxel lab', '/voxel', 'dig cut blocks minecraft'], ['Dissection plates', '/plates', 'bassett cadaver stereo'], ['Structure library', '/library', 'a to z list'], ['Physiology lessons', '/physiology', 'simulation'], ['Cases', '/cases', 'pathology'], ['Settings', '/account/settings', 'theme motion glass dark light'], ['Plan and billing', '/account/plan', 'subscription upgrade'], ['Sources and licences', '/credits', 'credits data']]
export default function Palette() {
  let d!: HTMLDialogElement, list!: HTMLDivElement
  const [q, setQ] = createSignal(''), [at, setAt] = createSignal(0), [guides, setGuides] = createSignal<(q: string) => { id: string; title: string; kind: string }[]>(() => [])
  onMount(() => { d.showModal(); void loadBody().catch(() => {}); void loadPlates().catch(() => {}); if (!__PREVIEW__) void import('../content/guides').then((m) => setGuides(() => m.findGuides)).catch(() => {}) })
  const close = () => { d.close(); setPalette(false) }
  const to = (h: string) => () => { close(); go(h) }
  const groups = createMemo<{ name: string; hits: Hit[] }[]>(() => {
    const s = q().trim(), n = normal(s)
    if (!s) return [
      { name: 'Recent', hits: db.recent.slice(0, 5).map((r) => ({ key: r.href, title: r.title, sub: r.kind, icon: () => <BookOpen />, run: to(r.href) })) },
      { name: 'Do', hits: [__PREVIEW__ ? { key: 'voice', title: 'Talk to the tutor', sub: 'Voice mode', icon: () => <Activity />, run: () => { close(); setVoiceOpen(true) } } : { key: 'tutor', title: 'Ask the tutor', sub: 'Tutor', icon: () => <Activity />, run: () => { close(); setTutorOpen(true) } }, { key: 'theme', title: isDark() ? 'Switch to light look' : 'Switch to dark look', sub: 'Settings', icon: () => <Settings2 />, run: () => setSettings('theme', isDark() ? 'light' : 'dark') }] },
    ]
    const pick = <T,>(l: T[], text: (t: T) => string, k: number) => l.map((t) => [score(normal(text(t)), n), t] as const).filter((x) => x[0] < 20).sort((a, b) => a[0] - b[0]).slice(0, k).map((x) => x[1])
    const learnt = new Set(db.cards.map((c) => c.ref))
    const reads = pathOf(db.me.stage) !== 'student', found = (k: number) => pick(cases(), (x) => (reads ? `${x.title}|${x.history} ${x.modality} ${x.specialty}` : `${x.title}|${x.region}`), k).map((x) => ({ key: `k-${x.id}`, title: x.title, sub: reads ? `Case, ${x.specialty.toLowerCase()}, ${x.modality}` : 'Case', icon: () => <Stethoscope />, run: to(`/cases/${x.id}`) }))
    return [
      ...(reads ? [{ name: 'Cases', hits: found(6) }] : []),
      { name: 'Structures', hits: bodyReady() ? searchTopics(s, 7, (t) => learnt.has(t.slug)).map((t) => ({ key: `s-${t.slug}`, title: t.name, sub: `${SYS_LABEL[t.sys]}, ${regionLabel(t.reg).toLowerCase()}`, icon: () => <span class="swatch" style={{ '--sw': `var(${SYSTEMS.find((y) => y.sys.includes(t.sys))?.token ?? '--ink-3'})` }} />, run: to(`/atlas?s=${t.slug}`), tag: '3D' })) : [] },
      { name: 'Guides', hits: guides()(s).slice(0, reads ? 5 : 3).map((x) => ({ key: `g-${x.id}`, title: x.title, sub: x.kind, icon: () => <BookOpen />, run: to(`/guides/${x.id}`) })) },
      { name: 'Scans', hits: pick(SCANS.filter((x) => db.role !== 'learner' || !db.hidden.includes(x.id)), (x) => `${x.title}|${x.region} ${x.mod}`, 3).map((x) => ({ key: `c-${x.id}`, title: x.title, sub: `${x.count} labelled structures`, icon: () => <ScanLine />, run: to(`/scans/${x.id}`) })) },
      { name: 'Learn', hits: [
        ...pick(plates(), (x) => `${x.title}|${x.pins.map((p) => p.n).join(' ')}`, 3).map((x) => ({ key: `p-${x.id}`, title: x.title, sub: 'Dissection plate', icon: () => <FileImage />, run: to(`/plates/${x.id}`) })),
        ...pick(LESSONS, (x) => `${x.title}|${x.about}`, 3).map((x) => ({ key: `l-${x.id}`, title: x.title, sub: 'Physiology lesson', icon: () => <Activity />, run: to(`/physiology/${x.id}`) })),
        ...(reads ? [] : found(2)),
      ] },
      { name: 'Pages', hits: pick(PAGES, (x) => `${x[0]}|${x[2]}`, 4).map((x) => ({ key: x[1], title: x[0], sub: 'Page', icon: () => (x[1] === '/voxel' ? <Box /> : <Layers />), run: to(x[1]) })) },
      { name: 'Ask', hits: [{ key: 'ask', title: s, sub: 'Ask the tutor', icon: () => <span class="orb" />, run: () => { close(); askTutor(s) } }] },
    ]
  })
  const flat = createMemo(() => groups().flatMap((g) => g.hits))
  createEffect(on(q, () => setAt(0), { defer: true }))
  const move = (k: number) => { const n = flat().length; if (n) { setAt((at() + k + n) % n); queueMicrotask(() => list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })) } }
  const key = (e: KeyboardEvent) => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1) } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) } else if (e.key === 'Enter') { e.preventDefault(); flat()[at()]?.run() } }
  return <dialog ref={d} class="dlg pal" aria-label="Search" onCancel={(e) => { e.preventDefault(); close() }} onPointerDown={(e) => e.target === d && e.clientY > d.getBoundingClientRect().bottom ? close() : e.target === d && close()} onKeyDown={key}>
    <div class="pal-in"><Search /><input autofocus role="combobox" aria-expanded="true" aria-controls="pal-l" aria-activedescendant={flat()[at()] ? `pal-${at()}` : undefined} aria-label="Search" placeholder="Search structures, scans and lessons" value={q()} onInput={(e) => setQ(e.currentTarget.value)} autocomplete="off" spellcheck={false} /><button type="button" class="kbd" style={{ height: '26px' }} onClick={close} aria-label="Close search">Esc</button></div>
    <div class="pal-l" id="pal-l" ref={list} role="listbox" aria-label="Results">
      <Show when={q() && !bodyReady()}><p class="muted small" style={{ padding: '10px 12px' }}>Loading the structure list</p></Show>
      <Show when={q() && bodyReady() && flat().length === 1}><p class="muted small" style={{ padding: '10px 12px' }}>Nothing here has that name. The tutor may still know it.</p></Show>
      <For each={groups()}>{(g) => <Show when={g.hits.length}><div class="pal-g">{g.name}</div><For each={g.hits}>{(h) => { const i = () => flat().indexOf(h); return <div id={`pal-${i()}`} role="option" class="pal-i" aria-selected={at() === i()} onPointerMove={() => at() !== i() && setAt(i())} onClick={() => h.run()}>{h.icon()}<span class="grow trunc">{h.title}</span><span class="small faint trunc">{h.sub}</span></div> }}</For></Show>}</For>
    </div>
  </dialog>
}
