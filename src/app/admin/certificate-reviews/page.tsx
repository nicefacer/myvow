import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'
import { decryptFromBytes } from '@/lib/encryption'

export const metadata = { title: 'Certificate Reviews | MyVow Admin' }
export const dynamic = 'force-dynamic'

function open(sealed: Uint8Array | null): string {
  if (!sealed) return 'No AI draft available — review the score and answers directly.'
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(could not decrypt)'
  }
}

export default async function CertificateReviewsPage() {
  const reviews = await prisma.certificateReview.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    include: {
      enrollment: {
        select: {
          completedAt: true,
          tier: true,
          course: { select: { title: true, passMarkBps: true } },
        },
      },
    },
  })

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Certificate reviews</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Every certificate is approved by a person. The score below is calculated
        deterministically from the objective questions; the AI draft is a reading of the
        reflection answers and decides nothing.
      </p>

      {reviews.length === 0 && (
        <p className="mt-6 text-sm text-slate-500">Nothing awaiting review.</p>
      )}

      <div className="mt-6 space-y-4">
        {reviews.map((review) => {
          const passed = review.objectiveScoreBps >= review.enrollment.course.passMarkBps
          return (
            <Card key={review.id}>
              <CardHeader>
                <CardTitle className="text-base">
                  {review.enrollment.course.title} &mdash;{' '}
                  <span className={passed ? 'text-green-700' : 'text-amber-700'}>
                    {(review.objectiveScoreBps / 100).toFixed(0)}%
                  </span>{' '}
                  <span className="text-sm font-normal text-slate-500">
                    (pass mark {(review.enrollment.course.passMarkBps / 100).toFixed(0)}%)
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-xs text-slate-500">
                  {review.enrollment.tier === 'COUPLE' ? 'Couple' : 'One person'} &middot;
                  submitted{' '}
                  {review.enrollment.completedAt
                    ? format(review.enrollment.completedAt, 'd MMM yyyy, HH:mm')
                    : '—'}
                </p>
                <div>
                  <p className="font-medium">AI reading of the reflection answers</p>
                  <p className="whitespace-pre-line text-slate-700">
                    {open(review.encryptedAiDraft)}
                  </p>
                  {review.aiModelVersion && (
                    <p className="mt-1 text-xs text-slate-500">{review.aiModelVersion}</p>
                  )}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
