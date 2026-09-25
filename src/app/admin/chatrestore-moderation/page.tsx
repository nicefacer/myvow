import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { format } from 'date-fns'
import { openTriggerMessage } from '@/lib/safety'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'
import { REASON_MIN_LENGTH } from '@/lib/identity-reveal'

export const metadata = {
  title: 'Community Moderation | ChatRestore',
}

export const dynamic = 'force-dynamic'

const STATUS_VARIANT: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-red-100 text-red-800',
}

/**
 * Moderation queue driven by CovenantCommunityPost.moderationStatus, plus the
 * safety events raised against members.
 */
export default async function CommunityModerationPage() {
  const [pendingPosts, pendingCount, approvedCount, rejectedCount, safetyEvents] =
    await Promise.all([
      prisma.covenantCommunityPost.findMany({
        where: { moderationStatus: 'PENDING' },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          // The author's name is not joined off User -- it is revealed on
          // demand and recorded. Only the id is carried, to key that reveal.
          user: { select: { id: true } },
          room: { select: { name: true } },
          _count: { select: { comments: true } },
        },
      }),
      prisma.covenantCommunityPost.count({ where: { moderationStatus: 'PENDING' } }),
      prisma.covenantCommunityPost.count({ where: { moderationStatus: 'APPROVED' } }),
      prisma.covenantCommunityPost.count({ where: { moderationStatus: 'REJECTED' } }),
      prisma.safetyEvent.findMany({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ])

  const summary = [
    { label: 'Awaiting review', value: String(pendingCount) },
    { label: 'Approved', value: String(approvedCount) },
    { label: 'Rejected', value: String(rejectedCount) },
    { label: 'Open safety events', value: String(safetyEvents.length) },
  ]

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-gray-900">Community Moderation</h1>
        <p className="text-gray-500 mt-2">
          Posts held for review, and safety events raised against members.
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
          <CardTitle>Posts awaiting review</CardTitle>
        </CardHeader>
        <CardContent>
          {pendingPosts.length === 0 ? (
            <p className="text-sm text-gray-400 py-10 text-center">
              Nothing is waiting for moderation.
            </p>
          ) : (
            <div className="divide-y">
              {pendingPosts.map((post) => (
                <div key={post.id} className="py-4">
                  <div className="flex flex-wrap items-center gap-3 mb-2">
                    <span className="text-sm font-medium text-gray-900">
                      {post.isAnonymous ? 'Anonymous member' : 'Member'}
                    </span>
                    <Badge variant="outline" className="text-xs">
                      {post.room.name}
                    </Badge>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded ${STATUS_VARIANT[post.moderationStatus]}`}
                    >
                      {post.moderationStatus}
                    </span>
                    <span className="text-xs text-gray-400 ml-auto">
                      {format(post.createdAt, 'd MMM yyyy, HH:mm')}
                    </span>
                  </div>
                  {/* An anonymous post's author is not revealable from here:
                      the member chose anonymity for this post, and a reveal
                      control would undo that choice rather than account for a
                      needed look. */}
                  {!post.isAnonymous && (
                    <div className="mb-2">
                      <RevealMemberIdentity
                        userId={post.userId}
                        surface="moderation"
                        reasonMinLength={REASON_MIN_LENGTH}
                        label="Reveal author"
                      />
                    </div>
                  )}
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">{post.content}</p>
                  <p className="text-xs text-gray-400 mt-2">
                    {post._count.comments} comment{post._count.comments === 1 ? '' : 's'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Open safety events</CardTitle>
        </CardHeader>
        <CardContent>
          {safetyEvents.length === 0 ? (
            <p className="text-sm text-gray-400 py-10 text-center">No open safety events.</p>
          ) : (
            <div className="divide-y">
              {safetyEvents.map((event) => (
                <div key={event.id} className="py-4 flex flex-wrap items-start gap-3">
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded ${
                      event.riskLevel === 'URGENT'
                        ? 'bg-red-100 text-red-800'
                        : 'bg-orange-100 text-orange-800'
                    }`}
                  >
                    {event.riskLevel}
                  </span>
                  <div className="flex-1 min-w-[240px]">
                    <p className="text-sm text-gray-700">{openTriggerMessage(event)}</p>
                    <p className="text-xs text-gray-500 mt-1">Action taken: {event.actionTaken}</p>
                  </div>
                  <span className="text-xs text-gray-400">
                    {format(event.createdAt, 'd MMM yyyy, HH:mm')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
