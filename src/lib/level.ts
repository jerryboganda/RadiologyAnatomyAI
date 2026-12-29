/** Who somebody is decides what they see first: the body for students, pictures for trainees, hard cases for consultants. */
import type { Region } from './body'
import type { Mode } from './exams'

export type Path = 'student' | 'trainee' | 'consultant'
const OTHERS = ['Radiographer', 'Nurse or midwife', 'Physiotherapist', 'Dentistry student', 'Teacher', 'Curious person'], TRAINEE = 'Radiology trainee'
/** The first choice at sign-up. A trainee also says the year. */
export const KINDS = __PREVIEW__ ? ['Medical student', 'Resident or fellow', ...OTHERS] : ['Medical student', TRAINEE, 'Consultant radiologist', ...OTHERS]
export const YEARS = ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Fellow'], FELLOW = 'Radiology fellow'
export const stageOf = (kind: string, year: string) => (kind !== TRAINEE || !year ? kind : year === 'Fellow' ? FELLOW : `${TRAINEE}, ${year.toLowerCase()}`)
export const kindOf = (stage: string) => (stage === FELLOW || stage.startsWith(TRAINEE) ? TRAINEE : stage)
export const yearOf = (stage: string) => (stage === FELLOW ? 'Fellow' : (YEARS.find((y) => stage.endsWith(y.toLowerCase())) ?? ''))
export const STAGES = __PREVIEW__ ? KINDS : KINDS.flatMap((k) => (k === TRAINEE ? YEARS.map((y) => stageOf(k, y)) : [k]))
/** People who joined before the years existed are trainees too. */
export const levelOf = (stage: string): Path => (stage.startsWith('Consultant') ? 'consultant' : /^(Radiology (trainee|fellow)|Resident or fellow)/.test(stage) ? 'trainee' : 'student')
/** Which first page somebody gets. The preview has no exams and no server, so everybody sees the body there. */
export const pathOf = (stage: string): Path => (__PREVIEW__ ? 'student' : levelOf(stage))
/** First and second year: core cases, and the body beside them. */
export const early = (stage: string) => /year [12]$/.test(stage)

export const GOALS: Record<Path, string[]> = { student: ['Pass an anatomy exam', 'Read scans with confidence', 'Refresh what I once knew', 'Prepare for surgery'], trainee: ['Pass a radiology exam', 'Read scans with confidence', 'Report faster', 'Fill the gaps in one area'], consultant: ['Stay sharp in my own field', 'Refresh another field', 'Practise hard cases', 'Teach others'] }
/** What somebody works towards, and the kinds of practice that come closest. Strata has no link with any of these exams. */
export type Target = { id: string; t: string; modes: Mode[] }
export const TARGETS: Target[] = [
  { id: 'frcr1', t: 'FRCR Part 1, anatomy', modes: ['spot', 'read'] }, { id: 'frcr2a', t: 'FRCR Part 2A', modes: ['best', 'read', 'best'] }, { id: 'frcr2b', t: 'FRCR Part 2B', modes: ['short', 'oral', 'rapid', 'long'] },
  { id: 'edir', t: 'EDiR', modes: ['best', 'short', 'long'] }, { id: 'abr', t: 'ABR Core', modes: ['best', 'read', 'spot'] }, { id: 'other', t: 'Another radiology exam', modes: ['best', 'rapid', 'short', 'oral'] }, { id: 'none', t: 'No exam', modes: ['best', 'long', 'rapid', 'oral'] },
]
export const targetOf = (id: string | undefined, path: Path = 'trainee') => TARGETS.find((t) => t.id === id) ?? TARGETS.find((t) => t.id === (path === 'consultant' ? 'none' : 'other'))!

const PART: Record<string, Region[]> = { Chest: ['thorax'], 'Bones and joints': ['upper-limb', 'lower-limb'], Abdomen: ['abdomen'], 'Brain and spine': ['head', 'back'], 'Head and neck': ['neck', 'head'], Breast: ['thorax'], Heart: ['thorax'], Vessels: ['thorax', 'abdomen'], Children: ['thorax', 'upper-limb'], Emergency: ['thorax', 'abdomen'], Women: ['pelvis'], 'Urinary tract': ['abdomen', 'pelvis'] }
export const SPECIALTIES = Object.keys(PART)
/** The parts of the body behind a field, so that the 3D body supports what somebody reads. */
export const regionsFor = (subs: string[]): Region[] => { const l = [...new Set(subs.flatMap((s) => PART[s] ?? []))]; return l.length ? l : ['thorax', 'abdomen', 'head'] }
