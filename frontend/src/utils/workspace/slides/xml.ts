// slides/xml.ts — a small, strict XML reader for OOXML parts.
//
// Why not DOMParser: it does not exist in Node, so nothing built on it could be
// unit-tested, and it is slower on the large, flat XML a slide is. This reader
// handles exactly what OOXML uses (elements, attributes, text, CDATA, the five
// predefined entities and numeric character references) and deliberately
// nothing else: a DOCTYPE, an internal subset and custom entities are skipped
// or left literal, so a hostile file cannot expand "billion laughs" style or
// reach for an external entity.
//
// Names keep their prefix in `name`; lookups use `local` (the part after the
// colon), because producers bind the same namespaces to different prefixes.

export interface XNode {
  name: string
  local: string
  attrs: Record<string, string>
  children: XNode[]
  /** Concatenated character data directly inside this element. */
  text: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m
      try { return String.fromCodePoint(code) } catch { return m }
    }
    return ENTITIES[ref] ?? m
  })
}

const localOf = (name: string) => {
  const i = name.indexOf(':')
  return i < 0 ? name : name.slice(i + 1)
}

/** Parses one XML document. Returns null if it is not well formed. */
export function parseXmlText(src: string): XNode | null {
  const root: XNode = { name: '#document', local: '#document', attrs: {}, children: [], text: '' }
  const stack: XNode[] = [root]
  let i = 0
  const n = src.length
  // Hard ceiling on depth: real OOXML nests a few dozen levels at most.
  const MAX_DEPTH = 256
  try {
    while (i < n) {
      const lt = src.indexOf('<', i)
      if (lt < 0) {
        stack[stack.length - 1].text += decodeEntities(src.slice(i))
        break
      }
      if (lt > i) stack[stack.length - 1].text += decodeEntities(src.slice(i, lt))
      const c = src[lt + 1]
      if (c === '?') { // processing instruction / declaration
        const end = src.indexOf('?>', lt + 2)
        if (end < 0) return null
        i = end + 2
        continue
      }
      if (c === '!') {
        if (src.startsWith('<!--', lt)) {
          const end = src.indexOf('-->', lt + 4)
          if (end < 0) return null
          i = end + 3
          continue
        }
        if (src.startsWith('<![CDATA[', lt)) {
          const end = src.indexOf(']]>', lt + 9)
          if (end < 0) return null
          stack[stack.length - 1].text += src.slice(lt + 9, end)
          i = end + 3
          continue
        }
        // DOCTYPE (with or without an internal subset): skipped, never applied.
        let depth = 0
        let j = lt + 2
        for (; j < n; j++) {
          if (src[j] === '[') depth++
          else if (src[j] === ']') depth--
          else if (src[j] === '>' && depth <= 0) break
        }
        i = j + 1
        continue
      }
      if (c === '/') { // closing tag
        const end = src.indexOf('>', lt + 2)
        if (end < 0) return null
        const name = src.slice(lt + 2, end).trim()
        const top = stack.pop()
        if (!top || top.name !== name || stack.length === 0) return null
        i = end + 1
        continue
      }
      // Opening tag: read the name, then attributes, honouring quotes.
      let j = lt + 1
      while (j < n && !/[\s/>]/.test(src[j])) j++
      const name = src.slice(lt + 1, j)
      if (!name) return null
      const attrs: Record<string, string> = {}
      let selfClosing = false
      for (;;) {
        while (j < n && /\s/.test(src[j])) j++
        if (j >= n) return null
        if (src[j] === '>') { j++; break }
        if (src[j] === '/' && src[j + 1] === '>') { selfClosing = true; j += 2; break }
        const eq = src.indexOf('=', j)
        if (eq < 0) return null
        const aname = src.slice(j, eq).trim()
        let k = eq + 1
        while (k < n && /\s/.test(src[k])) k++
        const q = src[k]
        if (q !== '"' && q !== "'") return null
        const close = src.indexOf(q, k + 1)
        if (close < 0) return null
        attrs[localOf(aname)] = decodeEntities(src.slice(k + 1, close))
        // Keep the prefixed form too, for the few places that need r:id vs id.
        if (aname.includes(':')) attrs[aname] = attrs[localOf(aname)]
        j = close + 1
      }
      const node: XNode = { name, local: localOf(name), attrs, children: [], text: '' }
      stack[stack.length - 1].children.push(node)
      if (!selfClosing) {
        stack.push(node)
        if (stack.length > MAX_DEPTH) return null
      }
      i = j
    }
  } catch {
    return null
  }
  if (stack.length !== 1) return null
  return root.children[0] ?? null
}

const decoder = new TextDecoder()

export function parseXmlBytes(bytes: Uint8Array | undefined): XNode | null {
  if (!bytes) return null
  return parseXmlText(decoder.decode(bytes))
}

/** First direct child with this local name. */
export function child(node: XNode | null | undefined, local: string): XNode | null {
  if (!node) return null
  for (const c of node.children) if (c.local === local) return c
  return null
}

/** All direct children with this local name. */
export function kids(node: XNode | null | undefined, local: string): XNode[] {
  return node ? node.children.filter((c) => c.local === local) : []
}

/** Walks a chain of direct children: path(sp, 'spPr', 'xfrm', 'off'). */
export function path(node: XNode | null | undefined, ...locals: string[]): XNode | null {
  let cur: XNode | null | undefined = node
  for (const l of locals) {
    cur = child(cur, l)
    if (!cur) return null
  }
  return cur ?? null
}

/** Every descendant with this local name, in document order. */
export function deep(node: XNode | null | undefined, local: string): XNode[] {
  const out: XNode[] = []
  const walk = (x: XNode) => {
    for (const c of x.children) {
      if (c.local === local) out.push(c)
      walk(c)
    }
  }
  if (node) walk(node)
  return out
}

export function firstDeep(node: XNode | null | undefined, local: string): XNode | null {
  if (!node) return null
  for (const c of node.children) {
    if (c.local === local) return c
    const hit = firstDeep(c, local)
    if (hit) return hit
  }
  return null
}

export function attr(node: XNode | null | undefined, name: string): string | null {
  if (!node) return null
  const v = node.attrs[name]
  return v === undefined ? null : v
}

export function num(node: XNode | null | undefined, name: string): number | null {
  const v = attr(node, name)
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function bool(node: XNode | null | undefined, name: string): boolean | null {
  const v = attr(node, name)
  if (v === null) return null
  return v === '1' || v === 'true' || v === 'on'
}
