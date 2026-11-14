'use client'

/**
 * The brief, on screen.
 *
 * The layout carries the argument the feature is making, so it is worth saying
 * what the ordering is doing rather than leaving it as taste:
 *
 *   Scripture comes first, verbatim, before anybody's reading of it. A reader
 *   should meet the text before meeting the interpretations.
 *
 *   Each position is given its own card, with its holders named and its
 *   arguments labelled by kind. The SCRIPTURE arguments are references back to
 *   the verse block rather than restatements, because the verse text is the
 *   one thing on this page that must be word-perfect and repeating it four
 *   times is four chances to get it wrong.
 *
 *   The positions are NOT ranked and carry no vote counts, no "most common"
 *   badge and no ordering cue. A brief that nudges is not a brief.
 *
 *   Contested passages come after the positions, because they only make sense
 *   once a reader knows who is arguing. This is the section a young preacher
 *   should spend their time in: one text, several readings, side by side.
 *
 *   Curated statements of shared conviction and open disagreement are labelled
 *   as written by a person, and the computed findings are labelled as counted.
 *   The reader is told which is which.
 *
 *   The limits of the brief are shown, not buried. The failure this feature
 *   exists to correct is a confident answer with one source behind it, and a
 *   thin brief that does not say it is thin reproduces that failure exactly.
 */

import React from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { BookOpen, Users, Scale, Info, Library, Quote } from 'lucide-react'
import { describeKind } from '@/lib/theology/evidence'
import { describeMix } from '@/lib/theology/analysis'
import type { BriefEvidence, BriefPosition, ComparisonBrief } from '@/lib/theology/types'

/**
 * Scripture is visually distinct from every other kind of claim, in colour as
 * well as in words. Requirement 6 is not met by a label a reader skims past.
 */
function EvidenceRow({ evidence }: { evidence: BriefEvidence }) {
  const isScripture = evidence.kind === 'SCRIPTURE'
  const refs = evidence.verses.map((v) => v.citation).join(', ')

  return (
    <li
      className={
        isScripture
          ? 'rounded-md border-l-4 border-l-emerald-600 bg-emerald-50/60 px-3 py-2'
          : 'rounded-md border-l-4 border-l-slate-300 bg-slate-50 px-3 py-2'
      }
    >
      <p
        className={
          isScripture
            ? 'text-xs font-semibold uppercase tracking-wide text-emerald-800'
            : 'text-xs font-semibold uppercase tracking-wide text-slate-600'
        }
      >
        {describeKind(evidence.kind)}
      </p>

      {isScripture ? (
        <p className="mt-1 text-sm text-slate-800">
          Cites {refs || 'no verse the corpus could verify'}. The wording is given in full above.
        </p>
      ) : (
        <>
          {refs ? <p className="mt-1 text-xs text-slate-500">On {refs}</p> : null}
          <p className="mt-1 text-sm text-slate-800">{evidence.argument}</p>
        </>
      )}

      {evidence.unresolvedCitations.length > 0 ? (
        <p className="mt-1 text-xs text-amber-700">
          Could not verify against the verse corpus: {evidence.unresolvedCitations.join(', ')}
        </p>
      ) : null}
    </li>
  )
}

function PositionCard({ position, index }: { position: BriefPosition; index: number }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-lg">{position.label}</CardTitle>
          {position.traditionName ? (
            <Badge variant="outline">{position.traditionName}</Badge>
          ) : null}
        </div>
        <CardDescription className="text-base text-slate-700">{position.claim}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {position.summary ? <p className="text-sm text-slate-600">{position.summary}</p> : null}

        <div>
          <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <Users className="h-4 w-4" aria-hidden="true" />
            Who holds it
          </h4>
          {position.holders.length === 0 ? (
            <p className="mt-1 text-sm text-slate-500">
              No source you can reach names anybody holding this. The position is listed; the
              attribution is not verifiable here.
            </p>
          ) : (
            <ul className="mt-1 space-y-1.5">
              {position.holders.map((holder) => (
                <li key={holder.id} className="text-sm text-slate-700">
                  <span className="font-medium">{holder.name}</span>
                  {holder.role ? <span className="text-slate-500">, {holder.role}</span> : null}
                  {holder.organisation?.name ? (
                    <span className="text-slate-500"> &mdash; {holder.organisation.name}</span>
                  ) : null}
                  {holder.stanceNote ? (
                    <span className="block text-xs text-slate-500">{holder.stanceNote}</span>
                  ) : null}
                  {holder.excerpt ? (
                    <blockquote className="mt-1 border-l-2 border-slate-200 pl-2 text-xs italic text-slate-600">
                      &ldquo;{holder.excerpt}&rdquo;
                      {holder.excerptLocator ? (
                        <span className="not-italic text-slate-400"> ({holder.excerptLocator})</span>
                      ) : null}
                    </blockquote>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h4 className="text-sm font-semibold text-slate-800">What they argue from</h4>
          {position.evidence.length === 0 ? (
            <p className="mt-1 text-sm text-slate-500">No arguments are curated for this position.</p>
          ) : (
            <ul className="mt-1 space-y-2">
              {position.evidence.map((evidence) => (
                <EvidenceRow key={evidence.id} evidence={evidence} />
              ))}
            </ul>
          )}
        </div>

        <p className="text-xs text-slate-400">
          Position {index + 1} of the curated set. The order is not a ranking.
        </p>
      </CardContent>
    </Card>
  )
}

export function ComparisonBriefView({ brief }: { brief: ComparisonBrief }) {
  const mixById = new Map(brief.analysis.evidenceMix.map((m) => [m.positionId, m]))

  return (
    <div className="space-y-6">
      <section aria-labelledby="brief-subject">
        <h2 id="brief-subject" className="font-serif text-2xl text-slate-900">
          {brief.provenance.question?.title ?? brief.provenance.query ?? 'Comparison brief'}
        </h2>
        {brief.provenance.question?.summary ? (
          <p className="mt-2 text-sm text-slate-600">{brief.provenance.question.summary}</p>
        ) : null}
        <p className="mt-2 text-sm text-slate-500">
          This sets out more than one position held by serious people. It does not tell you which is
          right, and it is not a vote.
        </p>
      </section>

      {brief.scripture.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
              The passages this turns on
            </CardTitle>
            <CardDescription>
              Quoted from the verified verse corpus, before anybody&rsquo;s reading of them.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {brief.scripture.map((verse) => (
              <blockquote
                key={verse.citation}
                className="rounded-md border-l-4 border-l-emerald-600 bg-emerald-50/60 px-3 py-2"
              >
                <p className="text-sm text-slate-800">&ldquo;{verse.text}&rdquo;</p>
                <footer className="mt-1 text-xs text-slate-500">
                  {verse.citation} ({verse.translation})
                  {verse.licenseNote ? ` -- ${verse.licenseNote}` : ''}
                </footer>
              </blockquote>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {brief.positions.length > 0 ? (
        <section aria-labelledby="brief-positions" className="space-y-4">
          <h3 id="brief-positions" className="font-serif text-xl text-slate-900">
            The positions
          </h3>
          {brief.positions.map((position, i) => (
            <div key={position.id} className="space-y-1">
              <PositionCard position={position} index={i} />
              {mixById.get(position.id) ? (
                <p className="px-1 text-xs text-slate-500">
                  Case rests on {describeMix(mixById.get(position.id)!.counts)}.
                </p>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      {brief.analysis.contestedPassages.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Scale className="h-5 w-5" aria-hidden="true" />
              Where they read the same text differently
            </CardTitle>
            <CardDescription>
              Counted, not judged: these are the passages more than one position argues from.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {brief.analysis.contestedPassages.map((contested) => (
              <div key={contested.citation}>
                <h4 className="text-sm font-semibold text-slate-900">{contested.citation}</h4>
                {contested.verse ? (
                  <blockquote className="mt-1 rounded-md bg-emerald-50/60 px-3 py-2 text-sm text-slate-800">
                    &ldquo;{contested.verse.text}&rdquo;
                  </blockquote>
                ) : null}
                <ul className="mt-2 space-y-2">
                  {contested.readings.map((reading, i) => (
                    <li key={`${reading.positionId}-${i}`} className="text-sm">
                      <span className="font-medium text-slate-800">{reading.positionLabel}</span>
                      <span className="block text-xs uppercase tracking-wide text-slate-500">
                        {describeKind(reading.kind)}
                      </span>
                      <span className="block text-slate-700">{reading.argument}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {brief.analysis.distinctivePassages.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Passages only one position brings</CardTitle>
            <CardDescription>
              Often the most useful thing here: the text the other positions have to account for and
              do not mention.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {brief.analysis.distinctivePassages.map((row) => (
                <li key={row.positionId} className="text-sm">
                  <span className="font-medium text-slate-800">{row.positionLabel}:</span>{' '}
                  <span className="text-slate-700">{row.citations.join(', ')}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {brief.sharedConvictions.length > 0 || brief.openDisagreements.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">What is shared, and what is still disputed</CardTitle>
            <CardDescription>
              Written by a human curator, not computed. Weigh it as one person&rsquo;s reading of
              the landscape.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {brief.sharedConvictions.length > 0 ? (
              <div>
                <h4 className="text-sm font-semibold text-slate-800">Held in common</h4>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {brief.sharedConvictions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {brief.openDisagreements.length > 0 ? (
              <div>
                <h4 className="text-sm font-semibold text-slate-800">Genuinely open</h4>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {brief.openDisagreements.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {brief.passages.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Quote className="h-5 w-5" aria-hidden="true" />
              Sources discussing this subject
            </CardTitle>
            <CardDescription>
              Retrieved across every organisation you can reach, including preaching nobody has
              catalogued against a position yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {brief.passages.map((passage, i) => (
              <div key={`${passage.sourceId}-${i}`}>
                <p className="text-sm font-medium text-slate-800">
                  {passage.sourceTitle}
                  <span className="font-normal text-slate-500"> &mdash; {passage.author}</span>
                  {passage.organisationName ? (
                    <span className="font-normal text-slate-500">, {passage.organisationName}</span>
                  ) : null}
                </p>
                <p className="text-xs text-slate-500">
                  {passage.kind.toLowerCase().replace(/_/g, ' ')}
                  {passage.traditionName ? ` -- ${passage.traditionName}` : ''}
                  {passage.isOwnChurch ? ' -- your own congregation' : ''}
                  {passage.locator ? ` -- ${passage.locator}` : ''}
                </p>
                <blockquote className="mt-1 border-l-2 border-slate-200 pl-3 text-sm italic text-slate-700">
                  &ldquo;{passage.content}&rdquo;
                </blockquote>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {brief.sources.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Library className="h-5 w-5" aria-hidden="true" />
              Go and read these
            </CardTitle>
            <CardDescription>
              Every attribution above points at one of these works. Check it for yourself.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {brief.sources.map((source) => (
                <li key={source.id || source.title} className="text-sm">
                  <span className="font-medium text-slate-800">{source.title}</span>
                  <span className="text-slate-500"> &mdash; {source.author}</span>
                  {source.organisation?.name ? (
                    <span className="text-slate-500">, {source.organisation.name}</span>
                  ) : null}
                  <span className="block text-xs text-slate-500">
                    {source.kind.toLowerCase().replace(/_/g, ' ')}
                    {source.publishedOn ? ` -- ${source.publishedOn}` : ''}
                    {source.licenseNote ? ` -- ${source.licenseNote}` : ''}
                  </span>
                  {source.sourceUrl ? (
                    <a
                      className="text-xs text-plum-800 underline"
                      href={source.sourceUrl}
                      rel="noopener noreferrer nofollow"
                      target="_blank"
                    >
                      Open the source
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {brief.provenance.caveats.length > 0 ? (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Info className="h-4 w-4" aria-hidden="true" />
              What this brief cannot tell you
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              {brief.provenance.caveats.map((caveat) => (
                <li key={caveat}>{caveat}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
