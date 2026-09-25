import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'


export default async function CovenantRevenuePage() {
  // Cross-user, admin-wide listing -- deliberately on the elevated client
  // (Slice 7 RLS; this page lists every subscriber, not one user's own).
  const subscriptions = await prismaElevated.covenantSubscription.findMany({
    // Only the id off User -- name/email are revealed on demand and recorded.
    include: {
      user: { select: { id: true } }
    },
    orderBy: {
      createdAt: 'desc'
    },
    take: 50
  })

  const payments = await prisma.covenantPayment.findMany({
    include: {
      user: { select: { id: true } }
    },
    orderBy: {
      createdAt: 'desc'
    },
    take: 50
  })

  // Basic Revenue Stats
  const activeSubs = subscriptions.filter(s => s.status === 'ACTIVE').length
  const totalRevenue = payments
    .filter(p => p.status === 'COMPLETED')
    .reduce((sum, p) => sum + Number(p.amount), 0)

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">ChatRestore Revenue</h1>
        <p className="text-gray-500 mt-2">Manage AI subscriptions and crisis pass payments.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-gray-500">Active Subscriptions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-gray-900">{activeSubs}</div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-gray-500">Total Revenue</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-600">${totalRevenue.toFixed(2)}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Subscriptions */}
        <Card>
          <CardHeader>
            <CardTitle>Recent Subscriptions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {subscriptions.map(sub => (
                <div key={sub.id} className="flex justify-between items-center p-3 border rounded-lg">
                  <div>
                    <RevealMemberIdentity userId={sub.user.id} surface="reports" />
                    <p className="text-xs text-gray-500">{sub.planType}</p>
                  </div>
                  <Badge variant={sub.status === 'ACTIVE' ? 'default' : 'secondary'}>
                    {sub.status}
                  </Badge>
                </div>
              ))}
              {subscriptions.length === 0 && <p className="text-sm text-gray-500">No subscriptions yet.</p>}
            </div>
          </CardContent>
        </Card>

        {/* Recent Payments */}
        <Card>
          <CardHeader>
            <CardTitle>Recent Payments</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {payments.map(payment => (
                <div key={payment.id} className="flex justify-between items-center p-3 border rounded-lg">
                  <div>
                    <RevealMemberIdentity userId={payment.user.id} surface="reports" />
                    <p className="text-xs text-gray-500">{payment.description}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-sm">${Number(payment.amount).toFixed(2)}</p>
                    <Badge variant={payment.status === 'COMPLETED' ? 'outline' : 'destructive'} className="mt-1">
                      {payment.status}
                    </Badge>
                  </div>
                </div>
              ))}
              {payments.length === 0 && <p className="text-sm text-gray-500">No payments yet.</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
