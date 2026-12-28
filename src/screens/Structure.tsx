import { A, useParams } from '@solidjs/router'
import { ChevronLeft, ListChecks, MessageCircle, PersonStanding, Search } from 'lucide-solid'
import { createEffect, createMemo, For, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { plates, loadPlates, plateSrc } from '../content/plates'
import { entryFor, partsOf } from '../content/structures'
import { atlas } from '../engine/atlas'
import { api, useQuery } from '../lib/api'
import { bodyReady, loadBody, regionLabel, slugify, SYS_LABEL, type Topic, topicOf, topics } from '../lib/body'
import { settings } from '../lib/settings'
import { askTutor, go, open, setContext, setTitle } from '../lib/ui'
import { idsOf, setView, useStage, visited } from '../lib/view'
import { Btn, Empty, Load, SkelRows } from '../ui/kit'
import { Checked, Sources } from '../ui/checked'
import { About, CardBtn, Note, OnScans, Relations } from '../ui/inspector'
import { reviews } from '../ui/pro'

function Body(p: { t: Topic }) {
  const e = () => entryFor(p.t.slug), name = () => e()?.title ?? p.t.name, parts = createMemo(() => partsOf(p.t.slug))
  setTitle(name()); setContext({ kind: 'atlas', title: name(), ref: p.t.slug })
  visited({ ref: p.t.slug, title: name(), kind: 'Structure', href: `/library/${p.t.slug}` })
  const on = createMemo(() => { const s = new Set(parts().map((x) => x.slug).concat(p.t.slug)); return plates().filter((x) => x.pins.some((q) => s.has(slugify(q.n)))) })
  void loadPlates().catch(() => {})
  return <>
    <header class="str-h"><div class="row"><A href="/library" class="icon-btn" aria-label="Back to the library" style={{ 'margin-left': '-8px' }}><ChevronLeft /></A><span class="small muted">{SYS_LABEL[p.t.sys]} of the {regionLabel(p.t.reg).toLowerCase()}</span></div><h1>{name()}</h1><Show when={settings.latin && p.t.latin && p.t.latin.toLowerCase() !== name().toLowerCase()}><span class="latin str-n">{p.t.latin}</span></Show>
      <div class="row wrap"><Btn kind="primary" onClick={() => void open(`/atlas?s=${p.t.slug}`)}><PersonStanding />Explore in 3D</Btn><CardBtn slug={p.t.slug} name={name()} /><Btn onClick={() => askTutor(`Explain the ${name().toLowerCase()}`)}><MessageCircle />Ask</Btn><Show when={reviews() && e()}>{(x) => <Btn href={`/review/text-${x().id}`}><ListChecks />Check the text</Btn>}</Show></div></header>
    <section class="str-s"><About t={p.t} full /><Show when={e()}>{(x) => <><Sources id={`text-${x().id}`} /><Checked id={`text-${x().id}`} /></>}</Show></section>
    <section class="str-s"><h2>On scans</h2><OnScans t={p.t} /></section>
    <Show when={on().length}><section class="str-s"><h2>In a real dissection</h2><div class="str-p"><For each={on()}>{(x) => <A href={`/plates/${x.id}`} onClick={(ev) => { ev.preventDefault(); void open(`/plates/${x.id}`, ev.currentTarget.querySelector('img')) }}><img src={plateSrc(x.id, 't')} alt="" loading="lazy" /><span class="small">{x.title}</span></A>}</For></div></section></Show>
    <section class="str-s"><h2>Around it</h2><Relations t={p.t} onPick={(s) => go(`/library/${s}`)} /></section>
    <section class="str-s"><Note id={p.t.slug} title={name()} /></section>
  </>
}
export default function Structure() {
  const par = useParams<{ slug: string }>(); useStage('today')
  const q = useQuery(async () => { await loadBody(); return api.read('structure', () => topics.get(par.slug) ?? topics.get(entryFor(par.slug)?.parts[0] ?? '') ?? null, null as Topic | null) }, () => par.slug)
  onMount(() => {
    // the body stands beside the text with this structure lit inside it
    createEffect(on([bodyReady, () => par.slug], ([r]) => r && untrack(() => {
      const t = topics.get(par.slug) ?? topics.get(entryFor(par.slug)?.parts[0] ?? ''); if (!t) return
      const a = atlas(), ids = partsOf(t.slug).concat(t).flatMap((x) => idsOf(x, false)), s = innerWidth < 900
      setView({ selected: [...new Set(ids)], xray: true, systems: { genital: t.sys === 'genital' } }); a.locked = s; a.setInsets(s ? { l: 0, r: 0, t: 56, b: innerHeight * 0.6 } : { l: Math.min(700, innerWidth * 0.52), r: 20, t: 80, b: 30 }); a.frame(ids, { pad: 2.6, min: 0.045 }); a.setSpin(0.16); a.onFrame = undefined; a.onHover = undefined
      a.onPick = (id) => { const n = id >= 0 ? topicOf(id)?.slug : ''; if (n && n !== par.slug) go(`/library/${n}`) }; scrollTo(0, 0)
    })))
    onCleanup(() => { if (bodyReady()) { atlas().onPick = undefined; atlas().locked = false } })
  })
  return <main class="page today pass"><div class="today-c str">
    <Load q={q} what="This structure" skeleton={<SkelRows n={5} h={44} />} empty={(d) => !d && <Empty icon={() => <Search />} title="No structure at this address" body="It may have been renamed. Search for it by name."><Btn href="/library">Open the library</Btn></Empty>}>{(d) => <Show when={d()} keyed>{(t) => <Body t={t} />}</Show>}</Load>
  </div></main>
}
