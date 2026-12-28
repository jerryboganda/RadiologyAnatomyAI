import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { type Ctx, dateIn, type Env, find, GROUPS, think } from '../src/tutor/brain'
import { ingest, topics } from '../src/lib/body'

beforeAll(() => ingest(JSON.parse(readFileSync('public/data/body/structures.json', 'utf8'))))
const page: Ctx = { kind: 'page', title: 'Today' }, supra: Ctx = { kind: 'atlas', title: 'Supraspinatus muscle', ref: 'supraspinatus-muscle' }
const env: Env = { now: new Date(2026, 11, 28, 10), due: 12, weak: 'neck', exam: '2027-02-12', days: 46, minutes: 35, left: 31, next: 'Review 12 cards', missed: ['Azygos vein', 'Ulnar nerve'], scans: async () => new Map([['liver', [{ scan: 'abdomen', label: 5 }]]]), scanName: () => 'Abdomen CT with contrast' }
const ask = (s: string, c = page) => think(s, c, env), act = async (s: string, c = page) => (await ask(s, c)).act?.[0]

describe('tutor', () => {
  it('only groups structures that exist', () => { for (const g of GROUPS) expect(g.slugs.filter((s) => !topics.has(s)), g.title).toEqual([]) })
  it('finds what people name', () => {
    const first = (s: string) => find(s)[0]?.slugs[0]
    expect(first('show me the rotator cuff')).toBe('supraspinatus-muscle'); expect(first('where is the biceps?')).toMatch(/biceps-brachii/); expect(first('what does the LAD supply')).toMatch(/interventricular/)
    expect(first('find the supraspinatus muscle please')).toBe('supraspinatus-muscle'); expect(first('explain the suprspinatus')).toBe('supraspinatus-muscle'); expect(first('median nerve')).toBe('median-nerve'); expect(first('explain photosynthesis')).toBeUndefined(); expect(first('who won the world cup')).toBeUndefined()
    expect(find('difference between piriformis and gluteus medius').length).toBe(2)
  })
  it('answers facts from the library', async () => {
    expect((await ask('Which nerve supplies the deltoid?')).text).toMatch(/axillary nerve/i); expect((await ask('Which nerve supplies it?', supra)).text).toMatch(/suprascapular/i)
    expect((await ask('Where does the supraspinatus insert?')).text).toMatch(/greater tubercle/i); expect((await ask('What does the soleus do?')).text.length).toBeGreaterThan(20); expect((await ask('Why does it matter clinically?', supra)).text).toMatch(/subacromial/)
    expect((await ask('What is the difference between piriformis and gluteus medius?')).text).toMatch(/Piriformis:[\s\S]*Gluteus medius:/)
  })
  it('steers the viewers', async () => {
    expect(await act('Show me the liver')).toMatchObject({ t: 'show', slugs: ['liver'] }); expect(await act('Isolate the femur')).toMatchObject({ t: 'show', isolate: true }); expect(await act('Peel down to the vessels')).toEqual({ t: 'peel', to: 4 }); expect(await act('Only the skeleton')).toMatchObject({ t: 'system', only: true })
    expect(await act('Turn to the back')).toMatchObject({ t: 'turn', yaw: Math.PI }); expect(await act('Cut the body coronally')).toEqual({ t: 'cut', axis: 'y' }); expect(await act('Find the liver on a scan')).toEqual({ t: 'go', href: '/scans/abdomen?l=5' }); expect((await ask('Find it on a scan', supra)).text).toMatch(/not labelled/)
    expect(await act('Show me the pelvis')).toEqual({ t: 'region', r: 'pelvis' }); expect(await act('Hide the diaphragm')).toMatchObject({ t: 'hide' }); expect(await act('reset the view')).toEqual({ t: 'reset' })
  })
  it('quizzes on a group, a region or the weakest region', async () => {
    expect(await act('Quiz me on the rotator cuff')).toMatchObject({ t: 'quiz', title: 'The rotator cuff' }); expect(await act('test me on the thorax')).toMatchObject({ t: 'quiz', region: 'thorax' }); expect(await act('quiz me')).toMatchObject({ t: 'quiz', region: 'neck' }); expect(await act('Quiz me on this region', supra)).toMatchObject({ t: 'quiz', region: 'upper-limb' })
  })
  it('changes the plan', async () => {
    expect(await act('I have no time today')).toEqual({ t: 'plan', do: 'skip-today' }); expect(await act('I can study 45 minutes a day')).toEqual({ t: 'plan', do: 'minutes', n: 45 }); expect(await act('Make Friday a rest day')).toEqual({ t: 'plan', do: 'rest', day: 5 }); expect(await act('My exam is on 20 March')).toEqual({ t: 'plan', do: 'exam', date: '2027-03-20' })
    expect(await act('add it to my cards', supra)).toEqual({ t: 'card', slug: 'supraspinatus-muscle' }); expect((await ask('What should I study next?')).text).toMatch(/12 cards.*neck.*46 days/s)
    expect(dateIn('in 3 weeks', env.now)).toBe('2027-01-18'); expect(dateIn('31 february', env.now)).toBeUndefined()
  })
  it('knows its limits', async () => {
    expect((await ask('I have chest pain')).text).toMatch(/contact a doctor/); expect((await ask('What is the capital of France?')).text).toMatch(/can't answer/); expect((await ask('')).text.length).toBeGreaterThan(5); expect((await ask('what is this?')).text).toMatch(/Nothing is selected/)
    expect((await ask('why is right on the left of the image?')).text).toMatch(/feet/); expect((await ask('What are Hounsfield units?')).text).toMatch(/Water is 0/)
  })
})
