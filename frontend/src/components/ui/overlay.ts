/**
 * Where something floats that must not be cut off or covered by the card or
 * list it belongs to. It is inside #root and outside of everything in it: a
 * transform or an overflow above an element keeps hold of it whatever its
 * z-index says, and React listens for events at #root.
 */
export function overlayHost(): HTMLElement {
  const id = 'overlay-root'
  let host = document.getElementById(id)
  if (!host) {
    host = document.createElement('div')
    host.id = id
    ;(document.getElementById('root') ?? document.body).appendChild(host)
  }
  return host
}
