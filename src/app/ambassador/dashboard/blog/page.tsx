import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { BlogHub } from '@/components/blog/BlogHub'

export const metadata: Metadata = { title: 'Blog · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorBlogPage() {
  const user = await requireUser('/auth/a/login')
  const plan = await getUserPlan(user.id)
  return <BlogHub basePath="/ambassador/dashboard" currentPlan={plan} upgradeHref="/ambassador/dashboard/upgrade" />
}
