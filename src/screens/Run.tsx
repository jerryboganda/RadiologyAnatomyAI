import { useBeforeLeave, useSearchParams } from '@solidjs/router'
import { Check, CornerDownLeft, Lightbulb, Target, X } from 'lucide-solid'
import { batch, createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch, untrack } from 'solid-js'
import { createStore } from 'solid-js/store'
import { loadPlates, type Plate, plates } from '../content/plates'
import { entryFor, partsOf } from '../content/structures'
import { atlas } from '../engine/atlas'
import type { ScanEngine } from '../engine/scan'
import { api, useQuery } from '../lib/api'
import { B, bodyReady, byName, loadBody, neighbours, type Region, regionLabel, topicList, topicOf, topics } from '../lib/body'
import { db, newId, REGION_IDS, rng } from '../lib/db'
import { followUp, iso } from '../lib/plan'
import { type Answer, from3d, fromPlate, fromScan, grade, group, mistakes, type Q, refOf, shift, type Way } from '../lib/quiz'
import { isBackdrop, labelTitle, nameLabel, scanInfo } from '../lib/scans'
import { nearest } from '../lib/score'
import { go, setContext, setTitle } from '../lib/ui'
import { change, idsOf, quiet, setView, useStage } from '../lib/view'
import { attempt, Btn, Dialog, Empty, IconBtn, Load } from '../ui/kit'
import { type PlateApi, PlateStage } from '../ui/platestage'
import { ScanHost } from '../ui/scanhost'

type P = { mode?: string; region?: string; scan?: string; plate?: string; n?: string; way?: string; kinds?: string; t?: string; task?: string }
const list = <T extends string>(s: string | undefined, ok: readonly T[]) => (s ?? '').split(',').filter((x): x is T => ok.includes(x as T))
async function build(p: P, seed: number): Promise<{ title: string; qs: Q[] }> {
  const r = rng(seed), n = Math.min(60, Math.max(3, +(p.n ?? 12) || 12)), way = (['find', 'name'].includes(p.way ?? '') ? p.way : 'both') as Way | 'both', regions = list<Region>(p.region, REGION_IDS)
  await loadBody()
  const written = (s: string) => entryFor(s)?.title, slug = (x: string) => byName(x)?.slug
  const scan = async (id: string, k: number) => { const i = scanInfo(id); if (!i) return []; const j = (await fetch(`/data/scans/${id}/scan.json`).then((x) => { if (!x.ok) throw new Error('The scan list did not load.'); return x.json() })) as { labels: { l: number; n: string; ml: number }[] }; return fromScan(id, i.region, j.labels.filter((l) => !isBackdrop(l.n)).map((l) => { const m = nameLabel(l.n); return { l: l.l, ml: l.ml, title: labelTitle(l.n), name: m.name, slug: m.slug } }), { n: k, way }, r) }
  if (p.mode === 'scan') return { title: scanInfo(p.scan ?? '')?.title ?? 'Scan', qs: await scan(p.scan ?? 'thorax', n) }
  if (p.mode === 'plate') { const x = (await loadPlates()).find((k) => k.id === p.plate); return { title: x?.title ?? 'Plate', qs: x ? fromPlate(x, { n: 40, way }, r, slug) : [] } }
  const weak = mistakes(db.sessions), use = regions.length ? regions : [...db.study.focus], title = regions.length === 1 ? regionLabel(regions[0]!) : regions.length ? `${regions.length} regions` : 'Your focus regions'
  if (p.mode === 'mistakes') {
    const l = weak.filter((m) => !regions.length || regions.includes(m.region)).slice(0, 20).map((m) => ({ m, x: refOf(m.ref) })), slugs = l.map((k) => k.x.slug).filter((s): s is string => !!s && topics.has(s))
    const three = from3d(topicList.filter((t) => slugs.includes(t.slug)), { regions: [...REGION_IDS], n: 20, way, written }, r).map((q) => ({ ...q, options: from3d(topicList, { regions: [q.region], n: 1, way: 'name', weak: [q.ref], written }, r).find((k) => k.ref === q.ref)?.options ?? q.options }))
    return { title: 'What you missed', qs: three }
  }
  const kinds = list(p.kinds, ['3d', 'scan', 'plate'] as const), ks: ('3d' | 'scan' | 'plate')[] = p.mode === 'mixed' ? (kinds.length ? kinds : ['3d', 'scan', 'plate']) : ['3d'], each = Math.ceil(n / ks.length), out: Q[] = []
  const SCAN: Record<Region, string> = { head: 'brain-lobes', neck: 'head-neck', thorax: 'thorax', back: 'spine', abdomen: 'abdomen', pelvis: 'pelvis', 'upper-limb': 'thorax', 'lower-limb': 'pelvis' }
  if (ks.includes('scan')) out.push(...(await scan(SCAN[use[Math.floor(r() * use.length)]!], each)))
  if (ks.includes('plate')) { const all = (await loadPlates()).filter((x) => x.pins.length), near = all.filter((x) => use.includes(x.region)), x = (near.length ? near : all)[Math.floor(r() * (near.length || all.length))]; if (x) out.push(...fromPlate(x, { n: each, way }, r, slug)) }
  if (ks.includes('3d')) out.push(...from3d(topicList, { regions: use, n: Math.max(3, n - out.length), way, weak: weak.map((m) => refOf(m.ref).slug ?? ''), written }, r))
  return { title: p.mode === 'mixed' ? `Mixed, ${title.toLowerCase()}` : title, qs: group(out).slice(0, n) }
}

function Session(p: { title: string; mode: string; qs: Q[]; keep: { answers: Answer[]; secs: number }; save: (a: Answer[], s: number) => void; drop: () => void; limit: number; task?: string }) {
  const qs = p.qs
  const [st, set] = createStore({ i: Math.min(p.keep.answers.length, qs.length - 1), answers: [...p.keep.answers], given: '', shown: false, ok: false, pick: -1, bad: -1, busy: false, done: false, hint: false, left: p.limit })
  const q = () => qs[st.i]!, kind = createMemo(() => q().kind), [ask, setAsk] = createSignal<() => void>()
  let secs = p.keep.secs, stage!: HTMLDivElement, scan: ScanEngine | undefined, plateApi: PlateApi | undefined, nextB!: HTMLButtonElement
  setTitle('Practice'); setContext({ kind: 'page', title: 'Practice session' }); useStage('full')
  const plate = createMemo(() => (kind() === 'plate' ? (plates().find((x) => x.id === q().ref) as Plate | undefined) : undefined)), scanId = createMemo(() => (kind() === 'scan' ? q().ref : ''))

  const settle = (ok: boolean, given: string, skipped = false) => {
    if (st.shown || st.done) return
    batch(() => { set({ shown: true, ok, given }); set('answers', st.i, { ok, given, skipped }) }); p.save([...st.answers], secs)
    if (kind() === '3d') reveal3d(); if (kind() === 'scan' && scan) { scan.names = 'selected'; scan.goLabel(q().at!); scan.touch() } if (kind() === 'plate') plateApi?.to(q().at!)
    queueMicrotask(() => nextB?.focus({ preventScroll: true }))
  }
  // ---- the 3D body
  const want = () => new Set(partsOf(q().ref).concat(topics.get(q().ref)!).map((t) => t.slug))
  function set3d() {
    const t = topics.get(q().ref); if (!t || !bodyReady()) return
    const a = atlas(), ids = idsOf(t, false), near = neighbours(t, 14).flatMap((x) => idsOf(x, false)), band = Math.min(...ids.map((i) => B[i]!.band)), s = innerWidth < 900
    setView({ peel: Math.min(6.2, Math.max(0, band)), ...(q().way === 'name' ? { selected: ids, xray: true } : {}), systems: { genital: false, ...(band > 1 ? { skin: false, fascia: false } : {}) } })
    a.locked = false; a.setSpin(0); a.setInsets({ l: s ? 0 : 110, r: s ? 0 : 20, t: s ? 190 : 170, b: s ? 230 : q().way === 'name' ? 130 : 40 }); if (q().way === 'name') a.frame(ids, { pad: 1.7, min: 0.14 }); else a.frame(ids.concat(near), { yaw: t.reg === 'back' || B[ids[0]!]!.c[1] > 0.05 ? Math.PI : 0.12, pitch: 0.05, pad: 1.5, min: 0.16 }); a.onHover = undefined
    a.onPick = (id) => { if (id < 0 || st.shown || q().way !== 'find') return; const g = topicOf(id)!; quiet((v) => { v.selected = [id] }); settle(want().has(g.slug), entryFor(g.slug)?.title ?? g.name) }
  }
  function reveal3d() { const ids = partsOf(q().ref).concat(topics.get(q().ref)!).flatMap((t) => idsOf(t, false)); change((v) => { v.selected = [...new Set(ids)]; v.xray = !st.ok }); atlas().frame(ids, { pad: 1.7, min: 0.14 }) }
  createEffect(on([() => st.i, bodyReady, kind], ([, ok, k]) => ok && k === '3d' && untrack(set3d)))
  onCleanup(() => { if (bodyReady()) atlas().onPick = undefined })
  // ---- the scan
  const scanReady = (e: ScanEngine) => { scan = e; e.onTap = (t) => { if (st.shown || q().way !== 'find') return; const m = e.data!.meta, mm = nearest(e.data!.lab, m.dim, m.zoom, t.vox, [q().at!], 6); e.spots = [{ vox: t.vox, ok: mm <= 5 }]; settle(mm <= 5, t.label ? e.title(t.label) : 'Unlabelled tissue') }; scanAsk() }
  function scanAsk() { const e = scan; if (!e?.data || kind() !== 'scan') return; const l = e.data.meta.labels.find((x) => x.l === q().at)!, inf = scanInfo(q().ref)!, pl = inf.best === 's' ? 'sagittal' : inf.best === 'c' ? 'coronal' : 'axial', w = { axial: 2, coronal: 1, sagittal: 0 }[pl] as 0 | 1 | 2; for (const x of e.data.meta.labels) if (isBackdrop(x.n)) e.hidden.add(x.l); e.palette(); e.layout = innerWidth < 900 || q().way === 'find' ? pl : 'quad'; e.names = 'off'; e.spots = []; e.sel = 0; const c = e.data.meta.dim.map((d) => d / 2) as [number, number, number]; if (q().way === 'name') { e.sel = l.l; e.go(l.c, true) } else { c[w] = l.c[w]; e.go(c, true) } e.touch() }
  createEffect(on(() => st.i, () => scanAsk(), { defer: true }))

  const choose = (k: number) => { if (st.shown || q().way !== 'name') return; const g = q().options[k]; if (!g) return; set({ pick: k }); settle(g === q().name, g) }
  const hint = () => { set('hint', true); if (kind() === '3d') { const t = topics.get(q().ref)!; quiet((v) => { v.xray = true; v.solid = neighbours(t, 5).flatMap((x) => idsOf(x, false)).concat(idsOf(t, false)) }) } else if (kind() === 'scan' && scan) { const l = scan.data!.meta.labels.find((x) => x.l === q().at)!; scan.go(l.c.map((v) => v + 6) as [number, number, number]) } }
  const next = () => { if (st.i + 1 < qs.length) batch(() => { set({ i: st.i + 1, shown: false, pick: -1, bad: -1, given: '', hint: false, left: p.limit }); quiet((v) => { v.solid = [] }) }); else void finish() }
  const finish = async () => {
    if (st.busy || !st.answers.length) return; set('busy', true)
    const s = grade(newId('s'), p.title, p.mode, qs, [...st.answers], secs, Date.now()), today = iso(new Date())
    await attempt(async () => { await api.commit('session', (d) => { d.sessions.unshift(s); d.study.mastery = shift(d.study.mastery, s.items); if (!d.study.active.includes(today)) d.study.active.unshift(today); const t = d.study.days.find((x) => x.date === today)?.tasks.find((x) => !x.done && (x.kind === 'test' || (x.kind === 'scan' && p.mode === 'scan'))); if (t) t.done = true; const [kid, aid] = (p.task ?? '').split('.'), work = d.classes.find((k) => k.id === kid && k.students.some((x) => x.id === 'me'))?.assignments.find((a) => a.id === aid); if (work?.status === 'open') work.results.me = { score: Math.round((100 * s.correct) / qs.length), at: s.at }; /* for a class, a question left open counts as missed */ followUp(d.study.days, s.items.filter((x) => !x.ok).length, s.items[0]!.region, today) }); set('done', true); p.drop(); go(`/practice/results/${s.id}`, { replace: true }) })
    set('busy', false)
  }
  useBeforeLeave((e) => { if (st.done || !st.answers.length || e.defaultPrevented) return; e.preventDefault(); setAsk(() => () => e.retry(true)) })
  const clock = setInterval(() => { if (st.shown || document.hidden || st.done || ask()) return; secs++; if (p.limit) { set('left', (v) => v - 1); if (st.left <= 0) settle(false, 'Out of time', true) } }, 1000)
  const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('dialog,input')) return; if (/^[1-4]$/.test(e.key)) choose(+e.key - 1); else if (e.key === 'Enter' && st.shown && !(e.target as HTMLElement).closest('button,a')) next() }
  onMount(() => addEventListener('keydown', key)); onCleanup(() => { clearInterval(clock); removeEventListener('keydown', key) })
  const fact = () => { const e = entryFor(q().slug ?? q().ref); return e?.clinic ?? e?.is }
  return <main class="page over run" classList={{ flat: kind() !== '3d' }}>
    <Show when={kind() !== '3d'}><div ref={stage} class="run-s"><Switch><Match when={scanId()}>{(id) => <ScanHost id={id()} onReady={scanReady} />}</Match><Match when={plate()} keyed>{(x) => <PlateStage plate={x} pins={x.pins.map((k, i) => ({ ...k, ok: st.shown && i === q().at, bad: st.bad === i }))} names={st.shown ? 'sel' : 'none'} sel={st.shown || q().way === 'name' ? q().at! : -1} api={(a) => (plateApi = a)} onSel={(i) => { if (i < 0 || st.shown || q().way !== 'find') return; if (i !== q().at) set('bad', i); settle(i === q().at, x.pins[i]!.n) }} />}</Match></Switch></div></Show>
    <header class="run-h panel"><div class="row"><IconBtn label="Leave practice" onClick={() => go('/practice')}><X /></IconBtn><ol class="run-p" aria-label={`Question ${st.i + 1} of ${qs.length}`}><For each={qs}>{(_, i) => <li classList={{ now: i() === st.i, ok: st.answers[i()]?.ok, bad: st.answers[i()] && !st.answers[i()]!.ok }} />}</For></ol><Show when={p.limit}><span class="num small run-t" classList={{ low: st.left <= 5 }} role="timer">{st.left}s</span></Show></div>
      <Show when={q()} keyed>{(x) => <h1 class="run-q">{x.way === 'find' ? <>Find the <b>{lower(x.name)}</b></> : 'What is this?'}</h1>}</Show>
      <Show when={!st.shown && q().way === 'find'}><p class="small muted">{kind() === '3d' ? 'Turn the body if you need to, then tap it.' : kind() === 'scan' ? 'Scroll through the slices, then tap it.' : 'Tap the right dot.'}</p></Show></header>
    <footer class="run-f"><Show when={!st.shown} fallback={<section class="run-r panel" classList={{ ok: st.ok }} role="status"><span class="run-i">{st.ok ? <Check /> : <X />}</span><div class="grow col gap1"><b>{st.ok ? 'Right' : st.answers[st.i]?.skipped ? `It is the ${lower(q().name)}` : `That was ${article(st.given)}`}</b><Show when={!st.ok && !st.answers[st.i]?.skipped}><span>The {lower(q().name)} is marked now.</span></Show><Show when={fact()}><span class="small muted">{fact()}</span></Show></div><Btn ref={nextB} kind="primary" busy={st.busy} onClick={next}>{st.i + 1 < qs.length ? 'Next' : 'See results'}<CornerDownLeft /></Btn></section>}>
      <Show when={q().way === 'name'}><div class="run-o"><For each={q().options}>{(o, i) => <button type="button" class="opt" onClick={() => choose(i())}><span class="kbd desk">{i() + 1}</span>{o}</button>}</For></div></Show>
      <div class="row mid-j"><Show when={q().way === 'find' && kind() !== 'plate' && !st.hint}><button type="button" class="chip" onClick={hint}><Lightbulb />Hint</button></Show><button type="button" class="chip" onClick={() => settle(false, 'Skipped', true)}>I don't know</button></div></Show></footer>
    <Dialog open={!!ask()} onClose={() => setAsk(undefined)} title="Leave this session?" footer={<><Btn onClick={() => { const f = ask(); setAsk(undefined); set('done', true); p.drop(); f?.() }}>Leave and drop it</Btn><Btn kind="primary" onClick={() => { setAsk(undefined); void finish() }}>Finish now and keep {st.answers.length}</Btn></>}><p>You have answered {st.answers.length} of {qs.length}. You can stop here and keep a result for what you did.</p></Dialog>
  </main>
}
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^(Broca|Wernicke|Bowman|Vater|Eustach|Heschl|Atlas \(|Axis \(|Vertebra )/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s)
const article = (s: string) => (/^(Unlabelled|Out of)/.test(s) ? lower(s) : `the ${lower(s)}`)

export default function Run() {
  const [qs] = useSearchParams<P>(), key = `strata.run${location.search}`
  type Kept = { seed: number; answers: Answer[]; secs: number }
  const kept = (): Kept => { try { const k = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Kept | null; if (k?.seed) return k } catch { /* start fresh */ } return { seed: Math.floor(Math.random() * 1e9) + 1, answers: [], secs: 0 } }
  const k = kept(), save = (answers: Answer[], secs: number) => { try { sessionStorage.setItem(key, JSON.stringify({ seed: k.seed, answers, secs })) } catch { /* memory only */ } }
  const q = useQuery(async () => { const b = await build({ ...qs }, k.seed); return api.read('run', () => b, { title: '', qs: [] as Q[] }) })
  return <Load page q={q} what="Your session" skeleton={<main class="page"><div class="run-w" role="status"><span class="spin" />Choosing your questions</div></main>} empty={(d) => !d.qs.length && <main class="page"><div class="wrap narrow"><Empty icon={() => <Target />} title={qs.mode === 'mistakes' ? 'Nothing left to fix' : 'No questions fit that choice'} body={qs.mode === 'mistakes' ? 'You have since answered everything you once missed.' : 'Pick another region or another kind of picture.'}><Btn kind="primary" href="/practice/build">Build a session</Btn><Btn href="/practice">Practice</Btn></Empty></div></main>}>{(d) => <Session title={d().title} mode={qs.mode ?? '3d'} qs={d().qs} keep={k} save={save} drop={() => sessionStorage.removeItem(key)} limit={Math.min(120, Math.max(0, +(qs.t ?? 0) || 0))} task={qs.task} />}</Load>
}
