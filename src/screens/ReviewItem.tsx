import { A, useParams } from '@solidjs/router'
import { CheckCheck, ChevronLeft, CircleAlert, Eye, ListChecks, MapPin, MessageSquare, RotateCw, Search, Undo2 } from 'lucide-solid'
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js'
import { loadPlates, plates } from '../content/plates'
import { api, useQuery } from '../lib/api'
import { loadBody } from '../lib/body'
import { clash, setClash } from '../lib/checked'
import { db, type DB, newId, type ReviewItem as Item } from '../lib/db'
import type { Version } from '../lib/live'
import { go, setContext, setTitle } from '../lib/ui'
import { ago, attempt, Avatar, Btn, Dialog, Empty, Field, Glide, IconBtn, Load, Skel, toast } from '../ui/kit'
import { useLabels, usePlate, useText } from '../ui/reviewkit'
import { KIND, Status } from './Review'

const find = (d: DB, id: string) => d.reviews.find((r) => r.id === id)!
export default function ReviewItem() {
  const par = useParams<{ id: string }>(), [round, setRound] = createSignal(0)
  void loadBody().catch(() => {})
  const q = useQuery(async () => { await loadPlates(); return api.read('review', (d) => d.reviews.find((r) => r.id === par.id) ?? null, null as Item | null, par.id) }, () => par.id)
  return <Load page q={q} what="This item" skeleton={<main class="scanv"><header class="scanv-h"><Skel h={24} w="240px" /></header><div class="run-w" role="status"><span class="spin" />Getting the submission</div></main>} empty={(d) => !d && <main class="page"><div class="wrap narrow"><Empty icon={() => <Search />} title="No item at this address" body="It may have been withdrawn by its author."><Btn href="/review">Back to the queue</Btn></Empty></div></main>}>{(d) => <Show when={d() && `${d()!.id} ${round()}`} keyed><Body r={d()!} again={() => setRound(round() + 1)} /></Show>}</Load>
}
function Body(p: { r: Item; again: () => void }) {
  const r = p.r, author = __PREVIEW__ ? r.by : 'the team', small = innerWidth < 900; setTitle(r.title); setContext({ kind: 'page', title: r.title })
  const w = r.type === 'plate' ? usePlate(r, plates().find((x) => x.id === r.ref)!) : r.type === 'labels' ? useLabels(r) : useText(r)
  const [tab, setTab] = createSignal<'work' | 'talk' | 'past'>(r.status === 'changes' ? 'talk' : 'work'), [list, setList] = createSignal(!small), [busy, setBusy] = createSignal(''), [ask, setAsk] = createSignal(false), [why, setWhy] = createSignal(''), [werr, setWerr] = createSignal(''), [stuck, setStuck] = createSignal(false), [say, setSay] = createSignal(''), [pin, setPin] = createSignal(r.type === 'labels')
  const next = createMemo(() => db.reviews.filter((x) => x.status === 'waiting' && x.id !== r.id).sort((a, b) => +(b.priority === 'high') - +(a.priority === 'high') || a.at - b.at)[0])
  /** Every decision is one write: the state, the history line and the audit entry, or none of them. */
  const decide = async (k: string, status: Item['status'], text: string, more?: (x: Item) => void) => {
    if (busy()) return false; setBusy(k); const was = r.status, by = db.me.name, at = Date.now(), log = newId('au')
    const ok = await attempt(() => api.commit('decide', (d) => { const x = find(d, r.id); x.status = status; x.at = at; x.history.push({ by, at, text }); more?.(x); d.audit.unshift({ id: log, at, who: by, action: text, target: r.title }) }), false)
    setBusy(''); if (ok) undo = () => void attempt(() => api.commit('decide', (d) => { const x = find(d, r.id); x.status = was; x.history.push({ by, at: Date.now(), text: 'Decision undone' }); d.audit.unshift({ id: newId('au'), at: Date.now(), who: by, action: 'Undid a decision', target: r.title }) }))
    return ok
  }
  const [old, setOld] = createSignal<Version[]>(), other = () => clash()[r.id], solve = () => setClash((c) => ({ ...c, [r.id]: undefined }))
  const shelf = () => void api.versions(r.id).then(setOld, () => setOld([])); if (!__PREVIEW__) shelf()
  /** Their work is fetched first either way: to show it, or to save this version on top of it. What was written here is already on the shelf. */
  const settle = async (k: 'mine' | 'theirs') => { if (busy()) return; setBusy(k); if (await attempt(() => api.read('review', () => true, true, r.id), false)) { if (k === 'mine') { solve(); w.retry() } else { w.drop(); solve(); p.again() } } setBusy('') }
  const restore = async (v: Version) => { setBusy(v.id); w.drop(); if (await attempt(() => api.commit('review', (d) => { const x = find(d, r.id); if (v.work.pins) x.pins = v.work.pins; if (v.work.text) x.text = v.work.text; if (v.work.checks) x.checks = v.work.checks; if (v.work.cites) x.cites = v.work.cites }), false)) { toast('That version is back.'); p.again() } setBusy('') }
  let undo = () => {}
  const approve = async () => { if (w.blocks().length) { setStuck(true); return } await decide('ok', 'approved', 'Approved') }
  const publish = async () => { if (w.blocks().length) { setStuck(true); return } if (await decide('pub', 'published', 'Published', (x) => { if ((x.type === 'text' || x.type === 'lesson') && x.text && x.checks) for (const k of Object.keys(x.text)) if (x.checks[k] === false) delete x.text[k] })) toast(!__PREVIEW__ && r.type === 'labels' ? 'Published. This outline now counts as checked.' : 'Published. Learners see it from now on.', { act: 'Undo', on: () => undo() }) }
  const back = async () => { const t = why().trim(); if (t.length < 10) { setWerr('Say what needs to change, in a sentence or two.'); document.getElementById('rv-w')?.focus(); return } if (await decide('back', 'changes', 'Requested changes', (x) => { x.comments.push({ by: db.me.name, at: Date.now(), text: t }) })) { setAsk(false); toast(__PREVIEW__ ? `${r.title} went back to ${r.by}.` : `${r.title} is marked for changes.`, { act: 'Undo', on: () => undo() }); go('/review') } }
  const talk = async (e: Event) => { e.preventDefault(); const t = say().trim(); if (!t || busy()) return; setBusy('say'); const at = pin() ? w.place?.() : undefined; if (await attempt(() => api.commit('comment', (d) => { find(d, r.id).comments.push({ by: db.me.name, at: Date.now(), text: t, ...(at ? { vox: at.vox, where: at.text } : {}) }) }), false)) setSay(''); setBusy('') }
  const seen = () => (r.type === 'plate' ? `/plates/${r.ref}` : r.type === 'labels' ? `/scans/${r.ref}?l=${r.label}` : r.type === 'lesson' ? `/physiology/${r.ref}` : `/library/${r.ref}`)
  return <main class="scanv rv" classList={{ list: list(), txtv: r.type === 'text' || r.type === 'lesson' }}>
    <header class="scanv-h"><A href={r.status === 'published' ? '/review/published' : '/review'} class="icon-btn" aria-label="Back to the list"><ChevronLeft /></A><div class="grow col" style={{ gap: 0 }}><h1 class="trunc">{r.title}</h1><span class="small muted trunc">{KIND[r.type]} from {r.by}</span></div>
      <span class="small rv-s" role="status"><Show when={w.state() === 'failed'} fallback={<span class="faint">{w.state() === 'saving' ? 'Saving' : w.state() === 'saved' ? 'Saved' : ''}</span>}><button type="button" class="link" onClick={w.retry}><RotateCw />Not saved. Try again</button></Show></span><Status s={r.status} />
      <Show when={small}><IconBtn label="Details" on={list()} onClick={() => setList(!list())}><ListChecks /></IconBtn></Show>
      <Show when={!small}><Actions /></Show></header>
    <section class="scanv-m"><div class="scanv-c" style={{ 'view-transition-name': 'hero' }}>{w.stage()}</div><footer class="scanv-f"><div class="row tools-in grow">{w.tools()}</div><Show when={small}><div class="row rv-a"><Actions /></div></Show></footer></section>
    <aside class="scanv-l" aria-label="Review" inert={!list()}><div class="rv-t"><Glide soft block label="Panel" value={tab()} onChange={setTab} items={[{ value: 'work', label: w.tab }, { value: 'talk', label: 'Comments', count: r.comments.length || undefined }, { value: 'past', label: 'History' }]} /></div>
      <div class="rv-b"><Switch>
        <Match when={tab() === 'work'}>{w.panel()}<Show when={w.hints().length}><For each={w.hints()}>{(h) => <p class="note small"><CircleAlert />{h}</p>}</For></Show></Match>
        <Match when={tab() === 'talk'}><Show when={r.comments.length} fallback={<div class="state"><MessageSquare /><h3>No comments yet</h3><p class="muted">Leave a note for {author}{r.type === 'labels' ? ', tied to the slice you are looking at' : ''}.</p></div>}><ul class="cm"><For each={r.comments}>{(c) => <li><Avatar name={c.by} size={28} /><div class="grow col gap1"><span class="small"><b>{c.by}</b> <span class="faint">{ago(c.at)}</span></span><p>{c.text}</p><Show when={c.vox}><button type="button" class="chip" onClick={() => w.jump?.(c.vox!)}><MapPin />{c.where}</button></Show></div></li>}</For></ul></Show></Match>
        <Match when={tab() === 'past'}><ol class="hs"><For each={[...r.history].reverse()}>{(h) => <li><b>{h.text}</b><span class="small muted">{h.by}, {ago(h.at)}</span></li>}</For></ol><Show when={old()?.length}><section class="col gap2 rv-o"><h3>Earlier work</h3><p class="small muted">Nothing is thrown away. Putting one back keeps what is here now on this list.</p><ul class="col gap1"><For each={old()}>{(v) => <li class="row"><span class="grow col" style={{ gap: '1px' }}><b>{v.aside ? 'Set aside' : `Version ${v.ver}`}</b><span class="small muted">{v.by}, {ago(v.at)}</span></span><Btn sm busy={busy() === v.id} onClick={() => void restore(v)}>Put it back</Btn></li>}</For></ul></section></Show></Match></Switch></div>
      <Show when={tab() === 'talk'}><form class="rv-c" onSubmit={talk}><textarea class="input" rows="2" aria-label="Comment" placeholder={`A note for ${author}`} value={say()} onInput={(e) => setSay(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void talk(e) }} /><div class="row"><Show when={r.type === 'labels'}><label class="check small"><input type="checkbox" checked={pin()} onChange={(e) => setPin(e.currentTarget.checked)} /><span>Tie it to this slice</span></label></Show><Btn sm type="submit" class="end" kind="primary" disabled={!say().trim()} busy={busy() === 'say'}>Comment</Btn></div></form></Show>
      <Show when={r.status === 'approved' || r.status === 'published'}><div class="scan-foot"><Show when={r.status === 'published'} fallback={<p class="small">Approved. Publish it when you are ready.</p>}><Btn sm wide href={seen()}><Eye />See it as a learner</Btn></Show><Show when={next()}>{(n) => <Btn sm kind="plain" wide href={`/review/${n().id}`}>Next: {n().title}</Btn>}</Show></div></Show></aside>
    <Dialog open={!!other()} onClose={() => void settle('theirs')} title="Somebody else changed this" footer={<><Btn busy={busy() === 'mine'} onClick={() => void settle('mine')}>Keep mine</Btn><Btn kind="primary" busy={busy() === 'theirs'} onClick={() => void settle('theirs')}>See their work</Btn></>}><p>{other()?.by} saved a change while you had this open. Your version is safe under History, and nothing of theirs was replaced.</p></Dialog>
    <Dialog open={ask()} onClose={() => setAsk(false)} title="Ask for changes" footer={<><Btn onClick={() => setAsk(false)}>Cancel</Btn><Btn kind="primary" busy={busy() === 'back'} onClick={back}>Send back</Btn></>}><Field id="rv-w" label={__PREVIEW__ ? `What should ${r.by} change?` : 'What needs to change?'} error={werr()} hint={__PREVIEW__ ? 'They see this with the item.' : 'Every reviewer sees this with the item.'}><textarea id="rv-w" class="input" rows="4" value={why()} aria-invalid={!!werr()} onInput={(e) => { setWhy(e.currentTarget.value); setWerr('') }} /></Field></Dialog>
    <Dialog open={stuck()} onClose={() => setStuck(false)} title="Not ready yet" footer={<><Btn onClick={() => { setStuck(false); setWhy(w.blocks().join(' ')); setAsk(true) }}>Ask for changes instead</Btn><Btn kind="primary" onClick={() => { setStuck(false); setTab('work'); setList(true) }}>Fix it here</Btn></>}><ul class="col gap3"><For each={w.blocks()}>{(b) => <li class="row top"><CircleAlert class="warn-t rv-w" /><span>{b}</span></li>}</For></ul></Dialog>
  </main>
  function Actions() {
    return <Switch><Match when={r.status === 'published'}><Btn sm={small} busy={busy() === 'down'} onClick={async () => { if (await decide('down', 'waiting', 'Took it down')) toast(!__PREVIEW__ && r.type === 'labels' ? 'This outline counts as unchecked again.' : 'Learners no longer see this version.', { act: 'Undo', on: () => undo() }) }}><Undo2 />Take down</Btn></Match>
      <Match when={r.status === 'approved'}><Btn sm={small} kind="plain" onClick={() => void decide('re', 'waiting', 'Reopened')}>Reopen</Btn><Btn sm={small} kind="primary" busy={busy() === 'pub'} onClick={publish}>Publish</Btn></Match>
      <Match when={true}><Btn sm={small} onClick={() => { setWhy(''); setWerr(''); setAsk(true) }}>Ask for changes</Btn><Btn sm={small} kind="primary" busy={busy() === 'ok'} onClick={approve}><CheckCheck />Approve</Btn></Match></Switch>
  }
}
