import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { BlogHub } from '@/components/blog/BlogHub'

export const metadata: Metadata = { title: 'Blog · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffBlogPage() {
  await requireUser('/auth/s/login')
  return <BlogHub basePath="/staff/dashboard" />
}
