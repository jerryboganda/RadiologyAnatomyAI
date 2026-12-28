/** The server's time. A computer's own clock can be minutes off, and a card made by the server must be due at once on every computer. */
let off = 0
/** `at` is what the server said and `sent` when it was asked, by our own clock. The way there and back counts for us, so we are never behind. */
export const setClock = (at: number, sent: number) => { off = at - sent }
export const clock = () => Date.now() + off
