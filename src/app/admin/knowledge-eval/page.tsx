/**
 * The judgement queue: real questions, and the passages that might answer them.
 *
 * This is where the acceptance bar's recall number actually comes from.
 * docs/knowledge-platform-eval.md explains why it cannot come from anywhere
 * else: a question set authored by whoever built the retrieval measures how
 * well retrieval finds passages that person chose, which is a number that only
 * goes up. These questions were asked by members and these verdicts come from
 * the library's own leaders.
 *
 * One question at a time, deliberately. Pooling candidates needs an embedding
 * and three retrieval queries, and a page that did that for twenty questions
 * at once would be slow enough that nobody judged anything.
 */
import { prisma } from '@/lib/prisma'
import { judgingQueue, poolCandidates, MIN_JUDGED_QUESTIONS } from '@/lib/knowledge/eval-judging'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EvalJudgementForm } from '@/components/admin/EvalJudgementForm'

export const metadata = { title: 'Knowledge: Answer Quality | MyVow Admin' }
export const dynamic = 'force-dynamic'

/** Libraries with questions waiting, so a judge can pick one. */
async function librariesWithQuestions() {
  const grouped = await prisma.evalQuestion.groupBy({
    by: ['ownerId'],
    where: { judgements: { none: {} } },
    _count: { _all: true },
  })
  if (grouped.length === 0) return []
  const owners = await prisma.knowledgeOwner.findMany({
    where: { id: { in: grouped.map((g) => g.ownerId) } },
    select: { id: true, displayName: true, kind: true },
  })
  const waiting = new Map(grouped.map((g) => [g.ownerId, g._count._all]))
  return owners
    .map((o) => ({ ...o, waiting: waiting.get(o.id) ?? 0 }))
    .sort((a, b) => b.waiting - a.waiting)
}

export default async function KnowledgeEvalPage({
  searchParams,
}: {
  searchParams: Promise<{ owner?: string }>
}) {
  // Access: the layout.tsx beside this file holds this page's access check
  // (requireAdminPage), so it covers any route added beneath this path too.
  const { owner: ownerId } = await searchParams
  const libraries = await librariesWithQuestions()

  if (!ownerId) {
    return (
      <div className="space-y-6 p-6">
        <Header />
        {libraries.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-slate-500">
              No questions are waiting to be judged. Questions appear here only from members who
              have agreed to it.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Libraries with questions waiting</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {libraries.map((library) => (
                <a
                  key={library.id}
                  href={`/admin/knowledge-eval?owner=${encodeURIComponent(library.id)}`}
                  className="block rounded border border-slate-200 p-3 hover:border-slate-400"
                >
                  <span className="font-medium text-slate-800">{library.displayName}</span>
                  <span className="ml-2 text-xs text-slate-500">({library.kind})</span>
                  <span className="ml-2 text-slate-600">
                    {library.waiting} waiting
                  </span>
                </a>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    )
  }

  const [queue, judged] = await Promise.all([
    judgingQueue({ ownerId, max: 1 }),
    prisma.evalQuestion.count({ where: { ownerId, judgements: { some: {} } } }),
  ])
  const question = queue[0]
  const candidates = question ? await poolCandidates(question.id) : []

  return (
    <div className="space-y-6 p-6">
      <Header />

      <Card>
        <CardContent className="py-4 text-sm text-slate-700">
          <p>
            <span className="font-medium">{judged}</span> of {MIN_JUDGED_QUESTIONS} questions judged
            for this library.{' '}
            {judged < MIN_JUDGED_QUESTIONS ? (
              <span className="text-slate-600">
                Below {MIN_JUDGED_QUESTIONS} the quality gates report NOT MEASURED, because one
                question would move Recall@10 by a full percentage point.
              </span>
            ) : (
              <span className="text-slate-600">Enough to measure against.</span>
            )}
          </p>
        </CardContent>
      </Card>

      {!question ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-slate-500">
            Nothing left to judge for this library.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">A member asked</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <blockquote className="border-l-4 border-slate-300 pl-4 text-slate-800">
              {question.questionText}
            </blockquote>
            <p className="text-xs text-slate-500">
              Mark each passage below as answering this question or not. Passages that more than one
              search method found are listed first. Some of these were never shown to the member --
              that is on purpose, so the measurement can see what the answer missed.
            </p>
            <EvalJudgementForm questionId={question.id} candidates={candidates} />
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function Header() {
  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Answer quality</h1>
      <p className="mt-1 text-sm text-slate-600">
        Questions members asked, with passages from their own library. Your verdicts are what the
        recall figures in the acceptance bar are measured against -- nobody outside the tradition
        can supply them.
      </p>
      <p className="mt-2 text-xs text-slate-500">
        These are members&rsquo; own words, kept only where they agreed to it, and never from a
        conversation involving danger or a crisis. Who asked is not recorded against the question.
      </p>
    </div>
  )
}
