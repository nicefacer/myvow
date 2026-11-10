import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { format } from 'date-fns'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'
import { REASON_MIN_LENGTH } from '@/lib/identity-reveal'

export const metadata = {
  title: 'AI Quality Management | ChatRestore',
}

export const dynamic = 'force-dynamic'

/**
 * Quality signal comes from two real sources:
 *   ChatFeedback — thumbs-down ratings with an optional category and note
 *   SafetyEvent  — risk classifications raised by the safety layer
 */
export default async function AIQualityManagementPage() {
  const [negativeFeedback, positiveCount, negativeCount, awaitingCuration, openSafetyEvents] =
    await Promise.all([
      prisma.chatFeedback.findMany({
        where: { rating: 'THUMBS_DOWN' },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          // Name revealed on demand and recorded, never joined off User.
          user: { select: { id: true } },
        },
      }),
      prisma.chatFeedback.count({ where: { rating: 'THUMBS_UP' } }),
      prisma.chatFeedback.count({ where: { rating: 'THUMBS_DOWN' } }),
      prisma.chatFeedback.count({
        where: { rating: 'THUMBS_UP', approvedForTraining: false },
      }),
      prisma.safetyEvent.count({ where: { status: 'PENDING' } }),
    ])

  const total = positiveCount + negativeCount
  const satisfaction = total > 0 ? `${Math.round((positiveCount / total) * 100)}%` : '—'

  const summary = [
    { label: 'Negative ratings', value: String(negativeCount) },
    { label: 'Satisfaction', value: satisfaction },
    { label: 'Awaiting curation', value: String(awaitingCuration) },
    { label: 'Open safety events', value: String(openSafetyEvents) },
  ]

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-gray-900">AI Quality Management</h1>
        <p className="text-gray-500 mt-2">
          Review flagged AI responses, rating trends, and unsafe generation logs.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {summary.map((item) => (
          <Card key={item.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-gray-500">{item.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{item.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent negative feedback</CardTitle>
        </CardHeader>
        <CardContent>
          {negativeFeedback.length === 0 ? (
            <p className="text-sm text-gray-500 py-10 text-center">
              No negative feedback recorded yet.
            </p>
          ) : (
            <div className="divide-y">
              {negativeFeedback.map((entry) => (
                <div key={entry.id} className="py-4 flex flex-col sm:flex-row sm:gap-6">
                  <div className="sm:w-52 shrink-0">
                    <p className="text-sm font-medium text-gray-900">
                      {entry.user ? 'Member' : 'Anonymous member'}
                    </p>
                    <p className="text-xs text-gray-500">
                      {format(entry.createdAt, 'd MMM yyyy, HH:mm')}
                    </p>
                    {entry.user && (
                      <div className="mt-2">
                        <RevealMemberIdentity
                          userId={entry.user.id}
                          surface="moderation"
                          reasonMinLength={REASON_MIN_LENGTH}
                        />
                      </div>
                    )}
                    {entry.category && (
                      <Badge variant="outline" className="mt-2 text-xs">
                        {entry.category}
                      </Badge>
                    )}
                  </div>
                  <div className="flex-1 mt-2 sm:mt-0">
                    {entry.notes ? (
                      <p className="text-sm text-gray-700">{entry.notes}</p>
                    ) : (
                      <p className="text-sm text-gray-500 italic">No note left.</p>
                    )}
                    {entry.anonymizedOutput && (
                      <p className="text-xs text-gray-500 mt-2 bg-gray-50 border rounded-lg p-3 line-clamp-4">
                        {entry.anonymizedOutput}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
