'use client'

/**
 * The research surface: ask a question, read the brief.
 *
 * The curated subjects are offered as buttons before the free-text box, in
 * that order on purpose. A curated question has checked positions, named
 * holders and verified citations behind it; a free-text query is matched
 * against those titles conservatively and may find nothing. Showing the strong
 * path first means the common case is the good one.
 *
 * An empty brief is reported as an empty brief. The tempting alternative --
 * fall back to something, anything, so the page never looks bare -- is how a
 * research tool becomes a tool that always sounds certain.
 */

import React, { useCallback, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Search, Loader2 } from 'lucide-react'
import { ComparisonBriefView } from '@/components/theology/ComparisonBriefView'
import type { ComparisonBrief } from '@/lib/theology/types'

export interface QuestionOption {
  id: string
  slug: string
  title: string
  summary: string | null
  positionCount: number
  isOwnChurch: boolean
}

const MAX_QUERY_CHARS = 500

export function ComparisonSearch({ questions }: { questions: QuestionOption[] }) {
  const [query, setQuery] = useState('')
  const [brief, setBrief] = useState<ComparisonBrief | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = useCallback(async (body: { query?: string; questionId?: string }) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/theology/compare', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json()) as { brief?: ComparisonBrief; error?: string }
      if (!res.ok) {
        setError(data.error ?? 'The brief could not be assembled.')
        setBrief(null)
        return
      }
      setBrief(data.brief ?? null)
    } catch {
      setError('The brief could not be assembled. Check your connection and try again.')
      setBrief(null)
    } finally {
      setBusy(false)
    }
  }, [])

  return (
    <div className="space-y-6">
      {questions.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Curated subjects</CardTitle>
            <CardDescription>
              Each of these has checked positions, named holders and verified references behind it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {questions.map((question) => (
                <li key={question.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setQuery(question.title)
                      void run({ questionId: question.id })
                    }}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-60"
                  >
                    <span className="text-sm font-medium text-slate-900">{question.title}</span>
                    <span className="block text-xs text-slate-500">
                      {question.positionCount === 1
                        ? '1 position curated'
                        : `${question.positionCount} positions curated`}
                      {question.isOwnChurch ? ' -- written by your church' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Ask in your own words</CardTitle>
          <CardDescription>
            Matched against the curated subjects, and used to search every source you can reach.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = query.trim()
              if (!trimmed) {
                setError('Type a question first.')
                return
              }
              void run({ query: trimmed })
            }}
            className="space-y-3"
          >
            <label htmlFor="theology-query" className="block text-sm font-medium text-slate-800">
              Your question
            </label>
            <input
              id="theology-query"
              name="query"
              value={query}
              maxLength={MAX_QUERY_CHARS}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="What is the biblical position on divorce and remarriage?"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <Button type="submit" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  Assembling
                </>
              ) : (
                <>
                  <Search className="mr-2 h-4 w-4" aria-hidden="true" />
                  Build the brief
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div aria-live="polite">
        {error ? (
          <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {error}
          </p>
        ) : null}

        {brief && brief.provenance.empty ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Nothing is curated for that yet</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-700">
              <p>
                No position, source or passage you can reach speaks to that subject. That is a gap
                in this corpus, not an answer about Scripture.
              </p>
              <ul className="list-disc space-y-1 pl-5 text-slate-600">
                {brief.provenance.caveats.map((caveat) => (
                  <li key={caveat}>{caveat}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        {brief && !brief.provenance.empty ? <ComparisonBriefView brief={brief} /> : null}
      </div>
    </div>
  )
}
