// Waits until everything on its way is over, however busy the computer is.
//
// Web Crypto works on threads of its own and takes as long as it takes, so
// counting rounds of the event loop is not enough: what it still has to do is
// counted instead. Import this before the code that is tested.
type Work = (...args: unknown[]) => Promise<unknown>

let working = 0
const subtle = crypto.subtle as unknown as Record<string, Work>
for (const name of ['encrypt', 'decrypt', 'sign', 'verify', 'digest', 'deriveKey', 'deriveBits', 'importKey', 'exportKey', 'generateKey', 'wrapKey', 'unwrapKey']) {
  const real = subtle[name].bind(crypto.subtle)
  Object.defineProperty(subtle, name, {
    configurable: true,
    value: (...args: unknown[]) => {
      working++
      return real(...args).finally(() => { working-- })
    },
  })
}

export async function settle(): Promise<void> {
  for (let quiet = 0; quiet < 60; quiet = working ? 0 : quiet + 1) await new Promise((go) => setImmediate(go))
}
