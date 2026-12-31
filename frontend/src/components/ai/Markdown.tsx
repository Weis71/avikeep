import { memo, useMemo, useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { parseMarkdown, type Block, type Inline } from '../../services/ai/markdown'
import { useLanguage } from '../../context/LanguageContext'
import { cn } from '../ui'

/**
 * Renders a model's Markdown as React elements.
 *
 * No HTML is ever passed through: the parser (services/ai/markdown.ts) yields a
 * tree of known node types and this walks it, so text from a model, or from a
 * document a model quoted, cannot become markup. Links are limited to http(s)
 * and mailto by the parser, and open in a new tab without a referrer.
 */
function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text])
  return <div className={cn('ai-md space-y-3 text-[0.9375rem] leading-relaxed text-content', className)}>{blocks.map((b, i) => <BlockView key={i} block={b} />)}</div>
}

export default memo(Markdown)

function inline(nodes: Inline[], key = 'i'): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}.${i}`
    switch (n.t) {
      case 'text': return n.v
      case 'strong': return <strong key={k} className="font-semibold text-content">{inline(n.c, k)}</strong>
      case 'em': return <em key={k}>{inline(n.c, k)}</em>
      case 'del': return <del key={k} className="text-content-tertiary">{inline(n.c, k)}</del>
      case 'code': return <code key={k} className="rounded bg-surface-elevated border border-line-subtle px-1 py-0.5 font-mono text-[0.85em]">{n.v}</code>
      case 'br': return <br key={k} />
      case 'link':
        return (
          <a key={k} href={n.href} target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong underline-offset-2 hover:decoration-current">
            {inline(n.c, k)}
          </a>
        )
    }
  })
}

function BlockView({ block }: { block: Block }) {
  switch (block.t) {
    case 'heading': {
      const size = block.level <= 1 ? 'text-xl' : block.level === 2 ? 'text-lg' : 'text-base'
      return <p role="heading" aria-level={Math.min(block.level + 1, 6)} className={cn(size, 'font-semibold tracking-tight text-content pt-1')}>{inline(block.c)}</p>
    }
    case 'paragraph':
      return <p className="whitespace-pre-wrap break-words">{inline(block.c)}</p>
    case 'code':
      return <CodeBlock lang={block.lang} code={block.v} />
    case 'quote':
      return <blockquote className="border-l-2 border-line-strong pl-3 text-content-secondary space-y-2">{block.blocks.map((b, i) => <BlockView key={i} block={b} />)}</blockquote>
    case 'hr':
      return <hr className="border-line-subtle" />
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul'
      return (
        <Tag start={block.ordered && block.start !== 1 ? block.start : undefined} className={cn('space-y-1 pl-5', block.ordered ? 'list-decimal' : 'list-disc', 'marker:text-content-tertiary')}>
          {block.items.map((it, i) => (
            <li key={i} className={cn(it.checked !== undefined && 'list-none -ml-5')}>
              {it.checked !== undefined && (
                <span aria-hidden="true" className={cn('mr-2 inline-flex h-3.5 w-3.5 items-center justify-center rounded border align-[-2px]', it.checked ? 'bg-[color:var(--btn-primary-bg)] border-transparent text-[color:var(--btn-primary-fg)]' : 'border-line-strong')}>
                  {it.checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                </span>
              )}
              {it.blocks.length === 1 && it.blocks[0].t === 'paragraph'
                ? inline(it.blocks[0].c)
                : <div className="space-y-2">{it.blocks.map((b, j) => <BlockView key={j} block={b} />)}</div>}
            </li>
          ))}
        </Tag>
      )
    }
    case 'table':
      return (
        <div className="overflow-x-auto rounded-lg border border-line-subtle">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-surface-elevated">
              <tr>
                {block.head.map((h, i) => (
                  <th key={i} className="px-3 py-2 text-left font-semibold text-content border-b border-line-subtle" style={block.align[i] ? { textAlign: block.align[i] as 'left' | 'center' | 'right' } : undefined}>{inline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-b border-line-subtle last:border-0">
                  {row.map((cell, c) => (
                    <td key={c} className="px-3 py-2 align-top text-content-secondary" style={block.align[c] ? { textAlign: block.align[c] as 'left' | 'center' | 'right' } : undefined}>{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: nothing to confirm */ }
  }
  return (
    <div className="rounded-lg border border-line-subtle bg-surface-elevated overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-line-subtle">
        <span className="text-2xs font-mono uppercase tracking-wide text-content-tertiary">{lang || 'text'}</span>
        <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-2xs text-content-tertiary hover:text-content transition-colors">
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? t('ai.copied') : t('ai.copy')}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 text-[0.8125rem] leading-relaxed"><code className="font-mono">{code}</code></pre>
    </div>
  )
}
