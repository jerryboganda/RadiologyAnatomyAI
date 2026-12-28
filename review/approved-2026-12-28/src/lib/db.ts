/** Synthetic records for the prototype. Everything lives in this browser; nothing is sent anywhere. */
import { createStore, produce, reconcile, unwrap } from 'solid-js/store'
import type { Region } from './body'
import { addDays, buildPlan, iso, type PlanDay } from './plan'
import { DAY, type Memory } from './srs'

export type Role = 'learner' | 'reviewer' | 'educator' | 'admin'
export type Card = { id: string; kind: 'structure' | 'scan' | 'plate' | 'fact'; ref: string; label?: number; front: string; back: string; region: Region; mem?: Memory; added: number }
export type QItem = { prompt: string; ref: string; answer: string; given: string; ok: boolean; kind: string; region: Region }
export type Session = { id: string; at: number; mode: string; title: string; total: number; correct: number; seconds: number; items: QItem[] }
export type Upload = { id: string; name: string; size: number; at: number; status: 'uploading' | 'cleaning' | 'segmenting' | 'ready' | 'failed'; progress: number; scan: string; error?: string }
export type Note = { id: string; ref: string; title: string; text: string; at: number }
export type SavedView = { id: string; title: string; at: number; query: string; view: string }
export type Notice = { id: string; at: number; title: string; body: string; href: string; read: boolean; to?: Role }
export type ReviewItem = { id: string; type: 'plate' | 'labels' | 'text'; ref: string; title: string; region: Region; by: string; at: number; status: 'waiting' | 'changes' | 'approved' | 'published'; priority: 'high' | 'normal'; comments: { by: string; at: number; text: string; vox?: [number, number, number]; where?: string }[]; history: { by: string; at: number; text: string }[]; pins?: { n: string; x: number; y: number }[]; label?: number; checks?: Record<string, boolean>; text?: Record<string, string> }
export type Student = { id: string; name: string; email: string; mastery: Record<Region, number>; last: number; streak: number }
export type Assignment = { id: string; title: string; mode: string; regions: Region[]; count: number; due: string; status: 'draft' | 'open' | 'closed'; ref?: string; results: Record<string, { score: number; at: number } | undefined> }
export type Klass = { id: string; name: string; term: string; code: string; students: Student[]; assignments: Assignment[] }
export type User = { id: string; name: string; email: string; role: Role; plan: 'Free' | 'Pro' | 'Campus'; status: 'active' | 'invited' | 'suspended'; joined: number; last: number; country: string }
export type Audit = { id: string; at: number; who: string; action: string; target: string }
export type Payment = { id: string; user: string; at: number; amount: number; cycle: 'month' | 'year'; status: 'Paid' | 'Failed' | 'Refunded' }
export type DB = {
  v: number; signedIn: boolean; onboarded: boolean; role: Role
  me: { name: string; email: string; stage: string; goal: string; avatar: string }
  /** the people behind the other roles in this preview */
  others: Partial<Record<Role, DB['me']>>
  plan: { tier: 'Free' | 'Pro'; cycle: 'month' | 'year'; renews: string | null; card: string | null; cancelled: boolean; invoices: { id: string; at: number; amount: string; status: 'Paid' | 'Refunded' }[] }
  study: { exam: string; minutes: number; rest: number[]; focus: Region[]; mastery: Record<Region, number>; days: PlanDay[]; streak: number; active: string[] }
  cards: Card[]; sessions: Session[]; recent: { ref: string; title: string; kind: string; href: string; at: number }[]; notes: Note[]; views: SavedView[]; uploads: Upload[]; notices: Notice[]
  chat: { id: string; who: 'me' | 'tutor'; text: string; at: number; chips?: { label: string; say?: string; href?: string }[]; did?: string }[]
  physio: Record<string, { done: number[] }>; cases: Record<string, { at: number; score: number }>; offline: Record<string, 'saved' | number>
  prefs: { reminders: boolean; reminderAt: string; weekly: boolean; product: boolean }
  reviews: ReviewItem[]; classes: Klass[]; users: User[]; audit: Audit[]; payments: Payment[]; hidden: string[]; tipsSeen: string[]
}

/** mulberry32: the same records on every reset */
export const rng = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const R: Region[] = ['head', 'neck', 'thorax', 'back', 'abdomen', 'pelvis', 'upper-limb', 'lower-limb']
export const REGION_IDS = R

const FIRST = 'Amira Jonas Priya Tomas Leila Marcus Ingrid Wei Sofia Daniel Noor Lucas Hana Oliver Fatima Mateo Greta Yusuf Chloe Arjun Elena Samuel Zainab Henrik Mei Gabriel Aisha Felix Nadia Viktor Rosa Karim Emilia Kofi Astrid Diego Salma Peter Lucia Omar'.split(' ')
const LAST = 'Haddad Berg Raman Novak Farouk Oyelaran Lindqvist Chen Rossi Whitfield Siddiqui Moreau Tanaka Brandt Karimi Alvarez Holm Demir Laurent Mehta Petrova Osei Khalil Nyström Lin Costa Rahman Weber Aziz Kowalski Marino Saleh Fischer Mensah Dahl Vargas Mansour Eriksen Bianchi van-den-Heuvel-Oosterhuis'.split(' ')

function people(n: number, seed: number) {
  const r = rng(seed), seen = new Set<string>(), o: { name: string; email: string }[] = []
  while (o.length < n) { const f = FIRST[Math.floor(r() * FIRST.length)]!, l = LAST[Math.floor(r() * LAST.length)]!, k = `${f} ${l}`; if (seen.has(k)) continue; seen.add(k); o.push({ name: k.replace(/-/g, ' '), email: `${f}.${l}`.toLowerCase().normalize('NFKD').replace(/[^a-z.]/g, '') + '@example.edu' }) }
  return o
}

export function planFor(s: DB['study'], cards: Card[], today = new Date()) {
  const due = Array.from({ length: 14 }, (_, i) => { const end = addDays(today, i).setHours(23, 59, 59), start = i ? addDays(today, i).setHours(0, 0, 0) : 0; return cards.filter((c) => c.mem && c.mem.due >= start && c.mem.due <= end).length || (i && cards.length ? 6 + ((i * 5) % 9) : 0) })
  return buildPlan({ today, days: 14, exam: s.exam, minutes: s.minutes, restDays: s.rest, focus: s.focus, mastery: s.mastery, dueByDay: due })
}

const CARDS: [Card['kind'], string, string, string, Region, number?][] = [
  ['structure', 'supraspinatus-muscle', 'Name this muscle', 'Supraspinatus', 'upper-limb'], ['structure', 'infraspinatus-muscle', 'Name this muscle', 'Infraspinatus', 'upper-limb'], ['structure', 'median-nerve', 'Name this nerve', 'Median nerve', 'upper-limb'], ['structure', 'scaphoid-bone', 'Name this bone', 'Scaphoid', 'upper-limb'],
  ['structure', 'piriformis-muscle', 'Name this muscle', 'Piriformis', 'lower-limb'], ['structure', 'sciatic-nerve', 'Name this nerve', 'Sciatic nerve', 'lower-limb'], ['structure', 'talus', 'Name this bone', 'Talus', 'lower-limb'], ['structure', 'popliteal-artery', 'Name this artery', 'Popliteal artery', 'lower-limb'],
  ['structure', 'coeliac-trunk', 'Name this artery', 'Coeliac trunk', 'abdomen'], ['structure', 'pancreas', 'Name this organ', 'Pancreas', 'abdomen'], ['structure', 'azygos-vein', 'Name this vein', 'Azygos vein', 'thorax'], ['structure', 'thalamus', 'Name this structure', 'Thalamus', 'head'],
  ['fact', 'supraspinatus-muscle', 'Which nerve supplies supraspinatus?', 'Suprascapular nerve, C5 and C6', 'upper-limb'], ['fact', 'axillary-nerve', 'Which nerve is at risk in a fracture of the surgical neck of the humerus?', 'Axillary nerve', 'upper-limb'], ['fact', 'common-fibular-nerve', 'Foot drop after a blow to the fibular neck: which nerve?', 'Common fibular nerve', 'lower-limb'], ['fact', 'diaphragm', 'Which spinal roots keep the diaphragm alive?', 'C3, C4 and C5, through the phrenic nerve', 'thorax'],
  ['fact', 'coeliac-trunk', 'At which vertebral level does the coeliac trunk leave the aorta?', 'T12', 'abdomen'], ['fact', 'kidney', 'Which kidney usually sits lower, and why?', 'The right, because the liver is above it', 'abdomen'], ['fact', 'pubic-symphysis', 'What kind of joint is the pubic symphysis?', 'A secondary cartilaginous joint', 'pelvis'], ['fact', 'thyroid-gland', 'Which nerve runs behind the thyroid lobes and moves the vocal folds?', 'Recurrent laryngeal nerve', 'neck'],
]

export function seed(): DB {
  const now = Date.now(), r = rng(20261228), today = new Date()
  const mastery = { head: 0.42, neck: 0.31, thorax: 0.66, back: 0.38, abdomen: 0.54, pelvis: 0.22, 'upper-limb': 0.71, 'lower-limb': 0.47 } as Record<Region, number>
  const cards: Card[] = CARDS.map((c, i) => { const s = 1.5 + r() * 12, last = now - (1 + Math.floor(r() * 9)) * DAY; return { id: `c${i}`, kind: c[0], ref: c[1], front: c[2], back: c[3], region: c[4], added: now - (12 + i) * DAY, mem: i >= 17 ? undefined : { s, d: 4 + r() * 3, last, due: i < 12 ? now - Math.floor(r() * 20) * 3_600_000 : now + (1 + (i % 5)) * DAY, reps: 1 + Math.floor(r() * 5), lapses: r() > 0.75 ? 1 : 0 } } })
  const study = { exam: iso(addDays(today, 46)), minutes: 35, rest: [0], focus: ['upper-limb', 'thorax', 'abdomen', 'lower-limb', 'neck'] as Region[], mastery, days: [] as PlanDay[], streak: 6, active: Array.from({ length: 40 }, (_, i) => i).filter((i) => i > 0 && (i <= 6 || r() > 0.36)).map((i) => iso(addDays(today, -i))) }
  study.days = planFor(study, cards, today)
  const sess = (d: number, mode: string, title: string, total: number, correct: number, seconds: number, miss: [string, string, string, string, Region][]): Session => ({ id: `s${d}${mode}`, at: now - d * DAY - 3_600_000 * 3, mode, title, total, correct, seconds, items: miss.map((m) => ({ prompt: m[0], ref: m[1], answer: m[2], given: m[3], ok: false, kind: '3d', region: m[4] })) })
  const st = (n: number, s: number): Student[] => people(n, s).map((p, i) => { const q = rng(s + i * 31), base = 0.25 + q() * 0.6; return { id: `st${s}-${i}`, ...p, mastery: Object.fromEntries(R.map((k) => [k, Math.min(0.98, Math.max(0.05, base + (q() - 0.5) * 0.4))])) as Record<Region, number>, last: now - Math.floor(q() * q() * 21) * DAY - Math.floor(q() * 20) * 3_600_000, streak: Math.floor(q() * 15) } })
  const res = (s: Student[], k: number, frac: number, day: number): Assignment['results'] => Object.fromEntries(s.map((x, i) => { const q = rng(k * 977 + i); return [x.id, q() < frac ? { score: Math.round(100 * Math.min(1, Math.max(0.2, 0.62 + (q() - 0.45) * 0.7))), at: now - day * DAY + Math.floor(q() * 2 * DAY) } : undefined] }))
  const c1 = st(34, 11), c2 = st(28, 57), c3 = st(12, 91)
  // the learner of this preview sits in the first class, so work set there reaches them and their result comes back
  c1[0] = { ...c1[0]!, id: 'me', name: 'Amira Haddad', email: 'amira.haddad@example.edu', mastery: { ...mastery }, last: now - 3_600_000 * 5, streak: 6 }
  const classes: Klass[] = [
    { id: 'gross-1a', name: 'Gross anatomy 1A', term: 'Autumn 2026', code: 'KTR-482', students: c1, assignments: [
      { id: 'a1', title: 'Shoulder and rotator cuff', mode: '3d', regions: ['upper-limb'], count: 15, due: iso(addDays(today, -9)), status: 'closed', results: res(c1, 1, 0.94, 11) }, { id: 'a2', title: 'Thoracic CT: ten structures', mode: 'scan', regions: ['thorax'], count: 10, due: iso(addDays(today, 3)), status: 'open', ref: 'thorax', results: { ...res(c1, 2, 0.55, 2), me: undefined } }, { id: 'a3', title: 'Abdominal vessels', mode: '3d', regions: ['abdomen'], count: 12, due: iso(addDays(today, 12)), status: 'draft', results: {} }] },
    { id: 'radiology-intro', name: 'Introduction to radiology', term: 'Autumn 2026', code: 'MWX-119', students: c2, assignments: [{ id: 'b1', title: 'Reading the axial plane', mode: 'scan', regions: ['abdomen'], count: 12, due: iso(addDays(today, 6)), status: 'open', ref: 'abdomen', results: res(c2, 3, 0.31, 1) }] },
    { id: 'neuro-elective', name: 'Neuroanatomy elective with supervised dissection and imaging correlation', term: 'Winter 2027', code: 'BQN-730', students: c3, assignments: [] },
  ]
  const un = ['101-3|Superficial structures of the palm|upper-limb', '122-1|Inside the left atrium|thorax', '54-1|Right orbit from above|head', '146-1|Upper border of the pancreas|abdomen', '152-1|Kidneys and posterior abdominal wall|abdomen', '159-1|Greater sciatic foramen, female pelvis|pelvis', '203-1|Ligaments of ankle and foot|lower-limb', '200-1|Plantar aponeurosis|lower-limb', '217-2|Cervical spinal cord from behind|back', '181-1|Deep gluteal region|lower-limb', '116-6|Thymus and upper mediastinum|thorax']
  const reviews: ReviewItem[] = [
    ...un.map((u, i): ReviewItem => { const [ref, title, region] = u.split('|') as [string, string, Region]; return { id: `r${i + 1}`, type: 'plate', ref, title, region, by: ['Ines Falk', 'Theo Marchetti', 'Rana Aldous'][i % 3]!, at: now - (i + 1) * DAY * 0.8, status: i === 3 ? 'changes' : 'waiting', priority: i === 1 || i === 4 ? 'high' : 'normal', comments: i === 3 ? [{ by: 'Dr Selin Aksoy', at: now - DAY, text: 'The splenic artery pin sits on the pancreas itself. Move it to the upper border and add the splenic vein behind.' }] : [], history: [{ by: 'Import', at: now - (i + 3) * DAY, text: 'Plate imported without landmarks' }], pins: i === 3 ? [{ n: 'Splenic artery', x: 48, y: 52 }, { n: 'Body of pancreas', x: 60, y: 60 }] : [] } }),
    ...([['r20', 'labels', 'thorax', 'Chest CT: right middle lobe boundary', 'thorax', 'high', 47], ['r21', 'labels', 'pelvis', 'Pelvis CT: right gluteus minimus', 'pelvis', 'normal', 27], ['r22', 'labels', 'brain-deep', 'Brain MRI: extent of the left subthalamic nucleus', 'head', 'normal', 71],
      ['r23', 'text', 'biceps-brachii', 'Biceps brachii: description and clinical note', 'upper-limb', 'normal', { is: 'Two heads that cross both the shoulder and the elbow. The tendon of the long head runs through the shoulder joint itself, inside its own sleeve of synovium.', to: 'Radial tuberosity, and through the bicipital aponeurosis into the forearm fascia', clinic: 'Rupture of the long head lets the belly bunch up near the elbow, often called a Popeye sign. Elbow flexion stays strong; turning the palm up loses more. The tendon tap tests C5 and C6.' }],
      ['r24', 'text', 'liver', 'Liver: segment wording against Couinaud numbering', 'abdomen', 'high', { about: "Eight segments in Couinaud's numbering, each with its own branch of artery, portal vein and bile duct. The three main hepatic veins run between them. Segment 1, the caudate lobe, drains straight into the inferior vena cava.", clinic: "A surgeon can remove whole segments because each has its own supply. Cantlie's line, from the gallbladder to the vena cava, divides the working right and left halves." }]] as const).map((x, i): ReviewItem => ({ id: x[0], type: x[1], ref: x[2], title: x[3], region: x[4], priority: x[5], ...(typeof x[6] === 'number' ? { label: x[6] } : { text: { ...x[6] } as Record<string, string> }), by: ['Ines Falk', 'Theo Marchetti'][i % 2]!, at: now - (i + 2) * DAY * 1.3, status: 'waiting', comments: [], history: [{ by: 'Theo Marchetti', at: now - (i + 4) * DAY, text: 'Submitted for review' }] })),
    ...(['37-1|Right orbit, bony walls|head', '119-1|Anterior surface of the heart|thorax', '190-4|Inside the right knee joint|lower-limb'].map((u, i): ReviewItem => { const [ref, title, region] = u.split('|') as [string, string, Region]; return { id: `r${30 + i}`, type: 'plate', ref, title, region, by: 'Rana Aldous', at: now - (14 + i * 4) * DAY, status: 'published', priority: 'normal', comments: [], history: [{ by: 'Rana Aldous', at: now - (16 + i * 4) * DAY, text: 'Landmarks placed' }, { by: 'Dr Selin Aksoy', at: now - (14 + i * 4) * DAY, text: 'Approved and published' }] } })),
  ]
  const plans = ['Free', 'Free', 'Free', 'Pro', 'Pro', 'Campus'] as const, ctry = ['Egypt', 'Germany', 'India', 'United Kingdom', 'Brazil', 'United Arab Emirates', 'Japan', 'United States', 'Nigeria', 'Sweden']
  const users: User[] = people(148, 404).map((p, i) => { const q = rng(9000 + i), joined = now - Math.floor(q() * 420) * DAY; return { id: `u${i}`, ...p, role: i % 29 === 3 ? 'reviewer' : i % 17 === 5 ? 'educator' : i === 40 ? 'admin' : 'learner', plan: plans[Math.floor(q() * 6)]!, status: q() > 0.95 ? 'suspended' : q() > 0.93 ? 'invited' : 'active', joined, last: Math.max(joined, now - Math.floor(q() * q() * 60) * DAY - Math.floor(q() * 21 * 60) * 60_000), country: ctry[Math.floor(q() * 10)]! } })
  Object.assign(users[40]!, { name: 'Layla Osman', email: 'layla.osman@example.edu', status: 'active', plan: 'Campus', last: now })
  const audit: Audit[] = ([['Dr Selin Aksoy', 'Published plate', 'Right orbit, bony walls'], ['Layla Osman', 'Changed role to educator', 'Marcus Oyelaran'], ['Billing', 'Refunded annual plan', 'Sofia Rossi'], ['Rana Aldous', 'Submitted landmarks', 'Inside the right knee joint'], ['Layla Osman', 'Suspended account', 'Viktor Kowalski'], ['System', 'Rebuilt search index', '3,871 structures'], ['Dr Selin Aksoy', 'Requested changes', 'Upper border of the pancreas'], ['Layla Osman', 'Exported user list', '148 accounts'], ['Billing', 'Payment failed, retry in 3 days', 'Diego Vargas'], ['System', 'Nightly backup finished', 'All content']] as const).map((a, i) => ({ id: `au${i}`, at: now - (i * 7 + 2) * 3_600_000, who: a[0], action: a[1], target: a[2] }))
  const older = [['Layla Osman', 'Changed role to reviewer'], ['Layla Osman', 'Suspended account'], ['Layla Osman', 'Reinstated account'], ['Billing', 'Refunded monthly plan'], ['Billing', 'Payment failed, retry in 3 days'], ['Layla Osman', 'Invited person']] as const, plate = ['Inside the right knee joint', 'Right orbit, bony walls', 'Anterior surface of the heart', 'Femoral triangle', 'Popliteal fossa'], ar = rng(515)
  for (let i = 0; i < 74; i++) { const x = ar(), at = now - (72 + i * 9 + Math.floor(ar() * 6)) * 3_600_000; audit.push(x < 0.16 ? { id: `av${i}`, at, who: 'System', action: 'Nightly backup finished', target: 'All content' } : x < 0.42 ? { id: `av${i}`, at, who: ar() > 0.5 ? 'Dr Selin Aksoy' : 'Rana Aldous', action: ar() > 0.5 ? 'Published plate' : 'Submitted landmarks', target: plate[Math.floor(ar() * plate.length)]! } : { id: `av${i}`, at, who: older[Math.floor(x * 97) % 6]![0], action: older[Math.floor(x * 97) % 6]![1], target: users[Math.floor(ar() * users.length)]!.name }) }
  const payments: Payment[] = users.filter((u) => u.plan === 'Pro').flatMap((u, i) => { const q = rng(4000 + i), year = q() > 0.55, n = year ? 1 : Math.min(6, 1 + Math.floor((now - u.joined) / (30 * DAY))), first = year ? Math.floor(q() * Math.min(170, (now - u.joined) / DAY)) : Math.floor(q() * 28); return Array.from({ length: n }, (_, j): Payment => ({ id: `ST-${24100 + i * 9 + j}`, user: u.id, at: now - (first + j * 30) * DAY - Math.floor(q() * 9) * 3_600_000, amount: year ? 96 : 12, cycle: year ? 'year' : 'month', status: j === 0 && q() > 0.9 ? 'Failed' : q() > 0.965 ? 'Refunded' : 'Paid' })) }).sort((a, b) => b.at - a.at)
  return {
    v: 6, signedIn: false, onboarded: false, role: 'learner',
    me: { name: 'Amira Haddad', email: 'amira.haddad@example.edu', stage: 'Medical student', goal: 'Pass an anatomy exam', avatar: 'var(--c2)' }, others: {},
    plan: { tier: 'Free', cycle: 'year', renews: null, card: null, cancelled: false, invoices: [] },
    study, cards,
    sessions: [
      sess(1, '3d', 'Upper limb, 12 structures', 12, 10, 214, [['Teres minor muscle', 'teres-minor-muscle', 'Teres minor', 'Infraspinatus', 'upper-limb'], ['Ulnar nerve', 'ulnar-nerve', 'Ulnar nerve', 'Median nerve', 'upper-limb']]),
      sess(2, 'scan', 'Chest CT, 10 structures', 10, 7, 262, [['Azygos vein', 'azygos-vein', 'Azygos vein', 'Oesophagus', 'thorax'], ['Left atrium', 'left-atrium', 'Left atrium', 'Right atrium', 'thorax'], ['Right middle lobe', 'middle-lobe-of-right-lung', 'Middle lobe of right lung', 'Superior lobe of right lung', 'thorax']]),
      sess(4, 'plate', 'Knee dissection', 13, 9, 301, [['Infrapatellar fat pad', 'infrapatellar-fat-pad', 'Infrapatellar fat pad', 'Suprapatellar bursa', 'lower-limb']]),
      sess(5, '3d', 'Abdomen, 10 structures', 10, 6, 240, [['Coeliac trunk', 'coeliac-trunk', 'Coeliac trunk', 'Superior mesenteric artery', 'abdomen'], ['Splenic artery', 'splenic-artery', 'Splenic artery', 'Common hepatic artery', 'abdomen']]),
    ],
    recent: [
      { ref: 'supraspinatus-muscle', title: 'Supraspinatus muscle', kind: '3D structure', href: '/atlas?s=supraspinatus-muscle', at: now - 3_600_000 * 5 }, { ref: 'thorax', title: 'Chest CT with contrast', kind: 'Scan', href: '/scans/thorax', at: now - 3_600_000 * 7 },
      { ref: '119-1', title: 'Anterior surface of the heart', kind: 'Dissection', href: '/plates/119-1', at: now - DAY }, { ref: 'pv-loop', title: 'Pressure and volume in one heartbeat', kind: 'Physiology', href: '/physiology/pv-loop', at: now - DAY * 2 },
    ],
    notes: [{ id: 'n1', ref: 'supraspinatus-muscle', title: 'Supraspinatus muscle', text: 'Starts abduction, deltoid takes over at about 15 degrees. Tendon passes under the acromion: impingement.', at: now - DAY * 3 }], views: [], uploads: [],
    notices: [
      { id: 'no1', at: now - 3_600_000 * 2, title: '12 cards are ready to review', body: 'About 3 minutes. Most are upper limb.', href: '/practice/cards', read: false }, { id: 'no2', at: now - 3_600_000 * 20, title: 'Thoracic CT: ten structures', body: 'New assignment from Gross anatomy 1A, due in 3 days.', href: '/practice/run?mode=scan&scan=thorax&n=10&task=gross-1a.a2', read: false }, { id: 'no3', at: now - DAY * 3, title: 'New dissection plates', body: 'Femoral triangle and popliteal fossa now have landmarks.', href: '/plates', read: true },
      { id: 'no4', to: 'reviewer', at: now - 3_600_000 * 3, title: 'Three items are marked urgent', body: 'Two plates and the liver text are waiting for you.', href: '/review', read: false }, { id: 'no5', to: 'educator', at: now - 3_600_000 * 6, title: 'Thoracic CT closes in 3 days', body: 'Gross anatomy 1A: about half the class has finished.', href: '/teach/gross-1a/a/a2', read: false }, { id: 'no6', to: 'admin', at: now - 3_600_000 * 9, title: 'Payments need a second try', body: 'A few cards were refused overnight.', href: '/admin/billing?show=Failed', read: false },
    ],
    chat: [], physio: { 'action-potential': { done: [0, 1] } }, cases: {}, offline: {}, prefs: { reminders: true, reminderAt: '18:30', weekly: true, product: false }, reviews, classes, users, audit, payments, hidden: [], tipsSeen: [],
  }
}

const STAFF: Partial<Record<Role, DB['me']>> = { reviewer: { name: 'Dr Selin Aksoy', email: 'selin.aksoy@example.edu', stage: 'Teacher', goal: '', avatar: 'var(--c3)' }, educator: { name: 'Marcus Oyelaran', email: 'marcus.oyelaran@example.edu', stage: 'Teacher', goal: '', avatar: 'var(--c1)' }, admin: { name: 'Layla Osman', email: 'layla.osman@example.edu', stage: 'Curious person', goal: '', avatar: 'var(--c5)' } }
/** Each role is its own person: names, avatars and log entries change with it, and edits to a profile stay. */
export function beRole(d: DB, r: Role) { if (r === d.role) return; d.others[d.role] = { ...d.me }; d.me = { ...(d.others[r] ?? STAFF[r] ?? d.me) }; d.role = r }
/** What the bell shows for the person signed in. */
export const myNotices = (d: DB = db) => d.notices.filter((n) => (n.to ?? 'learner') === d.role)

/** A new account starts with nothing of its own. The class is there because its teacher invited this address. */
export function newLearner(d: DB, name: string, email: string) {
  beRole(d, 'learner'); Object.assign(d.me, { name, email })
  const none = () => Object.fromEntries(R.map((k) => [k, 0])) as Record<Region, number>
  Object.assign(d.study, { mastery: none(), streak: 0, active: [], days: [] })
  Object.assign(d, { cards: [], sessions: [], recent: [], notes: [], views: [], uploads: [], chat: [], physio: {}, cases: {}, offline: {} })
  d.plan = { tier: 'Free', cycle: 'year', renews: null, card: null, cancelled: false, invoices: [] }
  d.notices = d.notices.filter((n) => n.to || n.id === 'no2')
  for (const c of d.classes) { const s = c.students.find((x) => x.id === 'me'); if (s) { Object.assign(s, { name, email, mastery: none(), last: Date.now(), streak: 0 }); for (const a of c.assignments) a.results.me = undefined } }
}

const KEY = 'strata.preview'
const load = (): DB => { try { const d = JSON.parse(localStorage.getItem(KEY) || 'null') as DB | null; if (d?.v === 6) { d.study.days = freshDays(d); for (const u of d.uploads) if (u.status !== 'ready' && u.status !== 'failed') { u.status = 'failed'; u.error = 'The upload stopped when the page closed.' } return d } } catch { /* fall through to a clean seed */ } return seed() }
/** A plan made yesterday still has to start today; ticks on days we keep are preserved. */
function freshDays(d: DB) { const t = iso(new Date()); if (d.study.days[0]?.date === t) return d.study.days; const old = new Map(d.study.days.map((x) => [x.date, x])); return planFor(d.study, d.cards).map((x) => old.get(x.date) ?? x) }

export const [db, setDb] = createStore<DB>(load())
let t = 0
export const flush = () => { clearTimeout(t); t = 0; try { localStorage.setItem(KEY, JSON.stringify(unwrap(db))) } catch { /* private mode: keep working in memory */ } }
export const persist = () => { clearTimeout(t); t = window.setTimeout(flush, 120) }
// a refresh or a closed tab must not drop the change made just before it
globalThis.addEventListener?.('pagehide', () => { if (t) flush() })
export const write = (f: (d: DB) => void) => { setDb(produce(f)); persist() }
export const resetDb = (keep?: { signedIn: boolean; role: Role }) => { const s = seed(); if (keep) { s.signedIn = s.onboarded = keep.signedIn; beRole(s, keep.role) } setDb(reconcile(s)); try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* memory only */ } }
let uid = Date.now()
export const newId = (p = 'x') => `${p}${(uid++).toString(36)}`
export { DAY }
