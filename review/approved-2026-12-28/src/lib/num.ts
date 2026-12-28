/** Small number helpers with no browser dependency, so models and tests can use them anywhere. */
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
