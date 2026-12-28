import { A } from '@solidjs/router'
import { GraduationCap, Plus } from 'lucide-solid'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { api, useQuery } from '../lib/api'
import { regionLabel } from '../lib/body'
import { type Klass, newId, rng } from '../lib/db'
import { daysUntil } from '../lib/plan'
import { avg, behind, dueText, finished, invited, joinCode, weakest } from '../lib/teach'
import { go, setContext, setTitle } from '../lib/ui'
import { attempt, Btn, Dialog, Empty, Field, Load, SkelRows } from '../ui/kit'
import { Strip } from '../ui/spread'

export default function Teach() {
  setTitle('Classes'); setContext({ kind: 'page', title: 'Classes' })
  const q = useQuery(() => api.read('classes', (d) => d.classes, [] as Klass[]))
  const [open, setOpen] = createSignal(false), [name, setName] = createSignal(''), [term, setTerm] = createSignal('Spring 2027'), [err, setErr] = createSignal(''), [busy, setBusy] = createSignal(false)
  const add = async (e?: Event) => { e?.preventDefault(); if (busy()) return; const n = name().trim(); if (n.length < 3) { setErr('Give the class a name students will know.'); document.getElementById('kl-n')?.focus(); return } if (q.data()?.some((k) => k.name.toLowerCase() === n.toLowerCase())) { setErr('You already have a class with this name.'); return }
    setBusy(true); const id = newId('k'); if (await attempt(() => api.commit('class', (d) => { d.classes.push({ id, name: n, term: term(), code: joinCode(rng(Date.now())), students: [], assignments: [] }) }), false)) { setOpen(false); go(`/teach/${id}`) } setBusy(false) }
  /** What deserves a look today, most pressing first. */
  const look = createMemo(() => (q.data() ?? []).flatMap((k) => { const o: { n: number; t: string; s: string; href: string }[] = []
    for (const a of k.assignments) if (a.status === 'open') { const left = k.students.length - finished(a, k), d = daysUntil(a.due); if (left && d <= 7) o.push({ n: d, t: `${left} of ${k.students.length} have not started ${a.title.toLowerCase().startsWith('thoracic') ? a.title : `"${a.title}"`}`, s: `${k.name}, ${dueText(a).toLowerCase()}`, href: `/teach/${k.id}/a/${a.id}` }) }
    const b = k.students.filter((s) => behind(s, k)).length; if (b) o.push({ n: 20 - b, t: `${b} ${b === 1 ? 'student is' : 'students are'} falling behind`, s: k.name, href: `/teach/${k.id}?show=behind` })
    return o }).sort((a, b) => a.n - b.n).slice(0, 4))
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Classes</h1><Btn kind="primary" onClick={() => { setName(''); setErr(''); setOpen(true) }}><Plus />New class</Btn></header>
    <Load q={q} what="Your classes" skeleton={<SkelRows n={3} h={96} />} empty={(d) => !d.length && <Empty icon={() => <GraduationCap />} title="No classes yet" body="Make one, share its code, and see who needs help before the exam does."><Btn kind="primary" onClick={() => setOpen(true)}>New class</Btn></Empty>}>{(d) => <>
      <ul class="kls"><For each={d()}>{(k) => { const now = () => k.assignments.filter((a) => a.status === 'open').sort((a, b) => a.due.localeCompare(b.due))[0], on = () => k.students.filter((s) => !invited(s))
        return <li><A href={`/teach/${k.id}`} class="kl"><div class="col gap1"><b class="kl-n">{k.name}</b><span class="small muted">{k.term}, {k.students.length || 'no'} {k.students.length === 1 ? 'student' : 'students'}</span></div>
          <Show when={on().length} fallback={<p class="small muted">Share the code <b class="num">{k.code}</b> to let students in.</p>}><Strip label="What they know, one dot per student" axis h={44} items={on().map((s) => ({ id: s.id, label: s.name, v: avg(s), hot: behind(s, k) }))} /></Show>
          <div class="col gap1 kl-a"><Show when={now()} fallback={<span class="small muted">{k.students.length ? 'Nothing open right now' : ''}</span>}>{(a) => <><span class="small trunc">{a().title}</span><span class="small muted num">{finished(a(), k)} of {k.students.length} done, {dueText(a()).toLowerCase()}</span></>}</Show><Show when={on().length}><span class="small muted">Weakest: {regionLabel(weakest(k)[0]!).toLowerCase()}</span></Show></div></A></li> }}</For></ul>
      <Show when={look().length}><section class="rq-g"><h2>Worth a look</h2><ul class="res-l"><For each={look()}>{(x) => <li><A href={x.href} class="lrow"><span class="grow col" style={{ gap: 0 }}><b>{x.t}</b><span class="small muted">{x.s}</span></span></A></li>}</For></ul></section></Show></>}</Load>
    <Dialog open={open()} onClose={() => setOpen(false)} title="New class" footer={<><Btn onClick={() => setOpen(false)}>Cancel</Btn><Btn kind="primary" busy={busy()} onClick={add}>Make the class</Btn></>}><form class="col gap4" onSubmit={add} noValidate><Field id="kl-n" label="Name" error={err()}><input id="kl-n" class="input" placeholder="Gross anatomy 1B" maxlength="90" value={name()} aria-invalid={!!err()} onInput={(e) => { setName(e.currentTarget.value); setErr('') }} /></Field><Field id="kl-t" label="Term"><select id="kl-t" class="input" value={term()} onChange={(e) => setTerm(e.currentTarget.value)}><For each={['Winter 2027', 'Spring 2027', 'Summer 2027', 'Autumn 2027']}>{(t) => <option>{t}</option>}</For></select></Field><button type="submit" hidden /></form></Dialog>
  </div></main>
}
