import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { BlogHub } from '@/components/blog/BlogHub'

export const metadata: Metadata = { title: 'Blog · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffBlogPage() {
  const user = await requireUser('/auth/s/login')
  const plan = await getUserPlan(user.id)
  return <BlogHub basePath="/staff/dashboard" currentPlan={plan} upgradeHref="/staff/dashboard/upgrade" />
}
