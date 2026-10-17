import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ShieldAlert, CalendarDays, Building2, UserRound, Users } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { PromotionApprovalActions } from '@/components/admin/PromotionApprovalActions'
import { ListingFeeSettings } from '@/components/admin/ListingFeeSettings'
import { formatCents } from '@/lib/listings/input'

export const metadata = { title: 'Promotion requests | MyVow' }
export const dynamic = 'force-dynamic'

const TYPE_ICON = { EVENT: CalendarDays, PROGRAM: Building2, GROUP: Users, COACH_PROFILE: UserRound } as const

export default async function AdminPromotionsPage() {
  const queue = await prisma.promotionRequest.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    include: { user: { select: { displayName: true, email: true } } },
  })

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-mv-plum">Promotion requests</h1>
        <p className="text-slate-500 mt-1">
          Requests to promote an event, program, group or coach storefront, waiting for review. What
          approving does depends on what it is: a FREE event or program goes live at once; a PAID one goes
          live once the submitter pays the listing fee set below; a group or coach storefront is only
          cleared, and the submitter still chooses an admin-priced placement and pays to be boosted.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Listing fees for paid events and programs</CardTitle>
        </CardHeader>
        <CardContent>
          <ListingFeeSettings />
        </CardContent>
      </Card>

      {queue.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing pending review.</p>
      ) : (
        <div className="grid gap-4">
          {queue.map((item) => {
            const details = item.details as {
              title?: string
              description?: string
              category?: string
              isFree?: boolean
              priceCents?: number
              currency?: string
            }
            const Icon = TYPE_ICON[item.entityType as keyof typeof TYPE_ICON] ?? CalendarDays
            return (
              <Card key={item.id}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Icon className="w-4 h-4 text-plum-500" />
                    {details?.title ?? 'Untitled'}
                    <Badge variant="outline">{item.entityType}</Badge>
                    {(item.entityType === 'EVENT' || item.entityType === 'PROGRAM') && (
                      <Badge variant={details?.isFree === false ? 'warning' : 'secondary'}>
                        {details?.isFree === false
                          ? `Paid ${formatCents(details.priceCents ?? 0, details.currency ?? 'USD')} - listing fee due after approval`
                          : 'Free - live on approval'}
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {item.moderationFlag && (
                    <p className="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
                      {item.moderationFlag}
                    </p>
                  )}
                  <p className="text-sm text-slate-700">{details?.description}</p>
                  <p className="text-xs text-slate-400">
                    {item.user.displayName ?? item.user.email} · {formatDate(item.createdAt)}
                  </p>
                  <PromotionApprovalActions promotionId={item.id} />
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
