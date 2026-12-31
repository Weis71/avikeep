// services/ai/markdown.ts — Markdown, parsed once, rendered two ways.
//
// Models write Markdown. The AI workspace needs it in two places:
//
//   • in the chat, as React elements (components/ai/Markdown.tsx), and
//   • in Workspace documents the agent writes, as HTML limited to exactly the
//     tags the document sanitizer allows (utils/workspace/localProvider.ts).
//
// Both start from the tree this module builds, so a heading or a list means the
// same thing in the chat and in the saved document. Nothing here produces HTML
// by passing input through: every string is escaped, every link is checked, and
// the document renderer's output still goes through the document sanitizer
// before it is saved.
//
// Pure string processing with no DOM, so it runs (and is tested) in Node.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'del'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'br' }

export type Align = 'left' | 'center' | 'right' | null

export interface ListItem {
  blocks: Block[]
  /** A task-list item: true/false for [x]/[ ], undefined for an ordinary item. */
  checked?: boolean
}

export type Block =
  | { t: 'heading'; level: number; c: Inline[] }
  | { t: 'paragraph'; c: Inline[] }
  | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { t: 'code'; lang: string; v: string }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'hr' }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }

// ── Links ─────────────────────────────────────────────────────────────────────

/** Only links that cannot run script or carry a payload survive. */
export function safeHref(raw: string): string | null {
  const href = raw.trim()
  if (/^(https?:\/\/|mailto:)/i.test(href) && !/[\s<>"]/.test(href)) return href
  return null
}

// ── Inline ────────────────────────────────────────────────────────────────────

const ESCAPABLE = new Set('\\`*_{}[]()#+-.!|~>'.split(''))

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[\p{L}\p{N}]/u.test(ch)
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
  let buf = ''
  const flush = () => {
    if (buf) { out.push({ t: 'text', v: buf }); buf = '' }
  }
  let i = 0
  while (i < src.length) {
    const ch = src[i]

    // Escapes and hard breaks.
    if (ch === '\\') {
      if (src[i + 1] === '\n') { flush(); out.push({ t: 'br' }); i += 2; continue }
      if (ESCAPABLE.has(src[i + 1] ?? '')) { buf += src[i + 1]; i += 2; continue }
    }
    if (ch === '\n') {
      // Two trailing spaces before a newline are a hard break; otherwise a soft one.
      if (buf.endsWith('  ')) { buf = buf.replace(/ +$/, ''); flush(); out.push({ t: 'br' }) } else { buf = buf.replace(/ +$/, '') + ' ' }
      i += 1
      continue
    }

    // Code spans: content is literal.
    if (ch === '`') {
      let run = 1
      while (src[i + run] === '`') run++
      const fence = '`'.repeat(run)
      const end = src.indexOf(fence, i + run)
      if (end > 0) {
        flush()
        let code = src.slice(i + run, end)
        if (code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1)
        out.push({ t: 'code', v: code })
        i = end + run
        continue
      }
      buf += fence
      i += run
      continue
    }

    // [text](href)
    if (ch === '[') {
      const close = findClosing(src, i, '[', ']')
      if (close > 0 && src[close + 1] === '(') {
        const paren = findClosing(src, close + 1, '(', ')')
        if (paren > 0) {
          const label = src.slice(i + 1, close)
          let target = src.slice(close + 2, paren).trim()
          // Drop an optional "title" after the URL.
          const sp = target.search(/\s/)
          if (sp > 0) target = target.slice(0, sp)
          if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1)
          const href = safeHref(target)
          flush()
          if (href) out.push({ t: 'link', href, c: parseInline(label) })
          else out.push(...parseInline(label))
          i = paren + 1
          continue
        }
      }
    }

    // <https://…> autolinks
    if (ch === '<') {
      const end = src.indexOf('>', i + 1)
      if (end > 0) {
        const href = safeHref(src.slice(i + 1, end))
        if (href) {
          flush()
          out.push({ t: 'link', href, c: [{ t: 'text', v: href.replace(/^mailto:/i, '') }] })
          i = end + 1
          continue
        }
      }
    }

    // Bare URLs.
    if ((ch === 'h' || ch === 'H') && /^https?:\/\//i.test(src.slice(i, i + 8)) && !isWordChar(src[i - 1])) {
      const m = /^https?:\/\/[^\s<>"]+/i.exec(src.slice(i))
      if (m) {
        let url = m[0]
        // Trailing punctuation belongs to the sentence, not the address.
        while (/[.,;:!?)\]'"]$/.test(url)) {
          if (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) break
          url = url.slice(0, -1)
        }
        const href = safeHref(url)
        if (href) {
          flush()
          out.push({ t: 'link', href, c: [{ t: 'text', v: url }] })
          i += url.length
          continue
        }
      }
    }

    // ~~strike~~
    if (ch === '~' && src[i + 1] === '~') {
      const end = src.indexOf('~~', i + 2)
      if (end > i + 2) {
        flush()
        out.push({ t: 'del', c: parseInline(src.slice(i + 2, end)) })
        i = end + 2
        continue
      }
    }

    // **strong** / __strong__ and *em* / _em_
    if (ch === '*' || ch === '_') {
      const double = src[i + 1] === ch
      const marker = double ? ch + ch : ch
      const opensOk = !/\s/.test(src[i + marker.length] ?? ' ') && (ch === '*' || !isWordChar(src[i - 1]))
      if (opensOk) {
        const end = findEmphasisEnd(src, i + marker.length, marker)
        if (end > 0) {
          flush()
          const inner = parseInline(src.slice(i + marker.length, end))
          out.push(double ? { t: 'strong', c: inner } : { t: 'em', c: inner })
          i = end + marker.length
          continue
        }
      }
    }

    buf += ch
    i += 1
  }
  flush()
  return out
}

function findClosing(src: string, open: number, a: string, b: string): number {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '\\') { i++; continue }
    if (src[i] === a) depth++
    else if (src[i] === b) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function findEmphasisEnd(src: string, from: number, marker: string): number {
  let i = from
  while (i < src.length) {
    if (src[i] === '\\') { i += 2; continue }
    if (src[i] === '`') {
      const end = src.indexOf('`', i + 1)
      i = end > 0 ? end + 1 : i + 1
      continue
    }
    if (src.startsWith(marker, i) && !/\s/.test(src[i - 1] ?? ' ')) {
      const ch = marker[0]
      // A single marker must not be half of a double one, and _ must close at a word edge.
      if (marker.length === 1 && src[i + 1] === ch) { i += 2; continue }
      if (ch === '_' && isWordChar(src[i + marker.length])) { i += 1; continue }
      if (i > from) return i
    }
    i += 1
  }
  return -1
}

// ── Blocks ────────────────────────────────────────────────────────────────────

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/
const TABLE_DELIM = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/

function indentOf(line: string): number {
  let n = 0
  for (const ch of line) {
    if (ch === ' ') n++
    else if (ch === '\t') n += 4
    else break
  }
  return n
}

function stripIndent(line: string, n: number): string {
  let i = 0
  let width = 0
  while (i < line.length && width < n && (line[i] === ' ' || line[i] === '\t')) {
    width += line[i] === '\t' ? 4 : 1
    i++
  }
  return line.slice(i)
}

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue }
    cur += s[i]
  }
  cells.push(cur.trim())
  return cells
}

function startsBlock(line: string, next: string | undefined): boolean {
  return FENCE.test(line) || HEADING.test(line) || HR.test(line) || /^ {0,3}>/.test(line)
    || LIST_ITEM.test(line) || (line.includes('|') && next !== undefined && TABLE_DELIM.test(next) && next.includes('-'))
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  return parseBlocks(lines)
}

function parseBlocks(lines: string[]): Block[] {
  const out: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }

    const fence = FENCE.exec(line)
    if (fence) {
      const marker = fence[1]
      const body: string[] = []
      i++
      while (i < lines.length && !new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines[i])) {
        body.push(lines[i])
        i++
      }
      i++ // closing fence (or end of input while a fence is still open, mid-stream)
      out.push({ t: 'code', lang: fence[2] || '', v: body.join('\n') })
      continue
    }

    const heading = HEADING.exec(line)
    if (heading) {
      out.push({ t: 'heading', level: heading[1].length, c: parseInline(heading[2] ?? '') })
      i++
      continue
    }

    // Checked before lists: "- - -" is a rule, not an item.
    if (HR.test(line)) {
      out.push({ t: 'hr' })
      i++
      continue
    }

    if (/^ {0,3}>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && lines[i].trim() && /^ {0,3}>/.test(lines[i])) {
        body.push(lines[i].replace(/^ {0,3}> ?/, ''))
        i++
      }
      out.push({ t: 'quote', blocks: parseBlocks(body) })
      continue
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_DELIM.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = splitRow(line)
      const align: Align[] = splitRow(lines[i + 1]).map((c) => {
        const l = c.startsWith(':'); const r = c.endsWith(':')
        return l && r ? 'center' : r ? 'right' : l ? 'left' : null
      })
      i += 2
      const rows: Inline[][][] = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        const cells = splitRow(lines[i])
        rows.push(head.map((_, k) => parseInline(cells[k] ?? '')))
        i++
      }
      out.push({ t: 'table', align: head.map((_, k) => align[k] ?? null), head: head.map((h) => parseInline(h)), rows })
      continue
    }

    const item = LIST_ITEM.exec(line)
    if (item) {
      const [list, next] = parseList(lines, i)
      out.push(list)
      i = next
      continue
    }

    // Paragraph: runs until a blank line or the start of another block.
    const para: string[] = [line.trim()]
    i++
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) {
      para.push(lines[i].replace(/^\s+/, ''))
      i++
    }
    out.push({ t: 'paragraph', c: parseInline(para.join('\n')) })
  }
  return out
}

function parseList(lines: string[], start: number): [Block, number] {
  const first = LIST_ITEM.exec(lines[start]) as RegExpExecArray
  const baseIndent = indentOf(first[1])
  const ordered = /\d/.test(first[2])
  const startNum = ordered ? parseInt(first[2], 10) : 1
  const items: ListItem[] = []
  let i = start
  while (i < lines.length) {
    const m = LIST_ITEM.exec(lines[i])
    if (!m || indentOf(m[1]) !== baseIndent || /\d/.test(m[2]) !== ordered) break
    const contentIndent = baseIndent + m[2].length + Math.max(1, Math.min(m[3].length, 4))
    const body: string[] = [m[4]]
    i++
    while (i < lines.length) {
      const l = lines[i]
      if (!l.trim()) {
        // A blank line continues the item only if indented content follows.
        const nextContent = lines.slice(i + 1).find((x) => x.trim())
        if (nextContent !== undefined && indentOf(nextContent) >= contentIndent) { body.push(''); i++; continue }
        break
      }
      const sub = LIST_ITEM.exec(l)
      if (sub && indentOf(sub[1]) <= baseIndent) break
      if (indentOf(l) >= Math.min(contentIndent, baseIndent + 2)) {
        body.push(stripIndent(l, contentIndent))
        i++
        continue
      }
      // A lazy continuation line: plain text directly under the item.
      if (!startsBlock(l, lines[i + 1])) { body.push(l.trim()); i++; continue }
      break
    }
    let checked: boolean | undefined
    const task = /^\[([ xX])\]\s+/.exec(body[0])
    if (task) {
      checked = task[1] !== ' '
      body[0] = body[0].slice(task[0].length)
    }
    items.push({ blocks: parseBlocks(body), ...(checked !== undefined ? { checked } : {}) })
    // Skip blank lines between items of the same list.
    let j = i
    while (j < lines.length && !lines[j].trim()) j++
    const nextItem = j < lines.length ? LIST_ITEM.exec(lines[j]) : null
    if (j > i && nextItem && indentOf(nextItem[1]) === baseIndent && /\d/.test(nextItem[2]) === ordered) i = j
  }
  return [{ t: 'list', ordered, start: startNum, items }, i]
}

// ── Plain text ────────────────────────────────────────────────────────────────

export function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => {
    switch (n.t) {
      case 'text': return n.v
      case 'code': return n.v
      case 'br': return '\n'
      default: return inlineText(n.c)
    }
  }).join('')
}

// ── Document HTML ─────────────────────────────────────────────────────────────
// Only tags the Workspace document sanitizer keeps: P BR B STRONG I EM U S H1-H3
// UL OL LI BLOCKQUOTE CODE PRE A. Documents have no tables, so a table becomes
// a list with one item per row, labelled by its column headings: nothing the
// model wrote is lost, and nothing is smuggled past the sanitizer.

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function inlineHtml(nodes: Inline[]): string {
  return nodes.map((n) => {
    switch (n.t) {
      case 'text': return escapeHtml(n.v)
      case 'strong': return `<strong>${inlineHtml(n.c)}</strong>`
      case 'em': return `<em>${inlineHtml(n.c)}</em>`
      case 'del': return `<s>${inlineHtml(n.c)}</s>`
      case 'code': return `<code>${escapeHtml(n.v)}</code>`
      case 'br': return '<br>'
      case 'link': return `<a href="${escapeHtml(n.href)}">${inlineHtml(n.c)}</a>`
    }
  }).join('')
}

function blockHtml(b: Block): string {
  switch (b.t) {
    case 'heading': {
      const level = Math.min(Math.max(b.level, 1), 3)
      return `<h${level}>${inlineHtml(b.c)}</h${level}>`
    }
    case 'paragraph':
      return `<p>${inlineHtml(b.c)}</p>`
    case 'code':
      return `<pre><code>${escapeHtml(b.v)}</code></pre>`
    case 'quote':
      return `<blockquote>${b.blocks.map(blockHtml).join('')}</blockquote>`
    case 'hr':
      // No <hr> in documents; an empty paragraph keeps the separation.
      return '<p><br></p>'
    case 'list': {
      const tag = b.ordered ? 'ol' : 'ul'
      const items = b.items.map((it) => {
        const box = it.checked === undefined ? '' : it.checked ? '☑ ' : '☐ '
        // The item's first paragraph is written without <p>, as the editor
        // itself writes list items; a nested list or later paragraph follows it.
        const [first, ...rest] = it.blocks
        const inner = first?.t === 'paragraph'
          ? inlineHtml(first.c) + rest.map(blockHtml).join('')
          : it.blocks.map(blockHtml).join('')
        return `<li>${escapeHtml(box)}${inner}</li>`
      }).join('')
      return `<${tag}>${items}</${tag}>`
    }
    case 'table': {
      const heads = b.head.map((h) => inlineHtml(h))
      const items = b.rows.map((row) => {
        const parts = row.map((cell, k) => {
          const label = heads[k] ? `<strong>${heads[k]}:</strong> ` : ''
          return `${label}${inlineHtml(cell)}`
        })
        return `<li>${parts.join('; ')}</li>`
      }).join('')
      return `<ul>${items}</ul>`
    }
  }
}

export function markdownToDocumentHtml(markdown: string): string {
  return parseMarkdown(markdown).map(blockHtml).join('')
}

/** The number of tables a conversion turned into lists, so a preview can say so. */
export function countTables(markdown: string): number {
  const walk = (blocks: Block[]): number => blocks.reduce((n, b) => {
    if (b.t === 'table') return n + 1
    if (b.t === 'quote') return n + walk(b.blocks)
    if (b.t === 'list') return n + b.items.reduce((m, it) => m + walk(it.blocks), 0)
    return n
  }, 0)
  return walk(parseMarkdown(markdown))
}
