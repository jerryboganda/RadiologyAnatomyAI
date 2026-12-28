/** Prices, card checks and the simulated till. No card number is stored or sent anywhere. */
import { SCANS } from './scans'
import { LESSONS } from '../content/lessons'

/** Placeholder prices in US dollars, one place to change them. */
export const PRICE = { month: 12, year: 96 } as const
export type Cycle = keyof typeof PRICE
export const money = (n: number) => `$${n.toFixed(2)}`
export const perMonth = (c: Cycle) => (c === 'year' ? PRICE.year / 12 : PRICE.month)
export const saving = Math.round(100 * (1 - PRICE.year / (PRICE.month * 12)))

/** The only numbers the prototype accepts, so nobody can type a real card into it by mistake. */
export const TEST_CARDS = [
  { num: '4242424242424242', label: 'Accepted', then: 'ok' },
  { num: '4000000000000002', label: 'Declined', then: 'declined' },
  { num: '5200000000003159', label: 'Bank asks first', then: 'bank' },
] as const
export const digits = (s: string) => s.replace(/\D/g, '')
export const group = (s: string) => digits(s).slice(0, 19).replace(/(.{4})(?=.)/g, '$1 ')
export const brand = (s: string) => { const d = digits(s); return /^4/.test(d) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(d) ? 'Mastercard' : /^3[47]/.test(d) ? 'American Express' : '' }
export function luhn(s: string) { const d = digits(s); let t = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]!; if (i % 2) { n *= 2; if (n > 9) n -= 9 } t += n } return d.length >= 12 && t % 10 === 0 }
export const expiry = (s: string) => { const d = digits(s).slice(0, 4), m = d.length === 1 && +d > 1 ? `0${d}` : d; return m.length > 2 ? `${m.slice(0, 2)} / ${m.slice(2)}` : m }

export type CardForm = { name: string; num: string; exp: string; cvc: string }
/** One message per field, in the order the fields appear. */
export function checkCard(f: CardForm, now = new Date()) {
  const e: Partial<Record<keyof CardForm, string>> = {}, d = digits(f.num), x = digits(f.exp), m = +x.slice(0, 2), y = 2000 + +x.slice(2)
  if (f.name.trim().length < 2) e.name = 'Enter the name as it is on the card.'
  if (!d) e.num = 'Enter the card number.'
  else if (!luhn(d)) e.num = d.length < 15 ? 'This number is too short.' : 'One of these digits is wrong.'
  else if (!TEST_CARDS.some((t) => t.num === d)) e.num = 'Only the test cards work in this prototype. Please do not enter a real one.'
  if (x.length < 4) e.exp = 'Enter month and year.'
  else if (m < 1 || m > 12) e.exp = 'The month goes from 01 to 12.'
  else if (y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth() + 1)) e.exp = 'This card has expired.'
  if (!/^\d{3,4}$/.test(f.cvc)) e.cvc = 'Three digits, on the back.'
  return e
}
export const nextDate = (c: Cycle, from = new Date()) => { const d = new Date(from); if (c === 'year') d.setFullYear(d.getFullYear() + 1); else { const day = d.getDate(); d.setMonth(d.getMonth() + 1); if (d.getDate() !== day) d.setDate(0) } return d }
export const longDate = (d: Date | string) => new Date(typeof d === 'string' ? `${d}T12:00:00` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

const free = SCANS.filter((s) => !s.pro).length, freeL = LESSONS.filter((l) => !l.pro).length
export const COMPARE: { what: string; free: string | boolean; pro: string | boolean }[] = [
  { what: 'The 3D body, all 3,871 structures', free: true, pro: true }, { what: 'Labelled CT and MRI studies', free: `${free} of ${SCANS.length}`, pro: `All ${SCANS.length}` },
  { what: 'Physiology lessons', free: `${freeL} of ${LESSONS.length}`, pro: `All ${LESSONS.length}` }, { what: 'Dissection plates and cases', free: true, pro: true },
  { what: 'Quizzes, flashcards and study plan', free: true, pro: true }, { what: __PREVIEW__ ? 'Tutor and voice mode' : 'Tutor', free: true, pro: true },
  // these two exist only as a simulation until the desktop apps are built
  ...(__PREVIEW__ ? [{ what: 'Saved for offline', free: 'The 3D body', pro: 'Everything' }] : []),
]
