import { A } from '@solidjs/router'
import { Activity, Check } from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { AREAS, type Area, type Lesson, LESSONS } from '../content/lessons'
import { MODELS } from '../content/models'
import { said, titled } from '../content/words'
import { api, useQuery } from '../lib/api'
import { db } from '../lib/db'
import { restoreScroll, setContext, setTitle } from '../lib/ui'
import { Btn, Empty, Glide, Load, SkelRows } from '../ui/kit'
import { ProTag } from '../ui/pro'
import { Spark } from '../ui/spark'

export default function Physiology() {
  setTitle('Physiology'); setContext({ kind: 'page', title: 'Physiology lessons' })
  const [area, setArea] = createSignal<'all' | Area>('all')
  const q = useQuery(() => api.read('physiology', () => LESSONS, [] as Lesson[]))
  const groups = createMemo(() => AREAS.filter((a) => area() === 'all' || a === area()).map((a) => ({ a, l: (q.data() ?? []).filter((x) => x.area === a) })))
  const steps = (id: string) => MODELS[id]!.steps.length, done = (id: string) => db.physio[id]?.done.length ?? 0
  onMount(() => requestAnimationFrame(restoreScroll))
  return <main class="page"><div class="wrap mid">
    <header class="head"><h1>Physiology</h1><p>Every curve is worked out while you move the controls. Change one thing and see what the body does about it.</p></header>
    <Glide scroll label="Area" value={area()} onChange={setArea} items={[{ value: 'all', label: 'All' }, ...AREAS.map((a) => ({ value: a, label: a }))]} />
    <Load q={q} what="The lessons" skeleton={<div style={{ 'margin-top': '28px' }}><SkelRows n={6} h={72} /></div>} empty={(d) => !d.length && <Empty icon={() => <Activity />} title="No lessons yet" body="Lessons appear here once they are published."><Btn href="/learn">Back to Learn</Btn></Empty>}>{() => <For each={groups()}>{(g) => <section class="phy"><h2>{g.a}</h2><ul class="phy-l"><For each={g.l}>{(l) => <li><A href={`/physiology/${l.id}`} class="phy-i"><Spark id={l.id} /><span class="grow col gap1"><b>{titled(l.id)}</b><span class="small muted">{said(l.id, 'about', l.about)}</span></span><Show when={l.pro}><ProTag /></Show><span class="small faint num phy-n"><Show when={done(l.id) >= steps(l.id)} fallback={done(l.id) ? `${done(l.id)} of ${steps(l.id)}` : `${l.minutes} min`}><span class="tag good"><Check />Done</span></Show></span></A></li>}</For></ul></section>}</For>}</Load>
  </div></main>
}
