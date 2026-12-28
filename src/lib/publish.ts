/** What reviewers publish reaches learners: landmark sets replace a plate's pins, approved wording replaces the entry text. The live app gets both from the server. */
import { createEffect, createRoot } from 'solid-js'
import { setFixed } from '../content/plates'
import { setPatches } from '../content/structures'
import { db } from './db'

if (__PREVIEW__) createRoot(() => createEffect(() => {
  const pins: Record<string, { n: string; x: number; y: number }[]> = {}, text: Record<string, Record<string, string>> = {}
  for (const r of db.reviews) if (r.status === 'published') { if (r.type === 'plate' && r.pins?.length) pins[r.ref] = r.pins.map((p) => ({ ...p })); if (r.type === 'text' && r.text) text[r.ref] = { ...r.text } }
  setFixed(pins); setPatches(text)
}))
