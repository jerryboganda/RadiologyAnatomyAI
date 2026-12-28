/**
 * The prototype tutor. It reads a request, answers from Strata's own reviewed text and says which viewer actions to run.
 * There is no language model here: anything outside the library gets an honest "I don't know". A real model replaces `think`.
 */
import { CASES } from '../content/cases'
import { LESSONS } from '../content/lessons'
import { MODELS } from '../content/models'
import { ENTRIES, type Entry, entryFor } from '../content/structures'
import { type Region, regionLabel, searchTopics, SYS_LABEL, type Topic, topicList, topics, normal } from '../lib/body'
import { SCANS } from '../lib/scans'

export type Chip = { label: string; say?: string; href?: string }
export type Act =
  | { t: 'show'; slugs: string[]; isolate?: boolean; xray?: boolean } | { t: 'region'; r: Region } | { t: 'peel'; to: number } | { t: 'system'; id: string; on: boolean; only?: boolean } | { t: 'hide'; slugs: string[] }
  | { t: 'xray' } | { t: 'reset' } | { t: 'turn'; yaw: number; pitch: number } | { t: 'cut'; axis: 'x' | 'y' | 'z' } | { t: 'go'; href: string } | { t: 'quiz'; title: string; slugs?: string[]; region?: Region } | { t: 'card'; slug: string }
  | { t: 'plan'; do: 'skip-today' } | { t: 'plan'; do: 'minutes'; n: number } | { t: 'plan'; do: 'rest'; day: number } | { t: 'plan'; do: 'exam'; date: string } | { t: 'plan'; do: 'focus'; r: Region }
export type Say = { text: string; did?: string; chips?: Chip[]; act?: Act[] }
export type Ctx = { kind: 'atlas' | 'scan' | 'plate' | 'physio' | 'case' | 'page'; title: string; ref?: string; detail?: string }
export type Env = { now: Date; due: number; weak: Region; exam: string; days: number; minutes: number; left: number; next?: string; missed: string[]; scans: () => Promise<Map<string, { scan: string; label: number }[]>>; scanName: (id: string) => string }

/** Groups people ask for by one name. */
export const GROUPS: { names: string[]; title: string; slugs: string[]; say: string }[] = [
  { names: ['rotator cuff', 'cuff', 'cuff muscles', 'sits muscles'], title: 'The rotator cuff', slugs: ['supraspinatus-muscle', 'infraspinatus-muscle', 'teres-minor-muscle', 'subscapularis-muscle'], say: 'Four muscles hold the humeral head in its shallow socket: supraspinatus on top, infraspinatus and teres minor behind, subscapularis in front. Supraspinatus is the one that tears most.' },
  { names: ['hamstrings', 'hamstring muscles', 'hamstring'], title: 'The hamstrings', slugs: ['semimembranosus-muscle', 'semitendinosus-muscle', 'long-head-of-biceps-femoris', 'short-head-of-biceps-femoris'], say: 'Semimembranosus and semitendinosus run down the inner side of the back of the thigh, biceps femoris down the outer side. All but the short head of biceps start at the ischial tuberosity, so they extend the hip and bend the knee.' },
  { names: ['quadriceps', 'quads', 'quadriceps muscles'], title: 'The quadriceps', slugs: ['rectus-femoris-muscle', 'vastus-lateralis-muscle', 'vastus-medialis-muscle', 'vastus-intermedius-muscle'], say: 'Four heads share one tendon through the patella to the tibial tuberosity. Rectus femoris is the only one that also crosses the hip.' },
  { names: ['carpal bones', 'carpals', 'wrist bones', 'carpus'], title: 'The carpal bones', slugs: ['scaphoid-bone', 'lunate-bone', 'triquetrum-bone', 'pisiform-bone', 'trapezium-bone', 'capitate-bone', 'hamate-bone'], say: 'Two rows. Nearest the forearm: scaphoid, lunate, triquetrum, pisiform. Nearest the fingers: trapezium, trapezoid, capitate, hamate. Scaphoid breaks most often; lunate dislocates.' },
  { names: ['tarsal bones', 'tarsals', 'ankle bones'], title: 'The tarsal bones', slugs: ['talus', 'calcaneus', 'navicular-bone', 'cuboid-bone', 'medial-cuneiform-bone', 'intermediate-cuneiform-bone', 'lateral-cuneiform-bone'], say: 'Talus sits on calcaneus. In front of the talus come navicular and three cuneiforms; in front of calcaneus comes the cuboid.' },
  { names: ['coeliac branches', 'branches of the coeliac trunk', 'coeliac trunk branches', 'branches of coeliac trunk'], title: 'Branches of the coeliac trunk', slugs: ['coeliac-trunk', 'left-gastric-artery', 'splenic-artery', 'common-hepatic-artery', 'proper-hepatic-artery', 'gastroduodenal-artery'], say: 'Three branches leave together at T12: left gastric, splenic and common hepatic. The common hepatic then gives the gastroduodenal and carries on as the proper hepatic.' },
  { names: ['circle of willis', 'cerebral arterial circle'], title: 'The circle of Willis', slugs: ['anterior-cerebral-artery', 'anterior-communicating-artery', 'posterior-communicating-artery', 'posterior-cerebral-artery', 'basilar-artery', 'internal-carotid-artery'], say: 'A ring under the brain that joins the carotid and basilar supplies. The anterior communicating artery is the most common place for a berry aneurysm.' },
  { names: ['brachial plexus', 'trunks of the brachial plexus'], title: 'The brachial plexus', slugs: ['superior-trunk-of-brachial-plexus', 'middle-trunk-of-brachial-plexus', 'inferior-trunk-of-brachial-plexus', 'posterior-cord-of-brachial-plexus', 'musculocutaneous-nerve', 'median-nerve', 'ulnar-nerve', 'radial-nerve', 'axillary-nerve'], say: 'Roots C5 to T1 join into three trunks, split into divisions, regroup into three cords around the axillary artery, and leave as five main nerves. A pull on the upper trunk weakens the shoulder; a pull on the lower trunk weakens the hand.' },
  { names: ['femoral triangle'], title: 'The femoral triangle', slugs: ['femoral-nerve', 'femoral-artery', 'femoral-vein', 'sartorius-muscle', 'adductor-longus', 'pectineus-muscle'], say: 'Bounded by the inguinal ligament, sartorius and adductor longus. From lateral to medial inside it: nerve, artery, vein, then the empty space where a femoral hernia comes through.' },
  { names: ['pelvic floor', 'levator ani'], title: 'The pelvic floor', slugs: ['pubococcygeus-muscle', 'iliococcygeus-muscle', 'coccygeus-muscle'], say: 'A muscular bowl that closes the pelvis and holds the organs up. Pubococcygeus and iliococcygeus make most of levator ani; coccygeus fills the back corner.' },
  { names: ['muscles of mastication', 'chewing muscles', 'mastication'], title: 'The chewing muscles', slugs: ['superficial-part-of-masseter', 'deep-part-of-masseter', 'temporalis-muscle', 'medial-pterygoid-muscle', 'superior-head-of-lateral-pterygoid-muscle', 'inferior-head-of-lateral-pterygoid-muscle'], say: 'Masseter, temporalis and medial pterygoid close the jaw. Lateral pterygoid pulls it forwards and starts opening it. The mandibular nerve, V3, supplies all four.' },
  { names: ['chambers of the heart', 'heart chambers', 'heart'], title: 'The four chambers', slugs: ['right-atrium', 'right-ventricle', 'left-atrium', 'left-ventricle'], say: 'The right side faces the front, the left atrium faces the spine. The left ventricle makes the tip of the heart and has the thickest wall because it works against the whole body.' },
  { names: ['lungs', 'lung lobes', 'lobes of the lung', 'lobes of the lungs'], title: 'The lobes of the lungs', slugs: ['superior-lobe-of-right-lung', 'middle-lobe-of-right-lung', 'inferior-lobe-of-right-lung', 'superior-lobe-of-left-lung', 'inferior-lobe-of-left-lung'], say: 'Three lobes on the right, two on the left. From the front you mostly see and hear the upper and middle lobes; the lower lobes are at the back.' },
  { names: ['scalenes', 'scalene muscles'], title: 'The scalenes', slugs: ['scalenus-anterior-muscle', 'scalenus-medius-muscle', 'scalenus-posterior-muscle'], say: 'They run from the neck to the first two ribs. The brachial plexus and subclavian artery pass between anterior and middle; the subclavian vein passes in front of the anterior one.' },
]
/** Short, general answers about reading images. */
const ABOUT_SCANS: { re: RegExp; text: string; chips?: Chip[] }[] = [
  { re: /hounsfield|\bhu\b/, text: 'A Hounsfield unit measures how much a tissue weakens the X-ray beam. Water is 0 and air is -1000. Fat sits near -100, muscle near 50, fresh blood near 60, and dense bone above 700. In the scan viewer the number under your pointer is the real value.', chips: [{ label: 'Try it on a chest CT', href: '/scans/thorax' }] },
  { re: /(right|left).*(left|right).*(scan|image|ct|side|axial|flipped|swapped)|why.*(flipped|mirrored)/, text: 'You look at an axial slice from the feet towards the head, as if you stood at the end of the bed. So the patient\'s right is on your left. The liver on the left of the picture is the quickest check.', chips: [{ label: 'Open the abdomen CT', href: '/scans/abdomen' }] },
  { re: /\bt1\b.*\bt2\b|\bt2\b.*\bt1\b|difference.*(t1|t2)/, text: 'On T1 fat is bright and water is dark, so it shows anatomy well. On T2 water is bright, so swelling and fluid stand out. A quick check is the fluid around the brain: dark on T1, bright on T2.', chips: [{ label: 'Open a brain MRI', href: '/scans/brain-lobes' }] },
  { re: /window(ing)?\b|brightness.*contrast/, text: 'A CT holds far more shades than a screen can show, so you choose which part of the range to spread over black to white. The centre sets what looks mid-grey, the width sets the contrast. Lung needs a wide, low window; brain needs a narrow one.', chips: [{ label: 'Try windows on the chest CT', href: '/scans/thorax' }] },
  { re: /\b(axial|coronal|sagittal)\b.*(mean|plane|what)|what.*\b(axial|coronal|sagittal)\b/, text: 'Axial cuts across the body like slicing bread. Coronal splits front from back. Sagittal splits left from right.', chips: [{ label: 'Cut the body axially', say: 'Cut the body axially' }, { label: 'Cut it coronally', say: 'Cut the body coronally' }] },
]

const STOP = new Set('a an the of to in on for me my i it is are was be do does did can could would should will please show find where what which who whom when how why tell explain about and or with from by at that this these those there here let lets see look highlight locate point open go take want need give more some any part side called name named again now then just also between difference compare versus vs supply supplies supplied supplying innervate innervates innervation nerve origin insertion insert attach action function work works run runs come comes start starts end ends test quiz question questions body anatomy atlas scan ct mri mr image images slice picture clinical important matter matters injury injured happens happen if get gets has have hide remove isolate only mean means turn into make add card cards'.split(' '))
const GENERIC = new Set(['muscle', 'bone', 'nerve', 'artery', 'vein', 'body', 'part', 'head', 'neck', 'back', 'skin', 'abdomen', 'pelvis', 'thorax', 'chest', 'upper limb', 'lower limb', 'arm', 'leg', 'hand', 'foot', 'plate', 'side', 'front', 'joint', 'organ', 'brain', 'test', 'plan', 'ligament', 'fat', 'root', 'base', 'neck of', 'long head', 'short head', 'atlas', 'axis', 'day', 'tail'])
const REG: [RegExp, Region][] = [[/\b(upper limb|arm|shoulder|hand|forearm|elbow|wrist)s?\b/, 'upper-limb'], [/\b(lower limb|leg|thigh|knee|foot|feet|hip|calf|ankle)s?\b/, 'lower-limb'], [/\b(thorax|chest|thoracic)\b/, 'thorax'], [/\b(abdomen|abdominal|belly)\b/, 'abdomen'], [/\bpelvi[sc]\b/, 'pelvis'], [/\bneck\b/, 'neck'], [/\b(back|spine|vertebral column)\b/, 'back'], [/\b(head|face|brain|skull)\b/, 'head']]
const regionIn = (s: string) => REG.find(([re]) => re.test(s))?.[1]

let names: Map<string, string[]> | undefined, built = 0
/** Every name a structure answers to. Entries win over raw model names; groups win over both. */
function index() {
  if (names && built === topicList.length) return names
  const m = new Map<string, string[]>(), put = (k: string, v: string[]) => { const n = normal(k); if (n.length > 2 && !GENERIC.has(n) && v.length) m.set(n, v) }
  for (const t of topicList) { const bare = t.name.replace(/ (muscle|bone|gland)$/i, ''); if (!m.has(normal(bare))) put(bare, [t.slug]); put(t.name, [t.slug]); put(t.name.replace(/ [IVX]+$/, ''), [t.slug]) }
  for (const e of ENTRIES) { const p = e.parts.filter((s) => topics.has(s)); put(e.title, p); put(e.title.replace(/,.*$/, ''), p) }
  for (const g of GROUPS) for (const n of g.names) put(n, g.slugs.filter((s) => topics.has(s)))
  // short names people really type
  for (const [k, v] of [['biceps', 'biceps-brachii'], ['triceps', 'triceps-brachii'], ['lad', 'left-anterior-descending'], ['acl', 'anterior-cruciate-ligament'], ['pcl', 'posterior-cruciate-ligament'], ['sma', 'superior-mesenteric-artery'], ['mca', 'middle-cerebral-artery'], ['scm', 'sternocleidomastoid'], ['aorta', 'abdominal-aorta'], ['adrenal gland', 'suprarenal-gland'], ['adrenal', 'suprarenal-gland'], ['bladder', 'urinary-bladder'], ['thyroid', 'thyroid-gland'], ['portal vein', 'hepatic-portal-vein'], ['shoulder blade', 'scapula'], ['collarbone', 'clavicle'], ['kneecap', 'patella'], ['shin bone', 'tibia'], ['heel bone', 'calcaneus'], ['jaw', 'mandible'], ['kidneys', 'kidney'], ['c1', 'atlas'], ['c2', 'axis']] as const) { const e = ENTRIES.find((x) => x.id === v); if (e) m.set(normal(k), e.parts.filter((s) => topics.has(s))) }
  names = m; built = topicList.length
  return m
}
export type Hit = { slugs: string[]; title: string; entry?: Entry; group?: (typeof GROUPS)[number]; topic: Topic }
const hit = (slugs: string[]): Hit => { const group = GROUPS.find((g) => g.slugs.filter((s) => topics.has(s)).join() === slugs.join()), t = topics.get(slugs[0]!)!, entry = group ? undefined : entryFor(slugs[0]!); return { slugs, group, entry, topic: t, title: group?.title ?? entry?.title ?? t.name } }
/** Structures named in a sentence, longest names first, then one forgiving search on whatever is left. */
export function find(text: string, max = 3, loose = true): Hit[] {
  const m = index(), out: (Hit & { at: number })[] = [], w = normal(text).split(' ').filter(Boolean)
  for (let n = Math.min(8, w.length); n > 0 && out.length < max; n--) for (let i = 0; i + n <= w.length && out.length < max; i++) {
    const p = w.slice(i, i + n); if (p.includes('|')) continue
    const s = p.join(' '), v = m.get(s) ?? (n > 0 && s.endsWith('s') ? m.get(s.slice(0, -1)) : undefined); if (!v) continue
    out.push({ ...hit(v), at: i }); w.fill('|', i, i + n)
  }
  if (!out.length && loose) { const rest = w.filter((x) => x !== '|' && !STOP.has(x) && !GENERIC.has(x)).join(' '); if (rest.length >= 4) { const t = searchTopics(rest, 1)[0], e = t && entryFor(t.slug); if (t && near(normal(t.name), rest)) out.push({ ...hit(e ? e.parts.filter((s) => topics.has(s)) : [t.slug]), at: 0 }); else if (rest.length > 5) { let best = Math.min(3, Math.floor(rest.length / 5) + 1), v: string[] | undefined; for (const [k, x] of m) if (Math.abs(k.length - rest.length) < best) { const d = dist(rest, k); if (d < best) { best = d; v = x } } if (v) out.push({ ...hit(v), at: 0 }) } } }
  return out.sort((a, b) => a.at - b.at)
}
/** A fuzzy hit counts only when most of the typed letters are really there. */
const near = (name: string, q: string) => { const a = q.split(' '), b = name.split(' '); return a.every((x) => b.some((y) => y.startsWith(x.slice(0, 4)) || (x.length > 5 && y.length > 5 && dist(x, y.slice(0, x.length + 1)) <= 2))) }
function dist(a: string, b: string) { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j]! + 1, c[j - 1]! + 1, p[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c } return p[b.length]! }

export const low = (s: string) => (/^(The )/.test(s) ? 'the ' + s.slice(4) : /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s)
const the = (h: { title: string; group?: unknown }) => (h.group ? low(h.title) : `the ${low(h.title)}`)
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1), an = (s: string) => `${/^[aeiou]/i.test(s) ? 'an' : 'a'} ${s}`
const dot = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`)
const list = (l: string[]) => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)

/** What the library knows about one structure, in two or three sentences. */
export function describe(h: Hit): string {
  if (h.group) return h.group.say
  if (h.entry) return [h.entry.is, h.entry.about].filter(Boolean).join(' ')
  const t = h.topic, k = SYS_LABEL[t.sys].toLowerCase()
  return [`${cap(an(k))} of the ${regionLabel(t.reg).toLowerCase()}.`, t.path.length ? `It belongs to: ${low(t.path.at(-1)!)}.` : '', t.actions.length ? `Main actions: ${list(t.actions.slice(0, 3).map((x) => x.toLowerCase()))}.` : '', t.nerves.length ? `Nerve supply: ${low(list(t.nerves.slice(0, 2)))}.` : '', 'There is no reviewed text for it yet, so this comes from the model\'s own labels.'].filter(Boolean).join(' ')
}
const FACT: { key: keyof Entry; re: RegExp; what: string }[] = [
  { key: 'root', re: /\broots?\b|spinal level|which level/, what: 'roots' }, { key: 'nerve', re: /suppl(y|ies|ied)|innervat|(which|what) nerve|nerve supply/, what: 'nerve supply' }, { key: 'from', re: /\borigin|\barise|come(s)? from|start(s)? (from|at)|where does .* start/, what: 'origin' }, { key: 'to', re: /insert|attach|where does .* end/, what: 'insertion' },
  { key: 'does', re: /what does .* do\b|\baction|\bfunction|\bmove(s|ment)?\b|what .* for\b/, what: 'action' }, { key: 'joins', re: /\bjoint?s?\b.*(with|to)|articulat/, what: 'joints' }, { key: 'clinic', re: /clinic|injur|damag|\btear|\btorn\b|fractur|\bbreak|compress|palsy|important|matter|ward|wrong with|\bpain/, what: 'clinical note' },
]
function fact(h: Hit, f: (typeof FACT)[number]): string | undefined {
  const e = h.entry, v = e?.[f.key] as string | undefined, t = h.topic
  if (v) {
    const T = cap(the(h))
    if (f.key === 'nerve') return `${T} is supplied by the ${low(v)}.`.replace('the the', 'the')
    if (f.key === 'from') return `${T} starts at the ${low(v)}.${e?.to ? ` It inserts on the ${low(e.to)}.` : ''}`
    if (f.key === 'to') return `${T} inserts on the ${low(v)}.${e?.from ? ` It starts at the ${low(e.from)}.` : ''}`
    if (f.key === 'root') return `${T} carries ${v}.`
    return dot(v)
  }
  if (f.key === 'nerve' && t.nerves.length) return `${cap(the(h))} is supplied by the ${low(list(t.nerves.slice(0, 2)))}.`
  if (f.key === 'does' && t.actions.length) return `${cap(the(h))} mainly does this: ${list(t.actions.slice(0, 4).map((x) => x.toLowerCase()))}.`
  if (h.group && (f.key === 'clinic' || f.key === 'does')) return h.group.say
}
const follow = (h: Hit): Chip[] => [h.entry?.nerve ? { label: 'Which nerve supplies it?', say: 'Which nerve supplies it?' } : h.entry?.clinic ? { label: 'Why does it matter on the ward?', say: 'Why does it matter clinically?' } : { label: 'What is next to it?', say: 'What is next to it?' }, { label: 'Find it on a scan', say: 'Find it on a scan' }, h.group ? { label: 'Quiz me on these', say: `Quiz me on ${low(h.title)}` } : { label: 'Add to my cards', say: 'Add it to my cards' }]
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'], WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const pad = (n: number) => String(n).padStart(2, '0')
/** "12 March", "March 12th", "in 3 weeks", "2027-03-12" */
export function dateIn(s: string, now: Date): string | undefined {
  const d = new Date(now); d.setHours(12, 0, 0, 0); const out = (x: Date) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
  const i = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (i) return i[0]
  const r = s.match(/in (\d+|a|two|three|four|six) (day|week|month)s?/); if (r) { const n = ({ a: 1, two: 2, three: 3, four: 4, six: 6 } as Record<string, number>)[r[1]!] ?? +r[1]!; if (r[2] === 'month') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + n * (r[2] === 'week' ? 7 : 1)); return out(d) }
  const m = MONTHS.findIndex((x) => new RegExp(`\\b${x.slice(0, 3)}(${x.slice(3)})?\\b`).test(s)), n = +(s.match(/\b(\d{1,2})(st|nd|rd|th)?\b/)?.[1] ?? 0); if (m < 0 || n < 1 || n > 31) return
  const x = new Date(now.getFullYear(), m, n, 12); if (x.getMonth() !== m) return; if (x < d) x.setFullYear(x.getFullYear() + 1); return out(x)
}
const say = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
export const greet = (c: Ctx, e: Pick<Env, 'due' | 'weak'>): Chip[] => {
  const n = low((c.ref && (entryFor(c.ref)?.title ?? topics.get(c.ref)?.name)) || c.title)
  if (c.kind === 'atlas' && c.ref) return [{ label: `Explain the ${n.replace(/ muscle$/, '')}`, say: 'Explain it' }, { label: 'What is next to it?', say: 'What is next to it?' }, { label: 'Find it on a scan', say: 'Find it on a scan' }, { label: `Quiz me on this region`, say: 'Quiz me on this region' }]
  if (c.kind === 'scan') return [c.ref ? { label: `Explain the ${n}`, say: 'Explain it' } : { label: 'Why is the right on the left?', say: 'Why is right on the left of the image?' }, { label: 'What are Hounsfield units?', say: 'What are Hounsfield units?' }, { label: 'What is windowing?', say: 'What is windowing?' }]
  if (c.kind === 'physio') return [{ label: 'Explain what this shows', say: 'Explain what this shows' }, { label: 'What is the model based on?', say: 'What is this model based on?' }]
  if (c.kind === 'case') return [{ label: 'What should I look for?', say: 'What should I look for?' }, { label: 'How do I read this scan?', say: 'What is windowing?' }]
  return [{ label: 'Show me the rotator cuff', say: 'Show me the rotator cuff' }, { label: `Quiz me on the ${regionLabel(e.weak).toLowerCase()}`, say: `Quiz me on the ${regionLabel(e.weak).toLowerCase()}` }, { label: 'What should I study next?', say: 'What should I study next?' }, { label: 'Peel down to the vessels', say: 'Peel down to the vessels' }]
}

export async function think(raw: string, c: Ctx, e: Env): Promise<Say> {
  const s = ` ${raw.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'").replace(/[^a-z0-9'\- ]+/g, ' ').replace(/\s+/g, ' ').trim()} `, has = (re: RegExp) => re.test(s)
  if (!s.trim()) return { text: 'Ask me about any structure, scan or your study plan.' }
  if (/^ (hi|hello|hey|good (morning|evening|afternoon))\b/.test(s) && s.split(' ').length < 6) return { text: 'Hello. Name a structure and I will bring it up, or ask me to test you.', chips: greet(c, e) }
  if (/^ (thanks|thank you|great|perfect|ok|okay|cool|nice)( .{0,12})? $/.test(s)) return { text: 'Any time. Want to go on?', chips: greet(c, e).slice(0, 3) }
  if (has(/\bwhat can you do\b|^ help $/)) return { text: 'I can move the 3D body, open scans at the right slice, explain any structure in the library, quiz you here in the chat, and change your study plan. Try one:', chips: greet({ kind: 'page', title: '' }, e) }
  // someone's own health is not a study question
  if (has(/\b(i have|i've got|i feel|my (chest|head|back|stomach|arm|leg|heart|mother|father|son|daughter|own|doctor)|should i take|am i (having|ill|sick)|diagnose me)\b/) && has(/pain|hurt|lump|bleed|ache|scan|symptom|numb|dizz|fever|swell|take|ill|sick|diagnos/)) return { text: 'I teach anatomy and cannot assess a person. If this is about you or someone close, please contact a doctor. If it is sudden or severe, call your local emergency number now.' }

  // ---- study plan
  if (has(/\b(exam|test day|finals)\b/) && has(/\b(is|on|moved?|change|set|in \d|in (a|two|three|four|six))\b/)) { const d = dateIn(s, e.now); if (d) return new Date(`${d}T12:00`) > e.now ? { text: `Your exam is set to ${say(d)}. I rebuilt the days before it.`, did: 'Study plan rebuilt', act: [{ t: 'plan', do: 'exam', date: d }], chips: [{ label: 'See the plan', href: '/plan' }] } : { text: 'That date has passed. Which day is the exam?' } }
  const mins = s.match(/(\d{1,3}) ?(min|minutes|mins)\b/); if (mins && has(/a day|per day|daily|every day|each day|study|only have/)) { const n = Math.min(120, Math.max(10, Math.round(+mins[1]! / 5) * 5)); return { text: `Done. Each study day is now ${n} minutes. Reviews still come first.`, did: `Plan set to ${n} minutes a day`, act: [{ t: 'plan', do: 'minutes', n }], chips: [{ label: 'See the plan', href: '/plan' }] } }
  const wd = WEEK.findIndex((x) => s.includes(x)); if (wd >= 0 && has(/\brest|\boff\b|free|no study|don't study/)) return { text: `${cap(WEEK[wd]!)}s are rest days from now on.`, did: 'Study plan rebuilt', act: [{ t: 'plan', do: 'rest', day: wd }], chips: [{ label: 'See the plan', href: '/plan' }] }
  if (has(/\b(no time|too busy|can't study|cannot study|skip|move|push|postpone)\b.*\b(today|tonight)\b|\btoday\b.*\b(tomorrow|later)\b/)) return { text: 'I moved what was left today to your next study day. Your streak stays if you do even one card.', did: "Moved today's tasks", act: [{ t: 'plan', do: 'skip-today' }], chips: [{ label: 'See the plan', href: '/plan' }, { label: 'Do one card now', href: '/practice/cards' }] }
  if (has(/what (should|do) i (study|do|learn)|what('s| is) next|study next|my plan|where (do|should) i start|today's plan/) && !has(/next to/)) return { text: `${e.left ? `You have ${e.left} minutes left today${e.next ? `, starting with ${low(e.next)}` : ''}.` : 'Today is done.'} ${e.due ? `${e.due} cards are due. ` : ''}Your weakest focus is the ${regionLabel(e.weak).toLowerCase()}, and the exam is in ${e.days} days.`, chips: [e.due ? { label: `Review ${e.due} cards`, href: '/practice/cards' } : { label: 'See the plan', href: '/plan' }, { label: `Quiz me on the ${regionLabel(e.weak).toLowerCase()}`, say: `Quiz me on the ${regionLabel(e.weak).toLowerCase()}` }, { label: 'I have no time today', say: 'I have no time today' }] }
  if (has(/(what|where).*(weak|worst|get wrong|keep (getting|missing)|mistakes)|my mistakes/)) return e.missed.length ? { text: `You keep missing ${list(e.missed.slice(0, 4).map(low))}. Your weakest focus region is the ${regionLabel(e.weak).toLowerCase()}.`, chips: [{ label: 'Practise what I missed', href: '/practice/run?mode=mistakes' }, { label: 'See all of them', href: '/practice/mistakes' }] } : { text: `Nothing is outstanding. Your weakest focus region is the ${regionLabel(e.weak).toLowerCase()}.` }

  const here = c.kind === 'plate' ? (c.detail ? find(c.detail)[0] : undefined) : c.ref && topics.has(c.ref) ? hit(((x) => (x ? x.parts.filter((p) => topics.has(p)) : [c.ref!]))(entryFor(c.ref))) : undefined, hits = find(s), it = hits[0] ?? (has(/\b(it|its|this|that|these|those|them|here)\b/) || s.trim().split(' ').length <= 3 ? here : undefined), reg = regionIn(s)
  // ---- quiz
  if (has(/\b(quiz|test|examine|ask) me\b|\bquiz\b|\bquestion me\b/)) {
    const g = hits[0]; if (g && g.slugs.length > 2 && g.group) return { text: `${g.title}: ${Math.min(5, g.slugs.length)} questions.`, act: [{ t: 'quiz', title: g.title, slugs: g.slugs }] }
    const r = reg ?? (has(/this|here|region/) && here ? here.topic.reg : undefined) ?? g?.topic.reg ?? e.weak
    return { text: `${regionLabel(r)}, five questions.${!reg && !g && !here ? ' I picked your weakest focus region.' : ''}`, act: [{ t: 'quiz', title: regionLabel(r), region: r }] }
  }
  // ---- cards
  if (has(/\bcards?\b/) && has(/\badd|make|save|turn|create\b/)) return it ? { text: `${it.title} is in your cards. You will see it for the first time in your next review.`, did: 'Card added', act: [{ t: 'card', slug: it.slugs[0]! }], chips: [{ label: 'Review cards now', href: '/practice/cards' }] } : { text: 'Which structure should the card be about? Tap one, or name it.' }
  if (has(/\b(review|due)\b.*\bcards?\b|\bcards?\b.*\b(review|due)\b/)) return { text: e.due ? `${e.due} cards are due. About ${Math.max(1, Math.round(e.due * 0.25))} minutes.` : 'No cards are due right now.', chips: [{ label: e.due ? 'Start the review' : 'All my cards', href: e.due ? '/practice/cards' : '/practice/cards?all=1' }] }

  // ---- images
  for (const q of ABOUT_SCANS) if (has(q.re)) return { text: q.text, chips: q.chips }
  if (has(/\b(scan|ct|mri|mr|x-ray|xray image|radiograph|slice)s?\b/) && !(has(/x-ray/) && has(/view|mode|see through/))) {
    if (it) {
      const m = await e.scans(), hs = it.slugs.concat(it.topic.slug).flatMap((x) => m.get(x) ?? []), h = c.kind === 'scan' ? (hs.find((x) => x.scan === c.detail) ?? hs[0]) : hs[0]
      if (h) return { text: `Here is ${the(it)} on the ${low(e.scanName(h.scan))}. ${it.entry?.scan ? dot(it.entry.scan) : 'It is highlighted in every plane.'}`, did: `Opened the ${low(e.scanName(h.scan))}`, act: [{ t: 'go', href: `/scans/${h.scan}?l=${h.label}` }], chips: [{ label: 'Back to 3D', say: `Show me ${the(it)}` }, { label: 'What is next to it?', say: `What is next to ${the(it)}?` }, { label: 'Quiz me on this scan', href: `/practice/run?mode=scan&scan=${h.scan}` }] }
      return { text: `${cap(the(it))} is not labelled on any of the scans here. It may be too small for the resolution, or outside the labelled set. I can show it in 3D instead.`, chips: [{ label: 'Show it in 3D', say: `Show me ${the(it)}` }] }
    }
    const r = reg, i = SCANS.find((x) => x.region === r) ?? (has(/\bbrain\b/) ? SCANS.find((x) => x.id === 'brain-lobes') : undefined); if (i) return { text: `${i.title}. ${dot(i.about)}`, did: `Opened the ${low(i.title)}`, act: [{ t: 'go', href: `/scans/${i.id}` }] }
    if (has(/\bopen|show|go to\b/)) return { text: 'Which part of the body? These are the scans you can open.', chips: SCANS.slice(0, 4).map((x) => ({ label: x.title, href: `/scans/${x.id}` })) }
  }
  // ---- physiology and cases
  const les = LESSONS.find((l) => normal(s).includes(normal(l.title)) || s.includes(l.id.replace(/-/g, ' '))) ?? (c.kind === 'physio' && !hits.length ? LESSONS.find((l) => l.id === c.ref) : undefined)
  if (les) { const m = MODELS[les.id]!; if (has(/based on|equation|model|source|real/)) return { text: `${dot(m.basis)} It is a teaching model, not patient data.` }; return { text: [dot(les.about), ...m.steps.slice(0, 2).map((x) => x.text)].join('\n\n'), chips: c.kind === 'physio' && c.ref === les.id ? m.steps.slice(2, 4).map((x) => ({ label: x.title, say: x.title })) : [{ label: 'Open the lesson', href: `/physiology/${les.id}` }] } }
  if (c.kind === 'physio' || c.kind === 'case') { const step = c.kind === 'physio' ? MODELS[c.ref ?? '']?.steps.find((x) => normal(s).includes(normal(x.title))) : undefined; if (step) return { text: step.text } }
  const cs = CASES.find((x) => x.id === c.ref && c.kind === 'case'); if (cs) { const w = cs.options.find((o) => s.includes(o.t.toLowerCase().slice(0, 14))); if (w) return { text: `${w.why}${w.ok ? `\n\n${cs.teach[0] ?? ''}` : ''}` }; if (!hits.length) return { text: `Start with one question: what is not symmetrical, or not there on the slices above and below? ${cs.near > 20 ? 'Look over a longer stretch, not one slice.' : 'Then check whether it pushes things aside or just sits there.'} I will not name the answer before you do.` } }

  // ---- steer the body
  const bandTo = (): [number, string] | undefined => has(/\bskin\b/) && has(/back|again|on|put/) ? [0, 'Skin is back on.'] : has(/skeleton|\bbones?\b/) ? [7, 'Only the skeleton is left.'] : has(/organs?|viscera/) ? [6, 'Muscles, vessels and nerves are off, so the organs lie open.'] : has(/\bnerves\b/) ? [5, 'Down to the nerves. Muscles and vessels are off.'] : has(/vessels?|arter(y|ies)|veins/) ? [4, 'Muscles are off. These are the vessels in place.'] : has(/deep/) ? [3, 'Superficial muscles are off. This is the deep layer.'] : has(/muscles?/) ? [2, 'Skin and fascia are off. This is the superficial muscle layer.'] : undefined
  if (has(/\b(peel|strip|dissect|layer|down to|remove the (skin|muscles)|take off)\b/)) { const b = bandTo() ?? (has(/muscles/) ? [4, 'Muscles are off.'] as [number, string] : has(/skin/) ? [2, 'Skin and fascia are off.'] as [number, string] : undefined); if (b) return { text: b[1], did: 'Peeled the body', act: [{ t: 'peel', to: has(/remove the muscles|take off the muscles/) ? 4 : has(/(remove|take off) (the )?skin/) ? 2 : b[0] }], chips: [{ label: 'One layer deeper', say: b[0] < 7 ? `Peel down to the ${['skin', 'muscles', 'muscles', 'deep muscles', 'vessels', 'nerves', 'organs', 'skeleton'][b[0] + 1]}` : 'Reset the view' }, { label: 'Reset the view', say: 'Reset the view' }] } }
  if (has(/\breset|start over|whole body|show everything|bring .* back\b/)) return { text: 'Back to the whole body.', did: 'View reset', act: [{ t: 'reset' }] }
  if (has(/\b(turn|rotate|spin|view|look|from|flip)\b/) && !hits.length) { const y: [RegExp, number, number, string][] = [[/behind|the back\b|posterior|turn (it )?around|\bback\b/, Math.PI, 0.05, 'from behind'], [/above|\btop\b|superior/, 0, 1.2, 'from above'], [/below|underneath|inferior/, 0, -1.1, 'from below'], [/\bleft\b/, Math.PI / 2, 0.05, "from the body's left"], [/\bright\b/, -Math.PI / 2, 0.05, "from the body's right"], [/front|anterior/, 0, 0.05, 'from the front']], f = y.find((x) => has(x[0])); if (f) return { text: `You are now looking ${f[3]}.`, did: 'Turned the body', act: [{ t: 'turn', yaw: f[1], pitch: f[2] }] } }
  if (has(/\b(x-?ray|see through|transparent|fade)\b/)) return { text: 'Everything except your selection is faint now. Ask again to switch it back.', did: 'X-ray view', act: [{ t: 'xray' }] }
  if (has(/\b(cut|section|slice|cross.?section)\b/)) { const a = has(/coronal/) ? 'y' : has(/sagittal|half|middle/) ? 'x' : 'z'; return { text: `${{ z: 'Axial', y: 'Coronal', x: 'Sagittal' }[a]} cut. Drag the slider to move the plane.`, did: 'Cut the body', act: [{ t: 'cut', axis: a }] } }
  const sys = ([[/\bmuscles\b/, 'muscles'], [/\barteries\b/, 'arteries'], [/\bveins\b/, 'veins'], [/\bnerves\b/, 'nerves'], [/\bbones\b|\bskeleton\b/, 'skeleton'], [/\borgans\b/, 'organs'], [/\blymph/, 'lymph'], [/\bligaments\b|\bjoints\b/, 'joints']] as [RegExp, string][]).find((x) => has(x[0]))
  if (sys && !hits.length && has(/\b(hide|show|only|remove|just)\b/)) { const off = has(/\b(hide|remove)\b/), only = has(/\b(only|just)\b/); return { text: off ? `${cap(sys[1] === 'skeleton' ? 'bones' : sys[1])} are hidden.` : only ? `Only the ${sys[1] === 'skeleton' ? 'bones' : sys[1]} are left${reg ? ` in the ${regionLabel(reg).toLowerCase()}` : ''}.` : `${cap(sys[1] === 'skeleton' ? 'bones' : sys[1])} are shown.`, did: 'Changed what is visible', act: [...(reg ? [{ t: 'region', r: reg } as Act] : []), { t: 'system', id: sys[1], on: !off, only }], chips: [{ label: 'Reset the view', say: 'Reset the view' }] } }

  // ---- about structures
  if (hits.length > 1 && has(/difference|compare|versus|\bvs\b|\bor\b|tell apart|\band\b.*(differ|same)/)) { const [a, b] = hits as [Hit, Hit], row = (h: Hit) => `${h.title}: ${h.entry ? [h.entry.is.split('. ')[0], h.entry.nerve && `Nerve: ${low(h.entry.nerve)}`, h.entry.does && `Action: ${low(h.entry.does.split(';')[0]!)}`].filter(Boolean).map((x) => dot(String(x))).join(' ') : describe(h)}`; return { text: `${row(a)}\n\n${row(b)}`, did: 'Both are highlighted', act: [{ t: 'show', slugs: [...a.slugs, ...b.slugs], xray: true }], chips: [{ label: `Only ${low(a.title)}`, say: `Isolate the ${low(a.title)}` }, { label: `Only ${low(b.title)}`, say: `Isolate the ${low(b.title)}` }] } }
  if (it) {
    if (has(/next to|near|neighbou?r|beside|around it|relation|adjacent|between|in front of|behind/)) return { text: '', act: [{ t: 'show', slugs: it.slugs, xray: false }], did: 'near', chips: [{ label: 'Isolate it', say: `Isolate ${the(it)}` }, { label: 'Find it on a scan', say: `Find ${the(it)} on a scan` }] }
    if (has(/\bhide|remove\b/)) return { text: `${cap(the(it))} is hidden. Undo brings it back.`, did: 'Hidden', act: [{ t: 'hide', slugs: it.slugs }] }
    if (has(/\bisolate|only|just|alone|on its own\b/)) return { text: `Only ${the(it)} is left. ${describe(it).split('. ')[0]}.`.replace('..', '.'), did: 'Isolated', act: [{ t: 'show', slugs: it.slugs, isolate: true }], chips: follow(it) }
    const f = FACT.find((x) => has(x.re)), v = f && fact(it, f), move: Act[] = c.ref && it.slugs.includes(c.ref) ? [] : [{ t: 'show', slugs: it.slugs, xray: true }]
    if (f && v) return { text: v, act: move, did: move.length ? `Showing ${the(it)}` : undefined, chips: follow(it).filter((x) => !(f.key === 'nerve' && x.label.startsWith('Which'))) }
    if (f && !v) return { text: `The library has no reviewed ${f.what} for ${the(it)} yet. ${describe(it)}`, act: move, chips: follow(it) }
    return { text: describe(it), did: move.length ? `Showing ${the(it)}` : undefined, act: move, chips: follow(it) }
  }
  if (reg && has(/\bshow|open|go|see|take|zoom|focus\b/)) return { text: `This is the ${regionLabel(reg).toLowerCase()}. Tap anything to name it.`, did: `Went to the ${regionLabel(reg).toLowerCase()}`, act: [{ t: 'region', r: reg }], chips: [{ label: 'Quiz me here', say: `Quiz me on the ${regionLabel(reg).toLowerCase()}` }, { label: 'Only the vessels', say: 'Show only the arteries' }] }
  if (has(/\bfocus|weak|concentrate\b/) && reg) return { text: `${regionLabel(reg)} is in your focus now.`, did: 'Study plan rebuilt', act: [{ t: 'plan', do: 'focus', r: reg }] }
  if (has(/\b(it|this|that)\b/) && !here) return { text: 'Nothing is selected yet. Tap a structure, or tell me its name.', chips: greet(c, e) }
  return { text: "I can't answer that from the library in this preview. The finished tutor will use a language model limited to reviewed content. I can do these now:", chips: greet(c.kind === 'case' ? { kind: 'page', title: '' } : c, e) }
}
