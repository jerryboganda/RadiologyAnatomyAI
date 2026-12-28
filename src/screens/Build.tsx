import { A, useSearchParams } from '@solidjs/router'
import { ChevronLeft, FileImage, Info, PersonStanding, Play, ScanLine } from 'lucide-solid'
import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { atlas } from '../engine/atlas'
import { bodyReady, type Region, regionLabel, REGIONS, topicOf } from '../lib/body'
import { db, REGION_IDS } from '../lib/db'
import { go, setContext, setTitle } from '../lib/ui'
import { quiet, regionIds, setView, useStage } from '../lib/view'
import { Btn, Glide } from '../ui/kit'

const KINDS = [{ id: '3d', t: '3D body', i: PersonStanding }, { id: 'scan', t: 'Scans', i: ScanLine }, { id: 'plate', t: 'Dissection plates', i: FileImage }] as const
export default function Build() {
  setTitle('Build a session'); setContext({ kind: 'page', title: 'Build a session' }); useStage('today')
  const [qs] = useSearchParams<{ region?: string; mode?: string }>(), given = (qs.region ?? '').split(',').filter((x): x is Region => REGION_IDS.includes(x as Region))
  const [st, set] = createStore({ regions: given.length ? given : qs.mode === 'mixed' ? [...db.study.focus] : ([] as Region[]), kinds: (qs.mode === 'mixed' ? ['3d', 'scan', 'plate'] : ['3d']) as string[], n: '12', way: 'both', t: '0' }), [err, setErr] = createSignal('')
  const flip = (r: Region) => { setErr(''); set('regions', (l) => (l.includes(r) ? l.filter((x) => x !== r) : [...l, r])) }, kind = (k: string) => { setErr(''); set('kinds', (l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k])) }
  // the body beside the form is the region picker too
  onMount(() => {
    createEffect(on(bodyReady, (ok) => { if (!ok) return; const a = atlas(), s = innerWidth < 900; setView({ peel: 2.4, systems: { genital: false } }); a.locked = s; a.setInsets(s ? { l: 0, r: 0, t: 56, b: innerHeight * 0.6 } : { l: Math.min(640, innerWidth * 0.5), r: 20, t: 70, b: 20 }); a.frame([], { yaw: 0.2, pad: 1.16 }); a.setSpin(0); a.onHover = undefined; a.onPick = (id) => { const t = id >= 0 ? topicOf(id) : undefined; if (t) flip(t.reg) } }))
    createEffect(on([() => st.regions.join(), bodyReady], ([, ok]) => { if (ok) quiet((v) => { v.xray = st.regions.length > 0; v.solid = st.regions.flatMap(regionIds) }) }))
    onCleanup(() => { if (bodyReady()) { atlas().onPick = undefined; atlas().locked = false } })
  })
  const mins = () => Math.max(1, Math.round((+st.n * (+st.t || 20)) / 60))
  const start = () => { if (!st.regions.length) { setErr('Choose at least one region.'); return } if (!st.kinds.length) { setErr('Choose at least one kind of picture.'); return } const only3d = st.kinds.length === 1 && st.kinds[0] === '3d'; go(`/practice/run?${new URLSearchParams({ mode: only3d ? '3d' : 'mixed', region: st.regions.join(), kinds: st.kinds.join(), n: st.n, way: st.way, ...(st.t !== '0' ? { t: st.t } : {}) }).toString().replace(/%2C/g, ',')}`) }
  return <main class="page today pass"><div class="today-c bld">
    <header class="row"><A href="/practice" class="icon-btn" aria-label="Back to practice" style={{ 'margin-left': '-8px' }}><ChevronLeft /></A><h1>Build a session</h1></header>
    <section class="col gap3"><h2 id="b-r">Where on the body?</h2><div class="chips lg" role="group" aria-labelledby="b-r"><For each={REGIONS}>{(r) => <button type="button" class="chip" aria-pressed={st.regions.includes(r.id)} onClick={() => flip(r.id)}>{r.label}</button>}</For></div><p class="small muted">Or tap the body itself.</p></section>
    <section class="col gap3"><h2 id="b-k">On what?</h2><div class="chips lg" role="group" aria-labelledby="b-k"><For each={KINDS}>{(k) => <button type="button" class="chip" aria-pressed={st.kinds.includes(k.id)} onClick={() => kind(k.id)}><k.i />{k.t}</button>}</For></div></section>
    <section class="bld-g"><span class="field-l">You will</span><Glide soft block label="Question type" value={st.way} onChange={(v) => set('way', v)} items={[{ value: 'find', label: 'Find it' }, { value: 'name', label: 'Name it' }, { value: 'both', label: 'Both' }]} /><span class="field-l">Questions</span><Glide soft block label="Number of questions" value={st.n} onChange={(v) => set('n', v)} items={['6', '12', '24', '40'].map((v) => ({ value: v, label: v }))} /><span class="field-l">Time for each</span><Glide soft block label="Time per question" value={st.t} onChange={(v) => set('t', v)} items={[{ value: '0', label: 'No limit' }, { value: '30', label: '30 s' }, { value: '15', label: '15 s' }]} /></section>
    <div class="col gap3"><Show when={err()}><p class="err" role="alert"><Info />{err()}</p></Show><div class="row wrap"><Btn kind="primary" onClick={start}><Play />Start</Btn><span class="small muted num" aria-live="polite">{st.regions.length ? `${st.n} questions on the ${st.regions.map((r) => regionLabel(r).toLowerCase()).join(', ')}. ${mins()} minutes or so.` : 'Nothing chosen yet.'}</span></div></div>
  </div></main>
}
