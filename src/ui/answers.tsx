/** Answers with their reasons, and where pictures come from. Cases and exams show both the same way. */
import { Check, ExternalLink, X } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { Choice, Study } from '../lib/cases'

export type Shown = Pick<Choice, 't' | 'ok' | 'why' | 'for' | 'against' | 'keep'>
function Reasons(p: { c: Shown }) { return <><p class="small muted">{p.c.why}</p><Show when={p.c.for?.length || p.c.against?.length}><ul class="case-y small"><For each={p.c.for}>{(t) => <li><Check />{t}</li>}</For><For each={p.c.against}>{(t) => <li class="no"><X />{t}</li>}</For></ul></Show></> }
export const Choices = (p: { l: Shown[]; mine?: number | null; also?: number[] }) => <ul class="case-o"><For each={p.l}>{(o, i) => <li classList={{ ok: o.ok, bad: !o.ok && p.mine === i() }}><b class="row">{o.ok ? <Check /> : p.mine === i() ? <X /> : null}{o.t}</b><Reasons c={o} /><Show when={o.keep && !o.ok}><p class="small faint">{p.also?.includes(i()) ? 'You kept this in mind, and it belongs on the list.' : 'This one belongs on the list too.'}</p></Show></li>}</For></ul>
export const Points = (p: { l: { t: string; hit: boolean }[]; yes: string; no: string }) => <ul class="case-y small"><For each={p.l}>{(w) => <li class={w.hit ? '' : 'no'}>{w.hit ? <Check /> : <X />}{w.t}<span class="vh">{w.hit ? p.yes : p.no}</span></li>}</For></ul>
export const PictureCredits = (p: { studies: Study[] }) => { const l = () => p.studies.flatMap((s) => (s.media?.source ? [{ t: s.title, ...s.media.source }] : [])); return <Show when={l().length}><section class="col gap1 src"><h4>Pictures</h4><ul class="col gap1 small"><For each={l()}>{(f) => <li>{f.t}: {f.author}, <Show when={f.url} fallback={f.licence}><a class="link" href={f.url} target="_blank" rel="noreferrer">{f.licence}<ExternalLink /></a></Show><Show when={f.note}>. {f.note}</Show></li>}</For></ul></section></Show> }
export const SURE = [{ value: '1', label: 'A guess' }, { value: '2', label: 'Fairly sure' }, { value: '3', label: 'Certain' }]
