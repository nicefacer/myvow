import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { FileText, CalendarDays, ShoppingBag } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatDistanceToNow } from 'date-fns'
import { ApprovalActions } from '@/components/admin/ApprovalActions'

export const metadata = {
  title: 'Content Approval | MyVow',
}

export const dynamic = 'force-dynamic'

const TYPE_META = {
  BLOG_POST: { label: 'Blog post', icon: FileText, color: 'text-plum-600' },
  EVENT: { label: 'Event', icon: CalendarDays, color: 'text-blue-500' },
  PRODUCT: { label: 'Product', icon: ShoppingBag, color: 'text-rose-500' },
} as const

type QueueItem = {
  id: string
  title: string
  type: keyof typeof TYPE_META
  author: string
  createdAt: Date
}

export default async function AdminContentApprovalPage() {
  const [blogs, events, products] = await Promise.all([
    prisma.blogPost.findMany({
      where: { status: 'PENDING_APPROVAL' },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        createdAt: true,
        author: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.event.findMany({
      where: { status: 'PENDING_APPROVAL' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true, createdAt: true },
    }),
    prisma.product.findMany({
      where: { status: 'PENDING_APPROVAL' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, createdAt: true },
    }),
  ])

  const queue: QueueItem[] = [
    ...blogs.map((b) => ({
      id: b.id,
      title: b.title,
      type: 'BLOG_POST' as const,
      author: `${b.author.firstName} ${b.author.lastName}`,
      createdAt: b.createdAt,
    })),
    ...events.map((e) => ({
      id: e.id,
      title: e.title,
      type: 'EVENT' as const,
      author: 'Events team',
      createdAt: e.createdAt,
    })),
    ...products.map((p) => ({
      id: p.id,
      title: p.name,
      type: 'PRODUCT' as const,
      author: 'Shop',
      createdAt: p.createdAt,
    })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())

  const counts = [
    { label: 'All pending', value: queue.length },
    { label: 'Blog posts', value: blogs.length },
    { label: 'Events', value: events.length },
    { label: 'Shop items', value: products.length },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Content Moderation Queue</h1>
        <p className="text-gray-500 text-sm">
          Review and approve submitted content before it goes live.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {counts.map((stat) => (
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

      <Card>
        <CardHeader>
          <CardTitle>Pending approval</CardTitle>
        </CardHeader>
        <CardContent>
          {queue.length === 0 ? (
            <p className="text-sm text-gray-400 py-12 text-center">
              Nothing is waiting for approval.
            </p>
          ) : (
            <div className="divide-y">
              {queue.map((item) => {
                const meta = TYPE_META[item.type]
                return (
                  <div
                    key={`${item.type}-${item.id}`}
                    className="py-4 flex flex-col sm:flex-row sm:items-center gap-4"
                  >
                    <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                      <meta.icon className={`w-5 h-5 ${meta.color}`} />
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-gray-900 truncate">{item.title}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <Badge variant="outline" className="text-xs">
                          {meta.label}
                        </Badge>
                        <span className="text-xs text-gray-500">{item.author}</span>
                        <span className="text-xs text-gray-400">
                          {formatDistanceToNow(item.createdAt, { addSuffix: true })}
                        </span>
                      </div>
                    </div>

                    <ApprovalActions entityId={item.id} entityType={item.type} />
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
