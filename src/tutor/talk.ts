/** Carries a request from the chat or from voice through the tutor and into the viewers. */
import { createSignal } from 'solid-js'
import { entryFor } from '../content/structures'
import { atlas } from '../engine/atlas'
import { api } from '../lib/api'
import { B, bodyReady, loadBody, neighbours, regionLabel, SYS_LABEL, SYSTEMS, topicList, topics } from '../lib/body'
import { clock } from '../lib/clock'
import { db, newId, planFor, rng, write } from '../lib/db'
import { addDays, daysUntil, followUp, iso } from '../lib/plan'
import { from3d, grade, mistakes, type Answer, type Q, shift } from '../lib/quiz'
import { scanIndex, scanInfo } from '../lib/scans'
import { context, go, setSecret } from '../lib/ui'
import { av, change, idsOf, regionIds, setView, show, stageHost } from '../lib/view'
import { type Act, type Chip, type Env, low, type Say, think } from './brain'

export const env = (): Env => {
  const today = db.study.days.find((d) => d.date === iso(new Date()))?.tasks.filter((t) => !t.done) ?? []
  return { now: new Date(), due: db.cards.filter((c) => c.mem && c.mem.due <= clock()).length, weak: [...db.study.focus].sort((a, b) => db.study.mastery[a] - db.study.mastery[b])[0] ?? 'thorax', exam: db.study.exam, days: Math.max(0, daysUntil(db.study.exam)), minutes: db.study.minutes, left: today.reduce((s, t) => s + t.minutes, 0), next: today[0]?.title, missed: mistakes(db.sessions).map((m) => m.answer), scans: scanIndex, scanName: (id) => scanInfo(id)?.title ?? 'scan' }
}
const until = async (f: () => boolean, ms = 6000) => { const t = performance.now(); while (!f() && performance.now() - t < ms) await new Promise((r) => setTimeout(r, 30)); return f() }
/** Make sure the 3D page is up before steering it. */
async function onBody() {
  await loadBody()
  if (!location.pathname.startsWith('/atlas')) { go('/atlas'); await until(() => location.pathname.startsWith('/atlas') && stageHost() === 'full' && bodyReady()); await new Promise((r) => setTimeout(r, 60)) }
}
const undoPlan: { study?: string } = {}
export const undoStudy = () => { const s = undoPlan.study; if (!s) return false; undoPlan.study = undefined; write((d) => { d.study = JSON.parse(s) as typeof d.study }); return true }

async function run(a: Act): Promise<string | void> {
  if (a.t === 'go') { go(a.href); return }
  if (a.t === 'card') { const had = db.cards.some((c) => c.kind === 'structure' && c.ref === a.slug); await api.commit('card', (d) => { const t = topics.get(a.slug); if (!had && t) d.cards.push({ id: newId('c'), kind: 'structure', ref: a.slug, front: `Name this ${SYS_LABEL[t.sys].toLowerCase()}`, back: entryFor(a.slug)?.title ?? t.name, region: t.reg, added: Date.now() }) }); return had ? `${entryFor(a.slug)?.title ?? topics.get(a.slug)?.name} was already in your cards.` : undefined }
  if (a.t === 'plan') {
    undoPlan.study = JSON.stringify(db.study)
    await api.commit('plan', (d) => {
      const s = d.study
      if (a.do === 'skip-today') { const t = s.days.find((x) => x.date === iso(new Date())), n = s.days.find((x) => x.date > iso(new Date()) && x.tasks.length); if (t && n) { n.tasks.unshift(...t.tasks.filter((x) => !x.done)); t.tasks = t.tasks.filter((x) => x.done) } return }
      if (a.do === 'minutes') s.minutes = a.n; else if (a.do === 'rest') { if (!s.rest.includes(a.day) && s.rest.length < 6) s.rest.push(a.day) } else if (a.do === 'exam') s.exam = a.date; else if (!s.focus.includes(a.r)) s.focus.push(a.r)
      const done = new Set(s.days[0]?.tasks.filter((t) => t.done).map((t) => t.id)); s.days = planFor(s, d.cards); for (const t of s.days[0]?.tasks ?? []) if (done.has(t.id)) t.done = true
    }); return
  }
  if (a.t === 'quiz') return
  await onBody()
  const at = atlas()
  if (a.t === 'show') { const ids = a.slugs.flatMap((s) => (topics.get(s) ? idsOf(topics.get(s)!, false) : [])), deep = Math.max(...ids.map((i) => B[i]!.band)); change((v) => { if (!a.isolate) v.isolate = []; v.region = 'all'; for (const i of ids) if (v.systems[B[i]!.sys] === false) v.systems[B[i]!.sys] = true; if (v.peel > deep + 0.9) v.peel = Math.max(0, deep) }); show(a.slugs, { isolate: a.isolate, xray: a.xray, pad: 1.7 }) }
  else if (a.t === 'hide') change((v) => { v.hidden = [...new Set([...v.hidden, ...a.slugs.flatMap((s) => topics.get(s)?.ids ?? [])])]; v.selected = [] })
  else if (a.t === 'region') { change((v) => { v.region = a.r; v.selected = []; v.isolate = [] }); at.frame(regionIds(a.r), { pad: 1.15 }) }
  else if (a.t === 'peel') { change((v) => { v.peel = a.to; v.isolate = []; v.xray = false }); if (!av.selected.length) at.frame([], { pad: 1.2 }) }
  else if (a.t === 'system') change((v) => { v.isolate = []; v.xray = false; const mine = SYSTEMS.find((s) => s.id === a.id)!.sys; if (a.only) { v.peel = 0; v.systems = Object.fromEntries(SYSTEMS.flatMap((s) => s.sys).map((k) => [k, mine.includes(k)])) } else for (const k of mine) v.systems[k] = a.on })
  else if (a.t === 'xray') change((v) => { v.xray = !v.xray })
  else if (a.t === 'reset') { setView({ peel: 2 }, true); at.frame([], { pad: 1.2 }) }
  else if (a.t === 'turn') at.turn(a.yaw, a.pitch)
  else if (a.t === 'cut') { const b = av.selected.length ? B[av.selected[0]!]!.bb : null, k = { x: 0, y: 1, z: 2 }[a.axis]; change((v) => { v.section = { axis: a.axis, at: b ? (b[k]! + b[k + 3]!) / 2 : { x: 0, y: 0, z: 1.2 }[a.axis], flip: false } }) }
}

// ---- a short quiz inside the conversation
type Quiz = { title: string; qs: Q[]; i: number; as: Answer[]; t0: number }
const [quiz, putQuiz] = createSignal<Quiz | undefined>()
export const setQuiz = (z?: Quiz) => { putQuiz(z); setSecret(!!z) }
async function ask(): Promise<Say> { const z = quiz()!, q = z.qs[z.i]!; await run({ t: 'show', slugs: entryFor(q.ref)?.parts.filter((s) => topics.has(s)) ?? [q.ref], xray: true }); return { text: `${z.i + 1} of ${z.qs.length}. What is highlighted?`, chips: q.options.map((o) => ({ label: o, say: o })) } }
async function startQuiz(a: Extract<Act, { t: 'quiz' }>): Promise<Say> {
  await loadBody(); const r = rng(Date.now() & 0xffffff), written = (s: string) => entryFor(s)?.title, pool = a.slugs ? topicList.filter((t) => a.slugs!.includes(t.slug)) : topicList
  const qs = from3d(pool, { regions: a.region ? [a.region] : [...new Set(pool.map((t) => t.reg))], n: a.slugs ? Math.min(5, pool.length) : 5, way: 'name', weak: mistakes(db.sessions).map((m) => m.ref), written }, r)
  if (!qs.length) return { text: 'There is nothing to ask about there yet.' }
  setQuiz({ title: a.title, qs, i: 0, as: [], t0: Date.now() }); return ask()
}
async function answer(text: string): Promise<Say> {
  const z = quiz()!, q = z.qs[z.i]!, t = text.trim().toLowerCase()
  if (/^(stop|end|quit|enough|cancel)\b/.test(t)) { const n = z.as.length; setQuiz(undefined); return n ? finish(z) : { text: 'Quiz stopped.' } }
  const skip = /^(i )?(don't|do not|dont) know|^skip|^pass$|^no idea/.test(t), k = /^[1-4a-d]$/.test(t) ? q.options['1234'.includes(t) ? +t - 1 : 'abcd'.indexOf(t)] : q.options.find((o) => o.toLowerCase() === t) ?? q.options.find((o) => t.length > 3 && (t.includes(o.toLowerCase()) || o.toLowerCase().includes(t)))
  if (!k && !skip) return { text: 'Pick one of these, or say skip.', chips: q.options.map((o) => ({ label: o, say: o })) }
  const ok = k === q.name, as = [...z.as, { ok, given: k ?? 'Skipped', skipped: skip }], e = entryFor(q.ref), next = { ...z, as, i: z.i + 1 }, line = ok ? `Right, ${low(q.name)}.` : `It is the ${low(q.name)}.`
  if (next.i >= z.qs.length) { setQuiz(undefined); const f = await finish(next); return { ...f, text: `${line}\n\n${f.text}` } }
  setQuiz(next); const n = await ask(); return { ...n, text: `${line}${e ? ` ${ok ? (e.clinic ?? e.is) : e.is}` : ''}\n\n${n.text}` }
}
async function finish(z: Quiz): Promise<Say> {
  const s = grade(newId('s'), `${z.title}, with the tutor`, 'tutor', z.qs, z.as, (Date.now() - z.t0) / 1000, Date.now()), today = iso(new Date()); let added: string | undefined
  await api.commit('session', (d) => { d.sessions.unshift(s); d.study.mastery = shift(d.study.mastery, s.items); if (!d.study.active.includes(today)) d.study.active.unshift(today); added = followUp(d.study.days, s.items.filter((x) => !x.ok).length, s.items[0]!.region, today) })
  const day = added === iso(addDays(new Date(), 1)) ? 'tomorrow' : added && new Date(`${added}T12:00`).toLocaleDateString('en-GB', { weekday: 'long' })
  return { text: `${s.correct} of ${s.total} right.${added ? ` I added what you missed to ${day}'s plan.` : s.correct === s.total ? ' Nothing to go over.' : ''}`, did: added ? 'Study plan updated' : undefined, chips: [{ label: 'See the result', href: `/practice/results/${s.id}` }, ...(added ? [{ label: 'See the plan', href: '/plan' }] : []), { label: 'Five more', say: `Quiz me on the ${regionLabel(s.items[0]!.region).toLowerCase()}` }] }
}

/** One turn of conversation: understand, act, and return what to say. */
export async function converse(text: string): Promise<Say> {
  await api.ping('tutor')
  if (quiz() && !/^(show|open|explain|peel|find) /i.test(text)) return answer(text)
  await loadBody()
  const r = await think(text, context(), env()), q = r.act?.find((a): a is Extract<Act, { t: 'quiz' }> => a.t === 'quiz')
  if (q) { const s = await startQuiz(q); return { ...s, text: `${r.text}\n\n${s.text}` } }
  let more: string | void = undefined
  for (const a of r.act ?? []) more = (await run(a)) ?? more
  if (r.did === 'near') { const s = r.act![0] as Extract<Act, { t: 'show' }>, t = topics.get(s.slugs[0]!)!, near = neighbours(t, 6); return { text: `Closest to the ${low(entryFor(t.slug)?.title ?? t.name)}: ${near.map((x) => low(entryFor(x.slug)?.title ?? x.name)).join(', ')}. The list comes from measured distances in the model.`, did: `Showing the ${low(t.name)}`, chips: [...near.slice(0, 2).map((x): Chip => ({ label: entryFor(x.slug)?.title ?? x.name, say: `Show me the ${low(x.name)}` })), ...r.chips!.slice(1)] } }
  const undo = r.act?.some((a) => a.t === 'plan') ? [{ label: 'Undo', say: '/undo-plan' }] : []
  return { ...r, text: more ? more : r.text, did: more ? undefined : r.did, chips: [...(r.chips ?? []), ...undo] }
}
