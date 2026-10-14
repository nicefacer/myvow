import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { BlogHub } from '@/components/blog/BlogHub'

export const metadata: Metadata = { title: 'Blog · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientBlogPage() {
  const user = await requireUser('/auth/c/login')
  const plan = await getUserPlan(user.id)
  return <BlogHub basePath="/client/dashboard" currentPlan={plan} upgradeHref="/client/dashboard/upgrade" />
}
