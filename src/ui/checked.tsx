import { BadgeCheck, CircleDashed, ExternalLink, ScanEye } from 'lucide-solid'
import { For, Show } from 'solid-js'
import { type Cite, type Seal, sealOf, sourcesOf } from '../lib/checked'
import { ReportLink } from './report'

const day = (t: number | string) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
/** Says who checked an item, in words. An AI reading is never shown as a doctor's. */
export const Stamp = (p: { seal?: Seal; none?: string }) => <Show when={!__PREVIEW__}><p class="chk small muted"><Show when={p.seal} fallback={<><CircleDashed /><span>{p.none ?? 'Not checked yet'}</span></>}>{(s) => <Show when={s().by === 'radiologist'} fallback={<><ScanEye /><span>Reviewed by AI ({s().name}) on {day(s().at)}, not by a radiologist</span></>}><BadgeCheck class="ok" /><span>Checked by a radiologist: {s().name}, {day(s().at)}</span></Show>}</Show></p></Show>
export const Checked = (p: { id: string; none?: string; title?: string; /** the screen has its own way to report */ quiet?: boolean }) => <Show when={!p.quiet && !__PREVIEW__} fallback={<Stamp seal={sealOf(p.id)} none={p.none} />}><div class="col gap1"><Stamp seal={sealOf(p.id)} none={p.none} /><ReportLink id={p.id} title={p.title} /></div></Show>
export const Cites = (p: { list: Cite[] }) => <Show when={!__PREVIEW__ && p.list.length}><section class="col gap1 src"><h4>Sources</h4><ul class="col gap1 small"><For each={p.list}>{(c) => <li><Show when={c.url} fallback={c.text}><a class="link" href={c.url} target="_blank" rel="noreferrer">{c.text}<ExternalLink /></a></Show></li>}</For></ul></section></Show>
export const Sources = (p: { id: string }) => <Cites list={sourcesOf(p.id)} />
