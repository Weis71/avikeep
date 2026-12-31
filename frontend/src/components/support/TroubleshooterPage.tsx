import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, ChevronRight, LifeBuoy, PartyPopper, RotateCcw } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { getTroubleshooter } from '../../data/help'
import type { LocalizedArticle } from '../../data/help/locale'
import { transcript, walk } from '../../utils/support/troubleshoot'
import { Button } from '../ui'
import AskAdministrator from './AskAdministrator'
import { ArticleRow, Breadcrumbs, EnglishNotice, RichText, actionIcon, useRunHelpAction } from './shared'
import { useHelp } from './useHelp'

export default function TroubleshooterPage() {
  const { t } = useLanguage()
  const run = useRunHelpAction()
  const { id } = useParams()
  const help = useHelp()
  const guide = help.getGuide(id)
  // The option chosen at each step, in order; the current node follows from it.
  const [steps, setSteps] = useState<number[]>([])
  const [solved, setSolved] = useState<boolean | null>(null)

  useEffect(() => { setSteps([]); setSolved(null) }, [id])

  const currentId = useMemo(() => (guide ? walk(guide, steps) : ''), [guide, steps])
  // The questions and answers, for whoever is asked next (transcript says why
  // they are the English guide's).
  const answers = useMemo(() => {
    const english = getTroubleshooter(guide?.id)
    return english ? transcript(english, steps) : []
  }, [guide?.id, steps])

  if (!guide) return <Navigate to="/support/help" replace />
  const node = guide.nodes[currentId]
  const outcome = node?.outcome

  const choose = (choice: number) => {
    setSteps((s) => [...s, choice])
    setSolved(null)
  }
  const back = () => { setSteps((s) => s.slice(0, -1)); setSolved(null) }
  const restart = () => { setSteps([]); setSolved(null) }

  const articles = (outcome?.articles ?? []).map((a) => help.getArticle(a)).filter((a): a is LocalizedArticle => !!a)
  const ActionIcon = outcome?.action ? actionIcon(outcome.action) : null

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10 animate-fade-in">
      <Breadcrumbs items={[{ label: t('sc.nav.home'), to: '/support' }, { label: t('sc.home.guidesTitle'), to: '/support/help' }, { label: guide.title }]} />
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
          <LifeBuoy className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <p className="eyebrow">{t('sc.guide.eyebrow')}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.022em] text-content">{guide.title}</h1>
          <p className="mt-1 text-sm text-content-tertiary">{guide.summary}</p>
        </div>
      </div>
      <EnglishNotice show={!guide.translated} page className="mt-5" />

      {/* Answers so far: each can be changed by going back to it. */}
      {steps.length > 0 && (
        <ol className="mt-6 space-y-2">
          {steps.map((choice, i) => {
            const n = guide.nodes[walk(guide, steps.slice(0, i))]
            return (
              <li key={i} className="flex items-start gap-3 rounded-xl border border-line-subtle bg-surface-elevated px-4 py-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-content-tertiary">{n?.question}</p>
                  <p className="text-sm font-medium text-content">{n?.options?.[choice]?.label}</p>
                </div>
                <button
                  type="button"
                  onClick={() => { setSteps((cur) => cur.slice(0, i)); setSolved(null) }}
                  className="shrink-0 text-xs font-medium text-content-tertiary underline-offset-4 hover:text-content hover:underline"
                >
                  {t('sc.guide.change')}
                </button>
              </li>
            )
          })}
        </ol>
      )}

      <div key={currentId} className="mt-4 rounded-2xl border border-line bg-surface p-5 shadow-sm animate-slide-up sm:p-6">
        {node?.question && node.options ? (
          <>
            <p className="text-2xs font-medium uppercase tracking-wide text-content-tertiary">{t('sc.guide.step', { n: steps.length + 1 })}</p>
            <h2 className="mt-1.5 text-lg font-semibold tracking-[-0.015em] text-content">{node.question}</h2>
            {node.hint && <p className="mt-1.5 text-sm text-content-tertiary"><RichText text={node.hint} /></p>}
            <div className="mt-5 grid gap-2">
              {node.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => choose(i)}
                  className="group flex w-full items-center gap-3 rounded-xl border border-line-subtle bg-surface px-4 py-3 text-left text-sm text-content transition-[border-color,background-color] duration-base hover:border-line-strong hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)]"
                >
                  <span className="flex-1">{o.label}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-content-tertiary transition-transform group-hover:translate-x-0.5" aria-hidden />
                </button>
              ))}
            </div>
          </>
        ) : outcome ? (
          <>
            <p className="text-2xs font-medium uppercase tracking-wide text-content-tertiary">{t('sc.guide.answer')}</p>
            <h2 className="mt-1.5 text-lg font-semibold tracking-[-0.015em] text-content">{outcome.title}</h2>
            <div className="mt-3 space-y-3">
              {outcome.body.map((p, i) => <p key={i} className="text-[15px] leading-7 text-content-secondary"><RichText text={p} /></p>)}
            </div>
            {outcome.action && ActionIcon && (
              <Button className="mt-5" variant="primary" leadingIcon={<ActionIcon className="h-4 w-4" />} onClick={() => run(outcome.action!)}>
                {outcome.action.label}
              </Button>
            )}
            {articles.length > 0 && (
              <div className="mt-6">
                <p className="eyebrow mb-2">{t('sc.guide.readMore')}</p>
                <div className="-mx-2 space-y-0.5">{articles.map((a) => <ArticleRow key={a.id} article={a} />)}</div>
              </div>
            )}

            <div className="mt-6 border-t border-line-subtle pt-5">
              {solved === true ? (
                <div className="flex items-center gap-3">
                  <PartyPopper className="h-5 w-5 shrink-0 text-success" aria-hidden />
                  <p className="text-sm text-content">{t('sc.guide.glad')}</p>
                  <Link to="/support" className="ml-auto text-xs font-medium text-content-secondary underline-offset-4 hover:text-content hover:underline">{t('sc.guide.backHome')}</Link>
                </div>
              ) : solved === false || outcome.escalate ? (
                <div>
                  <AskAdministrator context={answers} />
                  {solved === null && <Button className="mt-2" variant="ghost" size="sm" onClick={() => setSolved(true)}>{t('sc.guide.solvedAnyway')}</Button>}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="mr-auto text-sm font-medium text-content">{t('sc.guide.solvedQ')}</p>
                  <Button variant="secondary" size="sm" onClick={() => setSolved(true)}>{t('sc.guide.yesSolved')}</Button>
                  <Button variant="secondary" size="sm" onClick={() => setSolved(false)}>{t('sc.guide.notSolved')}</Button>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>

      <div className="mt-4 flex items-center gap-2">
        {steps.length > 0 && (
          <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />} onClick={back}>{t('sc.guide.back')}</Button>
        )}
        {steps.length > 1 && (
          <Button variant="ghost" size="sm" leadingIcon={<RotateCcw className="h-4 w-4" />} onClick={restart}>{t('sc.guide.restart')}</Button>
        )}
      </div>
    </div>
  )
}
