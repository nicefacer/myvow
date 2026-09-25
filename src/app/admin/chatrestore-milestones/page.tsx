import { Milestone } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { prisma } from '@/lib/prisma'
import { MilestoneManager } from '@/components/admin/MilestoneManager'

export const metadata = { title: 'ChatRestore Milestones | MyVow' }

export const dynamic = 'force-dynamic'

export default async function AdminAiMilestonesPage() {
  const milestones = await prisma.aiMilestone.findMany({
    orderBy: [{ targetDate: 'asc' }, { sortOrder: 'asc' }],
  })

  const stats = [
    { label: 'Published', value: milestones.filter((m) => m.isPublished).length },
    { label: 'Drafts', value: milestones.filter((m) => !m.isPublished).length },
    { label: 'Shipped', value: milestones.filter((m) => m.status === 'COMPLETED').length },
    { label: 'In progress', value: milestones.filter((m) => m.status === 'IN_PROGRESS').length },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Milestone className="h-6 w-6" /> ChatRestore Milestones
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          The investor-facing roadmap. Published milestones appear on the ChatRestore subdomain at{' '}
          <code>/milestones</code>; drafts stay here until you publish them.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{stat.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stat.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <MilestoneManager
        milestones={milestones.map((m) => ({
          id: m.id,
          title: m.title,
          summary: m.summary,
          detail: m.detail,
          status: m.status,
          period: m.period,
          targetDate: m.targetDate?.toISOString() ?? null,
          completedAt: m.completedAt?.toISOString() ?? null,
          progress: m.progress,
          sortOrder: m.sortOrder,
          isPublished: m.isPublished,
        }))}
      />
    </div>
  )
}
