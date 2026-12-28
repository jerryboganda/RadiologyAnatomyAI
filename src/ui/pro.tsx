import { Lock } from 'lucide-solid'
import { createMemo, type JSX, type ParentProps, Show } from 'solid-js'
import { db } from '../lib/db'
import { Btn } from './kit'

/** Staff see everything; learners need the paid plan for a few advanced items. */
export const isPro = () => db.plan.tier === 'Pro' || db.role !== 'learner'
/** Who gets the short way from a page to its review. The preview reaches items through the queue only. */
export const reviews = () => !__PREVIEW__ && (db.role === 'reviewer' || db.role === 'admin')
export const ProTag = () => <Show when={!isPro()}><span class="tag"><Lock />Pro</span></Show>
/** Shows what is behind the wall, says plainly what it costs to open, and offers a free way on. */
export function ProGate(p: ParentProps<{ need?: boolean; title: string; img?: string; other: { label: string; href: string }; body?: JSX.Element }>) {
  const shut = createMemo(() => !!p.need && !isPro())
  return <Show when={shut()} fallback={p.children}><main class="page gate"><div class="wrap mid gate-in"><Show when={p.img}><img src={p.img} alt="" class="gate-i" /></Show><div class="col gap4"><h1>{p.title}</h1><p class="muted lead">{p.body ?? 'This one is part of Strata Pro. Everything you have done so far stays yours on the free plan.'}</p><div class="row wrap"><Btn kind="primary" href="/pricing">See Pro</Btn><Btn href={p.other.href}>{p.other.label}</Btn></div></div></div></main></Show>
}
