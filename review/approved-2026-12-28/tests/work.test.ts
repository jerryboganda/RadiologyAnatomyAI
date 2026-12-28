import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { brand, checkCard, expiry, group, luhn, nextDate, TEST_CARDS } = await import('../src/lib/billing')
const { diff } = await import('../src/lib/diff')

const good = { name: 'Amira Haddad', num: '4242 4242 4242 4242', exp: '09 / 29', cvc: '123' }, now = new Date('2026-12-28T12:00:00')
describe('checkout', () => {
  it('accepts every test card and nothing else', () => {
    for (const t of TEST_CARDS) { expect(luhn(t.num), t.label).toBe(true); expect(checkCard({ ...good, num: group(t.num) }, now)).toEqual({}) }
    expect(checkCard({ ...good, num: '4111 1111 1111 1111' }, now).num).toMatch(/test cards/)
    expect(checkCard({ ...good, num: '4242 4242 4242 4241' }, now).num).toMatch(/digits is wrong/)
    expect(checkCard({ ...good, num: '4242' }, now).num).toMatch(/too short/)
  })
  it('knows an expired card from one that ends this month', () => {
    expect(checkCard({ ...good, exp: '11 / 26' }, now).exp).toMatch(/expired/)
    expect(checkCard({ ...good, exp: '12 / 26' }, now).exp).toBeUndefined()
    expect(checkCard({ ...good, exp: '13 / 29' }, now).exp).toMatch(/01 to 12/)
  })
  it('formats as you type', () => { expect(group('42424242424')).toBe('4242 4242 424'); expect(expiry('9')).toBe('09'); expect(expiry('0929')).toBe('09 / 29'); expect(brand('52')).toBe('Mastercard') })
  it('renews a month later even from the 31st', () => { expect(nextDate('month', new Date(2027, 0, 31)).getMonth()).toBe(1); expect(nextDate('year', new Date(2026, 11, 28)).getFullYear()).toBe(2027) })
})
describe('text changes', () => {
  const back = (a: string, b: string) => { const d = diff(a, b); return [d.filter((x) => x.k !== 'in').map((x) => x.t).join(''), d.filter((x) => x.k !== 'out').map((x) => x.t).join('')].map((s) => s.trim().replace(/\s+/g, ' ')) }
  it('can rebuild both versions from the difference', () => {
    const a = "Two heads that cross both the shoulder and the elbow. The long head's tendon runs through the shoulder joint itself.", b = 'Two heads that cross both the shoulder and the elbow. The tendon of the long head runs through the shoulder joint itself, inside its own sleeve of synovium.'
    expect(back(a, b)).toEqual([a, b]); expect(back('', 'New')).toEqual(['', 'New']); expect(back('Old', '')).toEqual(['Old', '']); expect(diff('Same words', 'Same words')).toEqual([{ t: 'Same words', k: 'same' }])
  })
  it('keeps changes in readable groups', () => { expect(diff('one two three four five six', 'one 2 three 4 five six').filter((x) => x.k !== 'same')).toHaveLength(2) })
})
