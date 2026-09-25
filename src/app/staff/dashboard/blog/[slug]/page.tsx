import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { PostReader } from '@/components/blog/PostReader'

export const metadata: Metadata = { title: 'Post · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffBlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireUser('/auth/s/login')
  const { slug } = await params
  return <PostReader slug={slug} basePath="/staff/dashboard" />
}
