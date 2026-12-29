import { A } from '@solidjs/router'
import { BookOpen, Crosshair, EyeOff, Focus, Layers2, MessageCircle, ScanLine, X } from 'lucide-solid'
import { createEffect, createMemo, createResource, createSignal, For, type JSX, on, Show } from 'solid-js'
import { entryFor, FIELDS, partsOf } from '../content/structures'
import { atlas } from '../engine/atlas'
import { api } from '../lib/api'
import { B, boundsOf, neighbours, regionLabel, SYS_LABEL, topics, type Topic } from '../lib/body'
import { db, newId } from '../lib/db'
import { scanIndex, scanInfo, thumb } from '../lib/scans'
import { settings } from '../lib/settings'
import { askTutor, open } from '../lib/ui'
import { av, change, idsOf, noteFor, show } from '../lib/view'
import { Checked } from './checked'
import { attempt, Btn, Failed, Glide, IconBtn, SkelRows, toast } from './kit'

export const sizeOf = (t: Topic) => { const i = t.ids.find((x) => B[x]!.side !== 'l') ?? t.ids[0]!, b = boundsOf([i]), d = [b[3] - b[0], b[4] - b[1], b[5] - b[2]].sort((a, z) => z - a)[0]! * 100; return d < 3 ? `${(d * 10).toFixed(0)} mm` : `${d.toFixed(d < 20 ? 1 : 0)} cm` }
/** What can be said about any structure from the atlas data alone. Used when no entry has been written yet. */
export const factsFor = (t: Topic) => { const paired = new Set(t.ids.map((i) => B[i]!.side)).size > 1, k = SYS_LABEL[t.sys].toLowerCase(), an = /^[aeiou]/.test(k) ? 'An' : 'A'; return `${an} ${k} of the ${regionLabel(t.reg).toLowerCase()}${paired ? ', one on each side' : ''}. It measures about ${sizeOf(t)} at its longest in this model.` }

export function About(p: { t: Topic; full?: boolean }) {
  const e = createMemo(() => entryFor(p.t.slug))
  return <div class="col gap4">
    <Show when={e()} fallback={<><p>{factsFor(p.t)}</p><Show when={p.t.nerves.length || p.t.actions.length}><dl class="dl"><Show when={p.t.nerves.length}><dt>Nerve supply</dt><dd>{p.t.nerves.join(', ')}</dd></Show><Show when={p.t.actions.length}><dt>Action</dt><dd>{p.t.actions.join(', ')}</dd></Show></dl></Show><p class="note small">A written entry for this structure is still to come. These facts are read from the 3D model.</p></>}>{(x) => <>
      <p class={p.full ? 'lead' : ''}>{x().is}</p><Show when={x().about}><p class="muted">{x().about}</p></Show>
      <Show when={FIELDS.some((f) => x()[f[0]])}><dl class="dl"><For each={FIELDS}>{([k, l]) => <Show when={x()[k]}><dt>{l}</dt><dd>{x()[k] as string}</dd></Show>}</For></dl></Show>
      <Show when={x().clinic}><section class="col gap1"><h4>In the clinic</h4><p>{x().clinic}</p></section></Show><Show when={x().scan}><section class="col gap1"><h4>On a scan</h4><p>{x().scan}</p></section></Show>
    </>}</Show>
  </div>
}
export function OnScans(p: { t: Topic; onOpen?: () => void }) {
  const [idx, { refetch }] = createResource(scanIndex)
  const hits = createMemo(() => { const m = idx.state === 'ready' ? idx() : undefined; if (!m) return []; const seen = new Set<string>(); return partsOf(p.t.slug).concat(p.t).flatMap((x) => m.get(x.slug) ?? []).filter((h) => !seen.has(h.scan) && seen.add(h.scan)) })
  return <Show when={idx.state !== 'errored'} fallback={<Failed what="The scan list" error={idx.error as Error} retry={() => void refetch()} />}><Show when={idx.state === 'ready'} fallback={<SkelRows n={2} h={72} />}>
    <Show when={hits().length} fallback={<p class="muted">Not labelled on any scan yet. Small structures are often below the resolution of a CT, or were not part of the labelling.</p>}>
      <ul class="col gap3"><For each={hits()}>{(h) => <li><A href={`/scans/${h.scan}?l=${h.label}`} class="shot" onClick={(e) => { e.preventDefault(); p.onOpen?.(); void open(`/scans/${h.scan}?l=${h.label}`, e.currentTarget.querySelector('img')) }}><img src={thumb(h.scan)} alt="" width="84" height="64" loading="lazy" /><span class="col gap1 grow"><b>{scanInfo(h.scan)!.title}</b><span class="small muted">{h.whole ? `Outlined as part of the ${h.whole}` : h.ml >= 1 ? `${h.ml < 10 ? h.ml.toFixed(1) : Math.round(h.ml).toLocaleString('en-GB')} mL in this person` : 'Very small in this person'}</span></span></A></li>}</For></ul>
    </Show></Show></Show>
}
export function Relations(p: { t: Topic; onPick: (slug: string) => void }) {
  const near = createMemo(() => neighbours(p.t, 9))
  return <div class="col gap4"><Show when={p.t.path.length}><section class="col gap1"><h4>Part of</h4><p class="muted">{p.t.path.slice(-3).join(', ')}</p></section></Show>
    <section class="col gap1"><h4>Closest neighbours</h4><ul><For each={near()}>{(n) => <li><button type="button" class="lrow" onClick={() => p.onPick(n.slug)} onPointerEnter={() => atlas().hover(idsOf(n, false)[0] ?? -1)} onPointerLeave={() => atlas().hover(-1)}><span class="grow">{n.name}</span><span class="small faint">{SYS_LABEL[n.sys]}</span></button></li>}</For></ul></section></div>
}
export function Note(p: { id: string; title: string }) {
  const [text, setText] = createSignal(''), [busy, setBusy] = createSignal(false)
  createEffect(on(() => p.id, () => setText(noteFor(p.id)?.text ?? '')))
  const dirty = () => text().trim() !== (noteFor(p.id)?.text ?? '')
  const save = async () => { setBusy(true); const v = text().trim(); await attempt(() => api.commit('note', (d) => { const k = d.notes.findIndex((n) => n.ref === p.id); if (!v) { if (k >= 0) d.notes.splice(k, 1) } else if (k >= 0) Object.assign(d.notes[k]!, { text: v, at: Date.now() }); else d.notes.unshift({ id: newId('n'), ref: p.id, title: p.title, text: v, at: Date.now() }) })); setBusy(false) }
  return <div class="col"><label class="field-l" for={`note-${p.id}`}>Your note</label><textarea id={`note-${p.id}`} class="input" rows="3" placeholder="A mnemonic, a question, a ward memory" value={text()} onInput={(e) => setText(e.currentTarget.value)} /><Show when={dirty()}><div class="row"><Btn sm kind="primary" busy={busy()} onClick={save}>Save note</Btn><Btn sm kind="plain" onClick={() => setText(noteFor(p.id)?.text ?? '')}>Discard</Btn></div></Show></div>
}
export function CardBtn(p: { slug: string; name: string; sm?: boolean }) {
  const has = () => db.cards.some((c) => c.kind === 'structure' && c.ref === p.slug)
  const flip = () => { const t = topics.get(p.slug)!, old = db.cards.find((c) => c.kind === 'structure' && c.ref === p.slug), copy = old && { ...old }, id = copy?.id ?? newId('c')
    void attempt(() => api.optimistic('card', (d) => { if (copy) d.cards = d.cards.filter((c) => c.id !== id); else d.cards.push({ id, kind: 'structure', ref: p.slug, front: `Name this ${SYS_LABEL[t.sys].toLowerCase()}`, back: t.name, region: t.reg, added: Date.now() }) }, (d) => { if (copy) d.cards.push(copy); else d.cards = d.cards.filter((c) => c.id !== id) }))
    if (copy) toast(`${p.name} left your cards`, { act: 'Undo', on: () => void attempt(() => api.commit('card', (d) => { if (!d.cards.some((c) => c.id === id)) d.cards.push(copy) })) }) }
  return <Btn sm={p.sm} aria-pressed={has()} onClick={flip}><Layers2 />{has() ? 'In your cards' : 'Add to cards'}</Btn>
}

export function Inspector(p: { onClose: () => void; extra?: JSX.Element }) {
  const [tab, setTab] = createSignal<'about' | 'near' | 'scan'>('about')
  const sel = createMemo(() => [...new Set(av.selected.map((i) => B[i]!.slug))]), t = createMemo(() => topics.get(sel()[0] ?? ''))
  const title = () => entryFor(t()!.slug)?.title ?? t()!.name
  const side = () => { const s = new Set(av.selected.map((i) => B[i]!.side)); return s.has('l') && s.has('r') ? 'both' : s.has('l') ? 'l' : s.has('r') ? 'r' : '' }
  const pick = (v: string) => change((a) => { const all = sel().flatMap((s) => topics.get(s)!.ids); a.selected = v === 'both' ? all : all.filter((i) => B[i]!.side === v || !B[i]!.side) })
  const iso = () => av.isolate.length > 0
  return <Show when={t()}>{(x) => <aside class="insp panel" aria-label="Selected structure">
    <Show when={sel().length < 2} fallback={<><div class="insp-h"><div class="grow"><h2>{sel().length} structures</h2></div><IconBtn label="Close" onClick={p.onClose}><X /></IconBtn></div><div class="insp-b"><ul><For each={sel()}>{(s) => <li><button type="button" class="lrow" onClick={() => show([s])}><span class="grow">{topics.get(s)!.name}</span></button></li>}</For></ul><div class="row wrap" style={{ 'margin-top': '12px' }}><Btn sm onClick={() => change((v) => { v.isolate = iso() ? [] : [...v.selected] })}><Focus />{iso() ? 'Show the rest' : 'Isolate'}</Btn><Btn sm onClick={() => change((v) => { v.hidden = [...new Set([...v.hidden, ...v.selected])]; v.selected = [] })}><EyeOff />Hide</Btn></div></div></>}>
      <div class="insp-h"><div class="grow col gap1"><h2>{title()}</h2><Show when={settings.latin && x().latin && x().latin.toLowerCase() !== x().name.toLowerCase()}><span class="latin">{x().latin}</span></Show><span class="small muted">{SYS_LABEL[x().sys]} of the {regionLabel(x().reg).toLowerCase()}</span></div><IconBtn label="Close" onClick={p.onClose}><X /></IconBtn></div>
      <Show when={side()}><div class="insp-s"><Glide soft block label="Side" value={side() as 'r' | 'l' | 'both'} onChange={pick} items={[{ value: 'r', label: 'Right' }, { value: 'l', label: 'Left' }, { value: 'both', label: 'Both' }]} /></div></Show>
      <div class="insp-a"><Btn sm aria-pressed={iso()} onClick={() => { change((v) => { v.isolate = iso() ? [] : partsOf(x().slug).flatMap((q) => idsOf(q)).filter((i) => side() === 'both' || !B[i]!.side || B[i]!.side === side()) }); if (iso()) atlas().frame([...av.isolate], { pad: 1.5 }) }}><Focus />{iso() ? 'Show the rest' : 'Isolate'}</Btn><Btn sm onClick={() => change((v) => { v.hidden = [...new Set([...v.hidden, ...v.selected])]; v.selected = [] })}><EyeOff />Hide</Btn><Btn sm onClick={() => atlas().frame([...av.selected], { pad: 1.6 })}><Crosshair />Centre</Btn><CardBtn sm slug={x().slug} name={title()} /><Btn sm onClick={() => askTutor(`What should I know about the ${title().toLowerCase()}?`)}><MessageCircle />Ask</Btn></div>
      <div class="insp-t"><Glide block soft label="Details" value={tab()} onChange={setTab} items={[{ value: 'about', label: 'About' }, { value: 'near', label: 'Relations' }, { value: 'scan', label: 'On scans', icon: () => <ScanLine /> }]} /></div>
      <div class="insp-b" data-tab={tab()}><Show when={tab() === 'about'}><About t={x()} /><Show when={entryFor(x().slug)}>{(e) => <div style={{ 'margin-top': '16px' }}><Checked id={`text-${e().id}`} title={title()} /></div>}</Show><div style={{ 'margin-top': '20px' }}><Note id={x().slug} title={x().name} /></div></Show><Show when={tab() === 'near'}><Relations t={x()} onPick={(s) => show([s])} /></Show><Show when={tab() === 'scan'}><OnScans t={x()} /></Show><Btn wide href={`/library/${x().slug}`} class="insp-o"><BookOpen />Open the full page</Btn></div>
    </Show>{p.extra}
  </aside>}</Show>
}
