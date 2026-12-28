import { describe, expect, it } from 'vitest'
import { type Change, changesOf, put, rowsOf, type Saved, stack } from '../src/lib/changes'
import { blank } from '../src/lib/db'
import { streak } from '../src/lib/plan'
import { type Assignment, type DB, type Klass, REGION_IDS, type ReviewItem, type Student, type User } from '../src/lib/shapes'

const card = (id: string, added: number) => ({ id, kind: 'structure' as const, ref: id, front: 'f', back: 'b', region: 'thorax' as const, added })
const base = (): DB => { const d = blank(); d.cards = [card('a', 1), card('b', 2)]; d.physio = { heart: { done: [0] } }; return d }

describe('what the server is asked to save', () => {
  it('lists only what an action changed and leaves the original alone', () => {
    const d = base(), before = structuredClone(d), c = changesOf(d, (x) => { x.cards.push(card('c', 3)); x.cards.splice(0, 1); x.study.minutes = 45; x.physio.heart!.done.push(1) })
    expect(d).toEqual(before)
    expect(c.send).toEqual([{ t: 'study', id: '', v: { minutes: 45 } }, { t: 'cards', id: 'c', v: card('c', 3) }, { t: 'cards', id: 'a', v: null }, { t: 'physio', id: 'heart', v: { done: [0, 1] } }].sort((a, b) => order(c.send, a) - order(c.send, b)))
  })
  it('says nothing when nothing changed, and keeps device settings at home', () => {
    expect(changesOf(base(), (x) => { x.study.minutes = 30 })).toEqual({ send: [], here: {} })
    expect(changesOf(base(), (x) => { x.tipsSeen.push('peel') })).toEqual({ send: [], here: { tipsSeen: ['peel'] } })
  })
  it('refuses parts that have no server yet instead of pretending', () => { for (const f of [(x: DB) => { x.plan.tier = 'Pro' }, (x: DB) => { x.payments.push({} as never) }, (x: DB) => { x.uploads.push({} as never) }]) expect(() => changesOf(base(), f)).toThrow('not connected yet') })
  it('gives the same store when applied, once or twice', () => {
    const f = (x: DB) => { x.cards.push(card('c', 3)); x.cards[0]!.back = 'new'; x.prefs.weekly = false }, want = base(); f(want)
    const got = base(), { send } = changesOf(base(), f); put(got, send); expect(got).toEqual(want); put(got, send); expect(got).toEqual(want)
  })
  it('puts records from the server in the order screens expect', () => {
    const s = { own: { sessions: { x: { id: 'x', at: 1 }, y: { id: 'y', at: 2 } }, cards: { b: card('b', 2), a: card('a', 1) } } } as unknown as Saved
    expect(rowsOf(s, 'sessions').map((r) => r.id)).toEqual(['y', 'x']); expect(rowsOf(s, 'cards').map((r) => r.id)).toEqual(['a', 'b']); expect(rowsOf(s, 'notes')).toEqual([])
  })
  it('keeps one entry per record while waiting, joining separate settings', () => {
    const q = new Map<string, Change>(); stack(q, [{ t: 'prefs', id: '', v: { weekly: false } }, { t: 'cards', id: 'a', v: card('a', 1) }]); stack(q, [{ t: 'prefs', id: '', v: { reminders: false } }, { t: 'cards', id: 'a', v: null }])
    expect([...q.values()]).toEqual([{ t: 'prefs', id: '', v: { weekly: false, reminders: false } }, { t: 'cards', id: 'a', v: null }])
  })
})
const order = (l: Change[], c: Change) => l.findIndex((x) => x.t === c.t && x.id === c.id)

describe('classes', () => {
  const pupil = (id: string): Student => ({ id, name: 'N', email: `${id}@example.edu`, mastery: Object.fromEntries(REGION_IDS.map((r) => [r, 0])) as Student['mastery'], last: 0, streak: 0 })
  const work = (id: string, o: Partial<Assignment> = {}): Assignment => ({ id, title: 'Neck', mode: '3d', regions: ['neck'], count: 5, due: '2027-01-04', status: 'open', results: {}, ...o })
  const school = () => { const d = blank(); d.classes = [{ id: 'k1', name: 'One', term: 'T', code: 'KTR-482', students: [pupil('me'), pupil('s2')], assignments: [work('a1')] }]; d.notices = [{ id: 'n1', at: 1, title: 't', body: 'b', href: '/', read: false }]; return d }
  const sent = (f: (d: DB) => void) => changesOf(school(), f).send, own = { title: 'Neck', mode: '3d', regions: ['neck'], count: 5, due: '2027-01-04', status: 'open' }
  it('sends each step of a teacher as its own small change', () => {
    expect(sent((d) => { d.classes.push({ id: 'k2', name: 'Two', term: 'T', code: 'BQN-730', students: [], assignments: [] }) })).toEqual([{ t: 'class', id: 'k2', v: { name: 'Two', term: 'T', code: 'BQN-730' } }])
    expect(sent((d) => { const k = d.classes[0]!; k.students.push(pupil('s3')); k.students = k.students.filter((s) => s.id !== 's2') })).toEqual([{ t: 'student', id: 'k1/s3', v: { name: 'N', email: 's3@example.edu' } }, { t: 'student', id: 'k1/s2', v: null }])
    expect(sent((d) => { d.classes[0]!.assignments[0]!.status = 'closed'; d.classes[0]!.assignments.push(work('a2', { mode: 'scan', ref: 'thorax', status: 'draft' })) })).toEqual([{ t: 'task', id: 'k1/a1', v: { ...own, status: 'closed' } }, { t: 'task', id: 'k1/a2', v: { ...own, mode: 'scan', ref: 'thorax', status: 'draft' } }])
    expect(sent((d) => { d.classes[0]!.assignments = [] })).toEqual([{ t: 'task', id: 'k1/a1', v: null }]); expect(sent((d) => { d.classes = [] })).toEqual([{ t: 'class', id: 'k1', v: null }])
  })
  it('brings a deleted class back with one step, because the server kept what was in it', () => { const d = school(), k = structuredClone(d.classes[0]!) as Klass; d.classes = []; expect(changesOf(d, (x) => { x.classes.push(k) }).send).toEqual([{ t: 'class', id: 'k1', v: { name: 'One', term: 'T', code: 'KTR-482' } }]) })
  it('hands a result in after the session it belongs to', () => {
    const s = { id: 's9', at: 77, mode: '3d', title: 'x', total: 2, correct: 1, seconds: 9, items: [] }, l = sent((d) => { d.classes[0]!.assignments[0]!.results.me = { score: 20, at: 77 }; d.sessions.unshift(s) })
    expect(l).toEqual([{ t: 'sessions', id: 's9', v: s }, { t: 'handin', id: 'k1/a1', v: { session: 's9', score: 20 } }]); expect(() => sent((d) => { d.classes[0]!.assignments[0]!.results.me = { score: 20, at: 78 } })).toThrow('not connected yet')
  })
  it('lets a notice be read but never written here', () => {
    expect(sent((d) => { d.notices[0]!.read = true })).toEqual([{ t: 'notice', id: 'n1', v: { read: true } }]); expect(() => sent((d) => { d.notices.push({ ...d.notices[0]!, id: 'n2' }) })).toThrow('not connected yet')
    const d = school(); put(d, [{ t: 'notice', id: 'n1', v: { read: true } }, { t: 'notice', id: 'gone', v: { read: true } }, { t: 'class', id: 'k1', v: null }]); expect(d.notices[0]!.read).toBe(true); expect(d.classes).toHaveLength(1)
  })
})

describe('days in a row', () => {
  const mon = new Date(2026, 11, 28, 9)
  it('counts back from today, or from yesterday while today is still open', () => { expect(streak(['2026-12-28', '2026-12-27', '2026-12-26'], [], mon)).toBe(3); expect(streak(['2026-12-27', '2026-12-26'], [], mon)).toBe(2) })
  it('ends at a missed day but not at a planned day off', () => { expect(streak(['2026-12-28', '2026-12-26'], [], mon)).toBe(1); expect(streak(['2026-12-28', '2026-12-26'], [0], mon)).toBe(2); expect(streak([], [0, 6], mon)).toBe(0) })
})

describe('review and administration', () => {
  const item = (id: string, o: Partial<ReviewItem> = {}): ReviewItem => ({ id: `text-${id}`, type: 'text', ref: id, title: 'Talus', region: 'lower-limb', by: 'Strata', at: 1, status: 'waiting', priority: 'normal', comments: [], history: [], ...o })
  const person = (id: string): User => ({ id, name: id, email: `${id}@example.edu`, role: 'learner', plan: 'Free', status: 'active', joined: 1, last: 1, country: '' })
  const desk = () => { const d = blank(); d.reviews = [item('talus'), item('scan', { id: 'labels-thorax-3', type: 'labels', ref: 'thorax', label: 3, title: 'Heart', region: 'thorax' })]; d.users = [person('u1'), person('u2')]; d.hidden = ['aorta']; return d }
  const sent = (f: (d: DB) => void) => changesOf(desk(), f).send, talus = { kind: 'text', ref: 'talus', title: 'Talus', region: 'lower-limb' }, heart = { kind: 'labels', ref: 'thorax', label: 3, title: 'Heart', region: 'thorax' }
  it('sends comment and work before the decision about them, and says when it is an undo', () => {
    expect(sent((d) => { const r = d.reviews[0]!; r.status = 'approved'; r.at = 9; r.text = { is: 'New' }; r.checks = { is: true }; r.comments.push({ by: 'me', at: 9, text: 'Fine' }); r.history.push({ by: 'me', at: 9, text: 'Approved' }) })).toEqual([{ t: 'comment', id: 'text-talus', v: { about: talus, text: 'Fine' } }, { t: 'draft', id: 'text-talus', v: { about: talus, text: { is: 'New' }, checks: { is: true } } }, { t: 'decide', id: 'text-talus', v: { about: talus, from: 'waiting', to: 'approved' } }])
    expect(sent((d) => { const r = d.reviews[1]!; r.status = 'changes'; r.history.push({ by: 'me', at: 9, text: 'Decision undone' }) })).toEqual([{ t: 'decide', id: 'labels-thorax-3', v: { about: heart, from: 'waiting', to: 'changes', undo: true } }])
  })
  it('sends only the role, plan or status of people who changed, and never makes anybody up', () => {
    expect(sent((d) => { d.users[1]!.plan = 'Pro'; d.audit.unshift({ id: 'a1', at: 1, who: 'me', action: 'Changed plan to Pro', target: 'u2' }) })).toEqual([{ t: 'user', id: 'u2', v: { plan: 'Pro' } }])
    expect(() => sent((d) => { d.users.push(person('u3')) })).toThrow('not connected yet'); expect(() => sent((d) => { d.users[0]!.email = 'x@example.edu' })).toThrow('not connected yet')
  })
  it('hides and shows scans by name, and reports an export for the log', () => {
    expect(sent((d) => { d.hidden = ['thorax'] })).toEqual([{ t: 'hide', id: 'aorta', v: { off: false, title: 'CT angiogram of the trunk' } }, { t: 'hide', id: 'thorax', v: { off: true, title: 'Chest CT with contrast' } }])
    expect(sent((d) => { d.audit.unshift({ id: 'a1', at: 1, who: 'me', action: 'Exported user list', target: '2 accounts' }) })).toEqual([{ t: 'log', id: 'a1', v: { action: 'Exported user list', target: '2 accounts' } }])
  })
  it('says which version a draft was written on, and never puts that into the item', () => {
    const d = desk(); d.reviews[0]!.ver = 4; const c = changesOf(d, (x) => { x.reviews[0]!.text = { is: 'New' }; x.reviews[0]!.cites = { is: [{ text: 'A textbook', url: 'https://example.org/a' }] } }).send
    expect(c).toEqual([{ t: 'draft', id: 'text-talus', v: { about: talus, base: 4, text: { is: 'New' }, cites: { is: [{ text: 'A textbook', url: 'https://example.org/a' }] } } }]); put(d, c); expect(d.reviews[0]).toMatchObject({ ver: 4, text: { is: 'New' } }); expect('base' in d.reviews[0]!).toBe(false)
  })
  it('keeps a draft that is still on its way over what the server had', () => {
    const q = new Map<string, Change>(); stack(q, sent((d) => { d.reviews[0]!.text = { is: 'New' } })); stack(q, sent((d) => { d.reviews[0]!.checks = { is: true } })); const d = desk(); put(d, [...q.values()]); expect(q.size).toBe(1); expect(d.reviews[0]).toMatchObject({ text: { is: 'New' }, checks: { is: true }, title: 'Talus' }); expect('about' in d.reviews[0]!).toBe(false)
  })
})
