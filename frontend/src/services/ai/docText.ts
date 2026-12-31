// services/ai/docText.ts — Workspace documents as the agent reads and edits them.
//
// A document body is sanitised HTML. The agent sees it as numbered Markdown
// blocks, one per top-level paragraph, heading, list, quote or picture:
//
//   [1] # Quarterly report
//   [2] Revenue grew **12%** …
//
// and edits it by block number. That is what lets an edit be small and exact:
// replacing block 2 rewrites block 2, and every block it does not name keeps
// its original HTML byte for byte, including alignment and imported pictures
// (which the model is never sent; it sees "[image: …]" in their place).
//
// Uses DOMParser, so it runs in the browser. The pure Markdown side is in
// markdown.ts.

import { markdownToDocumentHtml } from './markdown'

export interface DocBlock {
  n: number
  html: string
  markdown: string
}

const BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'DIV', 'IMG', 'TABLE'])

/** The most a document may grow to through the assistant (HTML characters). */
export const MAX_DOCUMENT_HTML = 2_000_000

function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body
}

// ── HTML → Markdown ───────────────────────────────────────────────────────────

function imageLabel(el: Element): string {
  const alt = (el.getAttribute('alt') ?? '').trim()
  return alt ? `[image: ${alt}]` : '[image]'
}

function inlineMd(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ')
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as Element
  const inner = () => Array.from(el.childNodes).map(inlineMd).join('')
  switch (el.tagName) {
    case 'B': case 'STRONG': { const s = inner(); return s.trim() ? `**${s.trim()}**` : s }
    case 'I': case 'EM': { const s = inner(); return s.trim() ? `*${s.trim()}*` : s }
    case 'S': case 'DEL': case 'STRIKE': { const s = inner(); return s.trim() ? `~~${s.trim()}~~` : s }
    case 'CODE': return `\`${el.textContent ?? ''}\``
    case 'A': {
      const href = el.getAttribute('href') ?? ''
      const s = inner()
      return href ? `[${s}](${href})` : s
    }
    case 'BR': return '\n'
    case 'IMG': return imageLabel(el)
    default:
      if (BLOCK_TAGS.has(el.tagName)) return blockMd(el)
      return inner()
  }
}

function inlineRunMd(nodes: Node[]): string {
  return nodes.map(inlineMd).join('').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').trim()
}

/** Children of a container as Markdown blocks, grouping inline runs into paragraphs. */
function childrenMd(el: Element): string {
  const parts: string[] = []
  let run: Node[] = []
  const flush = () => {
    const s = inlineRunMd(run)
    if (s) parts.push(s)
    run = []
  }
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as Element).tagName)) {
      flush()
      const s = blockMd(child as Element)
      if (s.trim()) parts.push(s)
    } else {
      run.push(child)
    }
  }
  flush()
  return parts.join('\n\n')
}

function listMd(el: Element, depth: number): string {
  const ordered = el.tagName === 'OL'
  const pad = '   '.repeat(depth)
  const lines: string[] = []
  let n = 0
  for (const li of Array.from(el.children)) {
    if (li.tagName !== 'LI') continue
    n++
    const marker = ordered ? `${n}. ` : '- '
    const inlineNodes: Node[] = []
    const nested: string[] = []
    for (const c of Array.from(li.childNodes)) {
      if (c.nodeType === Node.ELEMENT_NODE && ((c as Element).tagName === 'UL' || (c as Element).tagName === 'OL')) {
        nested.push(listMd(c as Element, depth + 1))
      } else if (c.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((c as Element).tagName)) {
        inlineNodes.push(document.createTextNode(' '), c)
      } else {
        inlineNodes.push(c)
      }
    }
    const text = inlineRunMd(inlineNodes).replace(/\n/g, `\n${pad}   `)
    lines.push(`${pad}${marker}${text}`)
    lines.push(...nested)
  }
  return lines.join('\n')
}

function blockMd(el: Element): string {
  switch (el.tagName) {
    case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': {
      const level = Math.min(Number(el.tagName[1]), 3)
      return `${'#'.repeat(level)} ${inlineRunMd(Array.from(el.childNodes))}`
    }
    case 'UL': case 'OL':
      return listMd(el, 0)
    case 'BLOCKQUOTE':
      return childrenMd(el).split('\n').map((l) => `> ${l}`).join('\n')
    case 'PRE':
      return `\`\`\`\n${el.textContent ?? ''}\n\`\`\``
    case 'IMG':
      return imageLabel(el)
    case 'P':
      return inlineRunMd(Array.from(el.childNodes))
    default:
      return childrenMd(el)
  }
}

// ── Blocks ────────────────────────────────────────────────────────────────────

/** Splits a body into its top-level blocks. Stray inline content becomes a paragraph block. */
export function documentBlocks(html: string): DocBlock[] {
  const body = parse(html)
  const blocks: DocBlock[] = []
  let run: Node[] = []
  const push = (htmlPart: string, markdown: string) => {
    if (!markdown.trim() && !/<img/i.test(htmlPart)) return
    blocks.push({ n: blocks.length + 1, html: htmlPart, markdown })
  }
  const flush = () => {
    if (!run.length) return
    const holder = document.createElement('p')
    for (const n of run) holder.appendChild(n.cloneNode(true))
    push(holder.outerHTML, inlineRunMd(run))
    run = []
  }
  for (const child of Array.from(body.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as Element).tagName)) {
      flush()
      const el = child as Element
      push(el.outerHTML, blockMd(el))
    } else if (child.nodeType === Node.ELEMENT_NODE || (child.textContent ?? '').trim()) {
      run.push(child)
    }
  }
  flush()
  return blocks
}

export function documentToText(blocks: DocBlock[]): string {
  if (!blocks.length) return 'The document is empty.'
  return blocks.map((b) => `[${b.n}] ${b.markdown.replace(/\n/g, '\n    ')}`).join('\n')
}

/** The whole document as plain Markdown, without block numbers (for attaching to a message). */
export function documentToMarkdown(html: string): string {
  return documentBlocks(html).map((b) => b.markdown).join('\n\n')
}

// ── Editing ───────────────────────────────────────────────────────────────────

export type DocOp =
  | { op: 'replace'; block: number; markdown: string }
  | { op: 'insert_after'; block: number; markdown: string }
  | { op: 'delete'; block: number }
  | { op: 'append'; markdown: string }
  | { op: 'replace_text'; find: string; replace: string; all?: boolean }
  | { op: 'replace_all'; markdown: string }

export interface DocChange { label: string; before: string; after: string }

const WORD_CHAR = /[\p{L}\p{N}]/u

/**
 * Replaces `find` inside single text nodes (so formatting around it survives).
 * `wholeWord` requires the match not to be part of a longer word: used for the
 * forgiving fallbacks of findCandidates, where a short leftover like "b" must
 * not match inside "bold".
 */
function replaceText(html: string, find: string, replace: string, all: boolean, wholeWord = false): { html: string; count: number } {
  const body = parse(html)
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  let count = 0
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
  for (const node of nodes) {
    const text = node.data
    let out = ''
    let from = 0
    let changed = false
    for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) {
      if (wholeWord && (WORD_CHAR.test(text[at - 1] ?? '') && WORD_CHAR.test(find[0]) || WORD_CHAR.test(text[at + find.length] ?? '') && WORD_CHAR.test(find[find.length - 1]))) continue
      out += text.slice(from, at) + replace
      from = at + find.length
      count += 1
      changed = true
      if (!all) break
    }
    if (changed) node.data = out + text.slice(from)
    if (changed && !all) break
  }
  return { html: body.innerHTML, count }
}

/**
 * What a replace_text `find` may have meant. Models copy text from the numbered
 * Markdown they were shown, so a find often carries a list marker ("- "), a
 * heading or quote marker, or emphasis marks ("**") that are rendering syntax,
 * not text in the document. Exact first, then without those, applied to the
 * replacement the same way.
 */
export function findCandidates(find: string, replace: string): [string, string][] {
  const out: [string, string][] = [[find, replace]]
  const marker = /^\s*(?:[-*+]\s+|\d{1,3}[.)]\s+|#{1,6}\s+|>\s?)/
  const f1 = find.replace(marker, '')
  const r1 = replace.replace(marker, '')
  if (f1 && f1 !== find) out.push([f1, r1])
  const inline = (x: string) => x.replace(/\*\*|__|~~|`/g, '')
  const f2 = inline(f1)
  if (f2 && f2 !== f1) out.push([f2, inline(r1)])
  return out
}

/**
 * Applies operations to a document. Block numbers refer to the document as the
 * agent last read it, before this edit, so several operations in one call do
 * not shift each other's targets.
 */
export function applyDocumentOps(html: string, ops: DocOp[]): { html: string; changes: DocChange[] } | { error: string } {
  if (!ops.length) return { error: 'No operations were given.' }
  const blocks = documentBlocks(html)
  const n = blocks.length
  const changes: DocChange[] = []

  const whole = ops.find((o) => o.op === 'replace_all')
  if (whole && whole.op === 'replace_all') {
    if (ops.length > 1) return { error: 'replace_all replaces the whole document, so it cannot be combined with other operations.' }
    const next = markdownToDocumentHtml(whole.markdown)
    changes.push({ label: 'Whole document', before: blocks.map((b) => b.markdown).join('\n\n'), after: whole.markdown })
    return next.length > MAX_DOCUMENT_HTML ? { error: 'The new content is too large for one document.' } : { html: next, changes }
  }

  const slots: string[][] = blocks.map((b) => [b.html])
  const after: string[][] = blocks.map(() => [])
  const head: string[] = []
  const tail: string[] = []
  const touched = new Set<number>()
  const textOps: Extract<DocOp, { op: 'replace_text' }>[] = []
  const check = (block: number, allowZero = false) => {
    if (!Number.isInteger(block) || block < (allowZero ? 0 : 1) || block > n) {
      return `Block ${block} does not exist: the document has ${n} block${n === 1 ? '' : 's'} (read it again for the current numbering).`
    }
    return null
  }

  for (const op of ops) {
    switch (op.op) {
      case 'replace': {
        const err = check(op.block)
        if (err) return { error: err }
        if (touched.has(op.block)) return { error: `Block ${op.block} is changed twice in one edit.` }
        touched.add(op.block)
        slots[op.block - 1] = [markdownToDocumentHtml(op.markdown)]
        changes.push({ label: `Block ${op.block}`, before: blocks[op.block - 1].markdown, after: op.markdown })
        break
      }
      case 'delete': {
        const err = check(op.block)
        if (err) return { error: err }
        if (touched.has(op.block)) return { error: `Block ${op.block} is changed twice in one edit.` }
        touched.add(op.block)
        slots[op.block - 1] = []
        changes.push({ label: `Block ${op.block} (removed)`, before: blocks[op.block - 1].markdown, after: '' })
        break
      }
      case 'insert_after': {
        const err = check(op.block, true)
        if (err) return { error: err }
        const htmlPart = markdownToDocumentHtml(op.markdown)
        if (op.block === 0) head.push(htmlPart)
        else after[op.block - 1].push(htmlPart)
        changes.push({ label: op.block === 0 ? 'New text at the start' : `New text after block ${op.block}`, before: '', after: op.markdown })
        break
      }
      case 'append':
        tail.push(markdownToDocumentHtml(op.markdown))
        changes.push({ label: 'New text at the end', before: '', after: op.markdown })
        break
      case 'replace_text':
        if (!op.find) return { error: 'replace_text needs the text to find.' }
        textOps.push(op)
        break
    }
  }

  let next = [...head, ...slots.flatMap((slot, i) => [...slot, ...after[i]]), ...tail].join('')
  for (const op of textOps) {
    let applied: { html: string; count: number; find: string; replace: string } | null = null
    for (const [i, [find, replace]] of findCandidates(op.find, op.replace).entries()) {
      // The text exactly as given may match anywhere; a forgiving fallback only as whole words.
      const r = replaceText(next, find, replace, !!op.all, i > 0)
      if (r.count > 0) { applied = { ...r, find, replace }; break }
    }
    if (!applied) {
      return { error: `The text "${op.find.slice(0, 120)}" was not found. Use the words exactly as they appear, without Markdown markers such as "- ", "#" or "**" (those are not part of the text), within one paragraph or list item; or replace the whole block instead.` }
    }
    next = applied.html
    changes.push({ label: applied.count === 1 ? 'Text replaced' : `Text replaced (${applied.count} places)`, before: applied.find, after: applied.replace })
  }
  if (next.length > MAX_DOCUMENT_HTML) return { error: 'The result would be too large for one document.' }
  return { html: next, changes }
}
