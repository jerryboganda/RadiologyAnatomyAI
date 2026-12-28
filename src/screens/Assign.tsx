import { A, useParams, useSearchParams } from '@solidjs/router'
import { ChevronLeft, Info, Play, Users } from 'lucide-solid'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { entryFor } from '../content/structures'
import { loadPlates, type Plate, plates, plateSrc } from '../content/plates'
import { api, useQuery } from '../lib/api'
import { bodyReady, loadBody, type Region, regionLabel, REGIONS, topicList } from '../lib/body'
import { type Assignment, type Klass, newId, REGION_IDS, rng } from '../lib/db'
import { daysUntil } from '../lib/plan'
import { shuffle } from '../lib/quiz'
import { isBackdrop, labelTitle, SCANS, thumb } from '../lib/scans'
import { hrefOf, inDays, MODE, regionMean, taskHref, weakest } from '../lib/teach'
import { go, setContext, setTitle } from '../lib/ui'
import { attempt, Btn, day, Empty, Field, Glide, Load, pct, SkelRows, Slider, toast } from '../ui/kit'

export default function Assign() {
  const par = useParams<{ id: string }>()
  void loadBody().catch(() => {}); void loadPlates().catch(() => {})
  const q = useQuery(() => api.read('class', (d) => d.classes.find((k) => k.id === par.id) ?? null, null as Klass | null), () => par.id)
  return <main class="page"><div class="wrap mid"><Load q={q} what="This class" skeleton={<SkelRows n={6} h={52} />} empty={(d) => !d && <Empty icon={() => <Users />} title="No class at this address" body="It may have been removed."><Btn href="/teach">All classes</Btn></Empty>}>{(d) => <Show when={d()?.id} keyed><Form k={d()!} /></Show>}</Load></div></main>
}
function Form(p: { k: Klass }) {
  const k = p.k, [qs] = useSearchParams<{ region?: string; edit?: string }>(), old = k.assignments.find((a) => a.id === qs.edit), hint = weakest(k)[0]!, given = REGION_IDS.includes(qs.region as Region) ? (qs.region as Region) : undefined
  setTitle(old ? 'Edit assignment' : 'New assignment'); setContext({ kind: 'page', title: 'New assignment' })
  const [f, set] = createStore({ title: old?.title ?? (given ? `${regionLabel(given)} practice` : ''), mode: old?.mode ?? '3d', regions: [...(old?.regions ?? (given ? [given] : []))] as Region[], scan: old?.mode === 'scan' ? (old.ref ?? 'thorax') : 'thorax', plate: old?.mode === 'plate' ? (old.ref ?? '119-1') : '119-1', count: old?.count ?? 12, due: old?.due ?? inDays(7) }), [err, setErr] = createSignal<{ title?: string; regions?: string; due?: string }>({}), [busy, setBusy] = createSignal(''), [auto, setAuto] = createSignal(!old)
  const withPins = createMemo(() => plates().filter((x) => x.pins.length)), plate = (): Plate | undefined => withPins().find((x) => x.id === f.plate), count = () => (f.mode === 'plate' ? (plate()?.pins.length ?? 0) : f.count)
  const suggest = () => { if (auto()) set('title', f.mode === 'scan' ? `${SCANS.find((s) => s.id === f.scan)!.title}: ${f.count} structures` : f.mode === 'plate' ? (plate()?.title ?? '') : f.regions.length ? `${f.regions.map((r) => regionLabel(r)).join(' and ')} practice` : '') }
  const change = (g: () => void) => { g(); suggest(); setErr({}) }
  const names = useQuery(async () => { if (f.mode !== 'scan') return [] as string[]; const r = await fetch(`/data/scans/${f.scan}/scan.json`); if (!r.ok) throw new Error('The list of structures did not load.'); return ((await r.json()) as { labels: { n: string }[] }).labels.filter((l) => !isBackdrop(l.n)).map((l) => labelTitle(l.n)) }, () => `${f.mode}${f.scan}`)
  /** A sample of what students will meet; the real draw differs for each of them. */
  const sample = createMemo(() => { const r = rng(f.count * 7 + f.regions.length); if (f.mode === 'plate') return (plate()?.pins ?? []).map((x) => x.n); if (f.mode === 'scan') return shuffle(names.data() ?? [], r).slice(0, 14); if (!bodyReady() || !f.regions.length) return []; return shuffle(topicList.filter((t) => f.regions.includes(t.reg) && entryFor(t.slug)), r).slice(0, 14).map((t) => entryFor(t.slug)?.title ?? t.name) })
  const make = (status: Assignment['status']): Assignment => ({ id: old?.id ?? newId('a'), title: f.title.trim(), mode: f.mode, regions: f.mode === 'scan' ? [SCANS.find((s) => s.id === f.scan)!.region] : f.mode === 'plate' ? [plate()!.region] : [...f.regions], count: count(), due: f.due, status, results: old ? { ...old.results } : {}, ...(f.mode === 'scan' ? { ref: f.scan } : f.mode === 'plate' ? { ref: f.plate } : {}) })
  const send = async (status: 'draft' | 'open') => {
    if (busy()) return; const e: { title?: string; regions?: string; due?: string } = {}, n = daysUntil(f.due)
    if (f.title.trim().length < 3) e.title = 'Give it a title.'; if ((f.mode === '3d' || f.mode === 'mixed') && !f.regions.length) e.regions = 'Choose at least one region.'; if (status === 'open' && (!f.due || n < 0)) e.due = 'Pick today or a later day.'; else if (n > 365) e.due = 'Pick a day within a year.'
    setErr(e); const w = e.regions ? 'as-r' : e.title ? 'as-t' : e.due ? 'as-d' : ''; if (w) { (document.getElementById(w)?.querySelector('button') ?? document.getElementById(w))?.focus(); return }
    setBusy(status); const a = make(status)
    const ok = await attempt(() => api.commit('assign', (d) => { const c = d.classes.find((x) => x.id === k.id)!, i = c.assignments.findIndex((x) => x.id === a.id); if (i >= 0) c.assignments[i] = a; else c.assignments.push(a); if (status === 'open' && c.students.some((s) => s.id === 'me')) d.notices.unshift({ id: newId('no'), at: Date.now(), title: a.title, body: `New assignment from ${k.name}, due ${day(a.due)}.`, href: taskHref(k.id, a), read: false }) }), false)
    setBusy(''); if (!ok) return
    go(status === 'open' ? `/teach/${k.id}/a/${a.id}` : `/teach/${k.id}`, { replace: true })
    toast(status === 'open' ? `Open to ${k.students.length} students.${k.students.some((s) => s.id === 'me') ? ' Switch to the learner to see it arrive.' : ''}` : 'Draft saved. Students cannot see it.')
  }
  return <><header class="head"><div class="row grow"><A href={`/teach/${k.id}`} class="icon-btn" aria-label={`Back to ${k.name}`} style={{ 'margin-left': '-8px' }}><ChevronLeft /></A><h1>{old ? 'Edit assignment' : 'New assignment'}</h1></div><p>For {k.name}, {k.students.length} {k.students.length === 1 ? 'student' : 'students'}.</p></header>
    <div class="asb"><form class="col gap6" onSubmit={(e) => { e.preventDefault(); void send('open') }} noValidate>
      <div class="col"><span class="field-l">Practise on</span><Glide block label="Practise on" value={f.mode} onChange={(v) => change(() => set('mode', v))} items={['3d', 'scan', 'plate', 'mixed'].map((v) => ({ value: v, label: MODE[v]! }))} /></div>
      <Show when={f.mode === '3d' || f.mode === 'mixed'}><div class="col" role="group" aria-label="Regions"><span class="field-l">Regions</span><div class="chips" style={{ 'margin-top': 0 }} id="as-r" tabIndex={-1}><For each={REGIONS}>{(r) => <button type="button" class="chip" aria-pressed={f.regions.includes(r.id)} onClick={() => change(() => set('regions', (l) => (l.includes(r.id) ? l.filter((x) => x !== r.id) : [...l, r.id])))}>{r.label}<span class="num faint">{k.students.length ? pct(regionMean(k, r.id)) : ''}</span></button>}</For></div>
        <Show when={err().regions} fallback={<Show when={k.students.length}><span class="hint">The number is what the class knows now. {regionLabel(hint)} is weakest.</span></Show>}><span class="err" role="alert"><Info />{err().regions}</span></Show></div></Show>
      <Show when={f.mode === 'scan'}><fieldset class="plain"><legend class="field-l">Which scan</legend><div class="pks"><For each={SCANS}>{(s) => <label class="pk"><input type="radio" name="scan" class="vh" checked={f.scan === s.id} onChange={() => change(() => { set('scan', s.id); set('count', Math.min(f.count, s.count)) })} /><img src={thumb(s.id)} alt="" loading="lazy" /><span class="small">{s.title}</span></label>}</For></div></fieldset></Show>
      <Show when={f.mode === 'plate'}><fieldset class="plain"><legend class="field-l">Which plate</legend><div class="pks"><For each={withPins()}>{(s) => <label class="pk"><input type="radio" name="plate" class="vh" checked={f.plate === s.id} onChange={() => change(() => set('plate', s.id))} /><img src={plateSrc(s.id, 't')} alt="" loading="lazy" /><span class="small">{s.title}</span></label>}</For></div></fieldset></Show>
      <Show when={f.mode !== 'plate'} fallback={<p class="small muted num">All {count()} landmarks on the plate.</p>}><div class="col"><div class="row between"><span class="field-l">Questions</span><b class="num">{f.count}</b></div><Slider label="Questions" text={`${f.count} questions`} value={f.count} min={5} max={f.mode === 'scan' ? Math.min(40, SCANS.find((s) => s.id === f.scan)!.count) : 40} step={1} onInput={(v) => change(() => set('count', v))} /></div></Show>
      <Field id="as-t" label="Title" error={err().title}><input id="as-t" class="input" maxlength="90" value={f.title} aria-invalid={!!err().title} onInput={(e) => { setAuto(!e.currentTarget.value); set('title', e.currentTarget.value); setErr((x) => ({ ...x, title: undefined })) }} /></Field>
      <div class="col"><Field id="as-d" label="Due" error={err().due}><input id="as-d" class="input num as-d" type="date" min={inDays(0)} value={f.due} aria-invalid={!!err().due} onInput={(e) => { set('due', e.currentTarget.value); setErr((x) => ({ ...x, due: undefined })) }} /></Field><div class="chips" style={{ 'margin-top': 0 }}><For each={[[3, 'In 3 days'], [7, 'In a week'], [14, 'In 2 weeks']] as const}>{([n, t]) => <button type="button" class="chip" aria-pressed={f.due === inDays(n)} onClick={() => { set('due', inDays(n)); setErr((x) => ({ ...x, due: undefined })) }}>{t}</button>}</For></div></div>
      <div class="row wrap"><Btn kind="primary" type="submit" busy={busy() === 'open'} disabled={!k.students.length}>Open to the class</Btn><Btn busy={busy() === 'draft'} onClick={() => void send('draft')}>Save as draft</Btn><Show when={!k.students.length}><span class="small muted">Invite students first, or keep a draft.</span></Show></div></form>
      <aside class="panel co-s" aria-label="What students get"><h2>What students get</h2><p class="small muted num">{count()} questions, about {Math.max(1, Math.round((count() * 20) / 60))} {count() * 20 < 90 ? 'minute' : 'minutes'}. Each student gets their own draw.</p>
        <Show when={sample().length} fallback={<p class="small muted">{names.loading() && f.mode === 'scan' ? 'Loading the structures' : 'Choose a region to see examples.'}</p>}><ul class="smp"><For each={sample()}>{(n) => <li>{n}</li>}</For></ul></Show>
        <Btn sm href={hrefOf({ mode: f.mode, regions: f.regions.length ? f.regions : [hint], count: count(), ref: f.mode === 'scan' ? f.scan : f.plate })}><Play />Try it yourself</Btn></aside></div></>
}
