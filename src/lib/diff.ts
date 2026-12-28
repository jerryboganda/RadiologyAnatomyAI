/** Word by word difference between two short texts, grouped so it reads as phrases and not as confetti. */
export type Bit = { t: string; k: 'same' | 'out' | 'in' }
const words = (s: string) => s.match(/\S+\s*/g) ?? []
export function diff(a: string, b: string): Bit[] {
  const x = words(a), y = words(b), n = x.length, m = y.length, eq = (i: number, j: number) => x[i]!.trimEnd() === y[j]!.trimEnd()
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = eq(i, j) ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!)
  // runs of kept words, and between them what left and what came
  const runs: { same: string[]; out: string[]; in: string[] }[] = [{ same: [], out: [], in: [] }]; let i = 0, j = 0
  while (i < n || j < m) {
    const r = runs.at(-1)!
    if (i < n && j < m && eq(i, j)) { if (r.out.length || r.in.length) runs.push({ same: [y[j]!], out: [], in: [] }); else r.same.push(y[j]!); i++; j++ }
    else if (i < n && (j >= m || L[i + 1]![j]! >= L[i]![j + 1]!)) r.out.push(x[i++]!)
    else r.in.push(y[j++]!)
  }
  // one or two kept words between two changes are noise: fold them into the change around them
  for (let k = 1; k < runs.length; k++) { const r = runs[k]!, p = runs[k - 1]!; if (r.same.length <= 2 && (r.out.length || r.in.length) && (p.out.length || p.in.length)) { p.out.push(...r.same, ...r.out); p.in.push(...r.same, ...r.in); runs.splice(k--, 1) } }
  return runs.flatMap((r): Bit[] => [{ t: r.same.join(''), k: 'same' }, { t: r.out.join(''), k: 'out' }, { t: r.in.join(''), k: 'in' }]).filter((b) => b.t)
}
