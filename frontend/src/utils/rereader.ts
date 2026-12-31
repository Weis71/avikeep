/**
 * Something that is read again whenever somebody says so, one reading at a
 * time. Whoever asks while one is under way gets the next: the one under way
 * may have begun before what they want to see. Between two lies a pause, so that
 * a hundred wishes within a second are not a hundred requests.
 */
export function rereader(read: () => Promise<void>, pause = 400): () => Promise<void> {
  let underWay: Promise<unknown> = Promise.resolve()
  let ended = -Infinity
  let planned: Promise<void> | null = null
  return () => (planned ??= (async () => {
    await underWay
    const rest = ended + pause - performance.now()
    if (rest > 0) await new Promise((go) => setTimeout(go, rest))
    planned = null
    const reading = read()
    underWay = reading.catch(() => {}).then(() => { ended = performance.now() })
    return reading
  })())
}
