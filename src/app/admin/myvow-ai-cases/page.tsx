import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { format } from 'date-fns'

export const metadata = {
  title: 'Human Case Reviews | ChatRestore',
}

export default async function HumanCaseReviewPage() {
  const reviews = await prisma.humanReview.findMany({
    include: {
      caseProfile: {
        include: {
          user: true,
          restorationPlans: {
            where: { status: 'ACTIVE' },
            include: { days: { select: { id: true, completedAt: true, skippedAt: true } } },
            take: 1,
          },
        }
      },
      reviewer: true,
    },
    orderBy: {
      createdAt: 'desc',
    },
  })

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-gray-900">Human Case Reviews</h1>
        <p className="text-gray-500 mt-2">
          Manage user-submitted cases requesting professional or pastoral oversight.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-500">Awaiting Review</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{reviews.filter(r => r.status === 'PENDING').length}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Case Queue</CardTitle>
          <CardDescription>Users who have requested a human case review for their situation.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-gray-500 uppercase bg-gray-50 border-b">
                <tr>
                  <th className="px-6 py-3 font-medium">Requested</th>
                  <th className="px-6 py-3 font-medium">User</th>
                  <th className="px-6 py-3 font-medium">Crisis Level</th>
                  <th className="px-6 py-3 font-medium">Assigned To</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {reviews.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                      No cases are currently awaiting review.
                    </td>
                  </tr>
                ) : (
                  reviews.map((review) => (
                    <tr key={review.id} className="bg-white hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-gray-600">
                        {format(new Date(review.createdAt), 'MMM d, yyyy')}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="font-medium text-gray-900">{review.caseProfile.user.firstName} {review.caseProfile.user.lastName}</div>
                        {(() => {
                          const plan = review.caseProfile.restorationPlans[0]
                          if (!plan) return <div className="text-xs text-gray-400 mt-0.5">No active plan</div>
                          const done = plan.days.filter(d => d.completedAt).length
                          return (
                            <div className="text-xs text-emerald-700 mt-0.5">
                              Plan: {done}/{plan.days.length} days · {plan.pathway}
                            </div>
                          )
                        })()}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">
                          {review.caseProfile.escalationStatus || 'Unknown'}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-gray-500">
                        {review.reviewer ? `${review.reviewer.firstName} ${review.reviewer.lastName}` : 'Unassigned'}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <Badge variant={review.status === 'PENDING' ? 'outline' : 'default'}>
                          {review.status}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right space-x-3">
                        <button className="text-plum-800 hover:text-plum-950 font-medium text-sm">
                          Open Case File
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
