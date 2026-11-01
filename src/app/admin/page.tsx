import Link from 'next/link'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  TrendingUp,
  Users,
  Heart,
  Calendar,
  DollarSign,
  BookOpen,
  Plus,
  Sparkles,
  ShieldCheck,
  Landmark,
  ListTodo,
} from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { formatCurrency } from '@/lib/utils'
import { RevenueChart, type RevenuePoint } from '@/components/admin/RevenueChart'
import { calculateMissionCriticalMetrics } from '@/lib/analytics/mission-critical-metrics'
import { MissionCriticalDashboard } from '@/components/admin/MissionCriticalDashboard'
import { AlertsStrip } from '@/components/notifications/AlertsStrip'
import { loadAlerts } from '@/lib/notifications/alerts'
import { requireUser } from '@/lib/session'

export const dynamic = 'force-dynamic'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Icon + colour for each audit action we surface in the activity feed. */
const ACTIVITY_STYLE: Record<string, { icon: typeof Heart; color: string }> = {
  CREATE: { icon: Plus, color: 'text-leaf-600' },
  UPDATE: { icon: BookOpen, color: 'text-blue-600' },
  DELETE: { icon: ShieldCheck, color: 'text-red-600' },
  LOGIN: { icon: Users, color: 'text-mv-plum' },
  EXPORT: { icon: BookOpen, color: 'text-purple-600' },
  VIEW: { icon: BookOpen, color: 'text-gray-500' },
}

function relativeTime(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export default async function AdminDashboard() {
  const me = await requireUser('/auth/d/login')
  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)

  const [
    revenueAgg,
    activeBeneficiaries,
    workshopsThisMonth,
    restoredCases,
    monthlyRevenueRows,
    recentActivity,
    missionCriticalMetrics,
  ] = await Promise.all([
    prisma.covenantPayment.aggregate({
      where: { status: 'COMPLETED' },
      _sum: { amount: true },
    }),
    prisma.beneficiary.count(),
    prisma.event.count({ where: { startDate: { gte: monthStart } } }),
    // Cross-user, admin-wide aggregate -- deliberately on the elevated
    // client (Slice 7 RLS; covenant_case_profiles has no policy for "every
    // restored case platform-wide").
    prismaElevated.covenantCaseProfile.count({ where: { status: 'RESTORED' } }),
    prisma.$queryRaw<{ month: Date; total: number }[]>`
      SELECT DATE_TRUNC('month', "createdAt") AS month, SUM(amount)::float AS total
      FROM "covenant_payments"
      WHERE "status" = 'COMPLETED' AND "createdAt" >= NOW() - INTERVAL '12 months'
      GROUP BY DATE_TRUNC('month', "createdAt")
      ORDER BY month ASC
    `,
    prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: {
        id: true,
        action: true,
        entity: true,
        userEmail: true,
        createdAt: true,
      },
    }),
    calculateMissionCriticalMetrics({ startDate: monthStart, endDate: new Date() }),
  ])

  const revenueData: RevenuePoint[] = monthlyRevenueRows.map((row) => ({
    month: MONTHS[new Date(row.month).getMonth()],
    amount: Number(row.total ?? 0),
  }))

  const stats = [
    {
      title: 'Subscription Revenue',
      value: formatCurrency(Number(revenueAgg._sum.amount ?? 0)),
      icon: DollarSign,
    },
    { title: 'Beneficiaries', value: String(activeBeneficiaries), icon: Users },
    { title: 'Events This Month', value: String(workshopsThisMonth), icon: Calendar },
    { title: 'Marriages Restored', value: String(restoredCases), icon: Heart },
  ]

  const alerts = await loadAlerts(me.id)

  return (
    <div className="space-y-6">
      <AlertsStrip alerts={alerts} centerHref="/admin/notifications" />
      <div>
        <h1 className="text-3xl font-bold">Ministry Dashboard</h1>
        <p className="text-gray-500">Welcome back, Admin. Here&apos;s your ministry overview.</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.title}>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500">{stat.title}</p>
                  <p className="text-2xl font-bold mt-1">{stat.value}</p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-mv-mist flex items-center justify-center">
                  <stat.icon className="w-5 h-5 text-mv-plum" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Mission-Critical Metrics (Day-One Core Operational & Commercial Control) */}
      <MissionCriticalDashboard initialData={missionCriticalMetrics} />

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Subscription revenue trend */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-plum-800" />
              ChatRestore Revenue — last 12 months
            </CardTitle>
          </CardHeader>
          <CardContent>
            <RevenueChart data={revenueData} />
          </CardContent>
        </Card>

        {/* Recent activity, straight from the audit log */}
        <Card>
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
          </CardHeader>
          <CardContent>
            {recentActivity.length === 0 ? (
              <p className="text-sm text-gray-400 py-6 text-center">
                No recorded activity yet.
              </p>
            ) : (
              <div className="space-y-4">
                {recentActivity.map((entry) => {
                  const style = ACTIVITY_STYLE[entry.action] ?? ACTIVITY_STYLE.VIEW
                  return (
                    <div key={entry.id} className="flex gap-3 pb-4 border-b last:border-0 last:pb-0">
                      <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                        <style.icon className={`w-4 h-4 ${style.color}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm">
                          {entry.action} · {entry.entity}
                        </p>
                        <p className="text-sm text-gray-500 truncate">
                          {entry.userEmail ?? 'System'}
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                          {relativeTime(entry.createdAt)}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {[
              // First row: the planning documents behind what gets built next.
              // It is the page an administrator looks for when deciding what to
              // work on, which is the question this dashboard is open to answer.
              { label: 'To Do NEXT', href: '/admin/to-do-next', icon: ListTodo },
              { label: 'Mission-Critical Metrics', href: '/admin/mission-critical', icon: TrendingUp },
              { label: 'FinanceReport', href: '/admin/finance-report', icon: Landmark },
              { label: 'ChatRestore Revenue', href: '/admin/chatrestore-revenue', icon: Sparkles },
              { label: 'Add New Product', href: '/admin/products', icon: Plus },
              { label: 'Process Payroll', href: '/admin/payroll', icon: DollarSign },
              { label: 'Schedule Event', href: '/admin/events', icon: Calendar },
              { label: 'Write Blog Post', href: '/admin/blog/new', icon: BookOpen },
              { label: 'Manage Beneficiaries', href: '/admin/beneficiaries', icon: Users },
            ].map((action) => (
              <Link
                key={action.href}
                href={action.href}
                className="flex items-center gap-3 p-3 rounded-lg hover:bg-gray-50 transition-colors group"
              >
                <div className="w-8 h-8 rounded-lg bg-rose-100 flex items-center justify-center group-hover:bg-rose-200 transition-colors">
                  <action.icon className="w-4 h-4 text-plum-900" />
                </div>
                <span className="font-medium text-sm">{action.label}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
