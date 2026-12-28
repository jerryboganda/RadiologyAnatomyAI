/** The cases of the preview, read from the same files the server ships and marked here with the same rules. Real builds leave this out. */
import { ApiError } from './fault'
import type { Answer, CaseDoor, CaseRow, Choice, Find, Room, Study } from './cases'
import { type FilmMeta, inside, type P2 } from './film'
import { type DB, write } from './db'
import { caseScore, nearest } from './score'
import type { ScanLabel, ScanMeta } from '../engine/scan'

type File = Omit<CaseRow, 'n' | 'at' | 'seal' | 'scan' | 'media'> & { ask: string; normal?: boolean; studies: (Omit<Study, 'media'> & { media?: string })[]; finds: (Find & { near: number; z?: [number, number] })[]; signs: { t: string; ok?: boolean }[]; dx: Choice[]; next?: Choice[]; describe?: string; words?: { t: string; any: string[] }[]; reveal: { t: string; label?: number; find?: number }[]; teach: string[]; links: { t: string; href: string }[]; sources: { text: string; url: string }[] }
/** Asked for and not made at the start, so that a build without the preview can drop all of it. */
const files = () => Object.values(import.meta.glob<File>('../../cases/pack/*.json', { eager: true, import: 'default' }))
export const rows = (): CaseRow[] => files().map((f) => ({ id: f.id, n: 1, title: f.title, region: f.region, modality: f.modality, specialty: f.specialty, level: f.level, minutes: f.minutes, pro: f.pro, age: f.age, history: f.history, scan: f.studies[0]?.scan, media: f.studies[0]?.media, at: Date.UTC(2026, 11, 29) }))
const gunzip = async (url: string) => new Uint8Array(await new Response((await fetch(url)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
const own = (scan: string) => scan.startsWith('case-'), base = (scan: string) => (own(scan) ? `/cases/scans/${scan}` : `/data/scans/${scan}`), go = new Map<string, { file: File; room: Room }>()
const about = async (id: string) => ((await (await fetch(`/api/media/${id}/meta.json`)).json()) as { meta: FilmMeta }).meta
const plain = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`

export const mockCases = (trip: (kind: 'read' | 'write', label: string) => Promise<void>): CaseDoor => {
  const at = (r: Room) => { const g = go.get(r.attempt); if (!g) throw new ApiError('This case is not here any more. Open it again from the list.', 'invalid'); return g }
  const think = async (g: { file: File; room: Room }) => {
    const f = g.file, labels: Record<string, ScanLabel[]> = {}; for (const [i, s] of f.studies.entries()) if (s.scan && own(s.scan)) labels[i] = (await (await fetch(`${base(s.scan)}/labels.json`)).json()) as ScanLabel[]
    g.room = { ...g.room, stage: 'think', think: { signs: f.signs.map((s) => s.t), dx: f.dx.map((d) => d.t), next: (f.next ?? []).map((d) => d.t), finds: f.finds.map((x) => ({ ...x, p: x.p ?? [] })), labels, write: !!f.words?.length, normal: false } }
  }
  return {
    async start(id) { await trip('read', 'case'); const file = files().find((f) => f.id === id); if (!file) throw new ApiError('There is no case at this address. It may have been withdrawn for correction.', 'invalid'); const attempt = crypto.randomUUID(), studies = await Promise.all(file.studies.map(async (s): Promise<Study> => ({ ...s, media: s.media ? { id: s.media, meta: await about(s.media) } : undefined }))), room: Room = { ...file, n: 1, attempt, stage: 'look', tries: 0, found: false, counts: true, marks: [], studies }; go.set(attempt, { file, room }); return room },
    async look(r, a) {
      await trip('write', 'case'); const g = at(r), f = g.file; let room = g.room, end = 'show' in a
      if ('none' in a) { room = { ...room, tries: room.tries + 1, found: !!f.normal, marks: [...room.marks, { study: 0, none: true, ok: !!f.normal }] }; end = true }
      else if ('mark' in a) {
        const m = a.mark, s = f.studies[m.study]!, mine = f.finds.filter((x) => x.study === m.study); let ok = false, mm: number | undefined
        if (s.scan) { const meta = (await (await fetch(`/data/scans/${s.scan}/scan.json`)).json()) as ScanMeta, lab = await gunzip(`${base(s.scan)}/lab.bin`), d = mine.map((x) => [nearest(lab, meta.dim, meta.zoom, m.v!, x.labels, 60, x.z), x.near] as const); ok = d.some(([v, n]) => v <= n); mm = Math.min(...d.map((x) => x[0])); if (!Number.isFinite(mm)) mm = undefined }
        else ok = mine.some((x) => (!x.f || (m.f! >= x.f[0] && m.f! <= x.f[1])) && (inside(x.p, [m.x!, m.y!]) || x.p.some((p: P2) => Math.hypot(p[0] - m.x!, p[1] - m.y!) <= x.near)))
        room = { ...room, tries: room.tries + 1, found: ok, marks: [...room.marks, { ...m, ok, mm: mm === undefined ? undefined : Math.round(mm) }] }; end = ok || room.tries >= 2
      }
      g.room = room; if (end) await think(g); return g.room
    },
    async decide(r, a: Answer) {
      await trip('write', 'case'); const g = at(r), f = g.file, dx = f.dx[a.dx ?? -1], next = f.next?.[a.next ?? -1]; if (!dx) throw new ApiError('Pick the diagnosis you would defend.', 'invalid', 'dx'); if (f.next?.length && !next) throw new ApiError('Pick what you would do next.', 'invalid', 'next')
      const s = caseScore({ tries: g.room.tries, found: g.room.found, signs: f.signs.map((x) => !!x.ok), picked: a.signs, right: dx.ok }), step: [number, number] = f.next?.length ? [next?.ok ? 10 : 0, 10] : [0, 0], own: [number, number] = f.next?.length ? [dx.ok ? 30 : 0, 30] : [s.think, 40], total = f.signs.length ? s.look + s.signs + own[0] + step[0] : Math.round(((s.look + own[0] + step[0]) / 80) * 100)
      write((d: DB) => { d.cases[f.id] = { at: Date.now(), score: total } }); const text = plain(a.text)
      g.room = { ...g.room, stage: 'done', done: { score: { look: [s.look, 40], signs: [s.signs, f.signs.length ? 20 : 0], dx: own, next: step, total }, answer: a, normal: !!f.normal, signs: f.signs.map((x) => ({ t: x.t, ok: !!x.ok })), dx: f.dx, next: f.next ?? [], describe: f.describe ?? '', words: (f.words ?? []).map((w) => ({ t: w.t, hit: w.any.some((x) => text.includes(plain(x))) })), reveal: f.reveal, teach: f.teach, links: f.links, sources: f.sources, cards: [] } }
      return g.room
    },
    outlines: async (r, i) => gunzip(`${base(at(r).file.studies[i]!.scan!)}/lab.bin`), about,
  }
}
