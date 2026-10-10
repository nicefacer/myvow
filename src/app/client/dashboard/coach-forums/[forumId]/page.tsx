import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { viewerRoleFor, canView } from '@/lib/coach-forum/access'
import { listCategories } from '@/lib/coach-forum/forum'
import { ForumFeed } from '@/components/coach/forum/ForumFeed'
import { BrandedForumHeader } from '@/components/coach/forum/BrandedForumHeader'

export const metadata = { title: 'Coach Forum · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientForumPage({ params }: { params: Promise<{ forumId: string }> }) {
  const { forumId } = await params
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
    : null
  if (!user) notFound()

  const role = await viewerRoleFor(forumId, user.id)

  const forum = await prisma.coachForum.findUnique({
    where: { id: forumId },
    select: {
      isActive: true,
      name: true,
      guidelines: true,
      slogan: true,
      logoMediaId: true,
      brandColor: true,
      contactEmail: true,
      contactUrl: true,
      showMemberCount: true,
      profile: { select: { displayName: true } },
      _count: { select: { members: { where: { status: 'ACTIVE' } } } },
    },
  })
  if (!forum || !canView(role, forum)) notFound()
  const categories = await listCategories(forumId)

  return (
    <div className="max-w-3xl">
      <Link
        href="/client/dashboard/coach-forums"
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> All forums
      </Link>
      <div className="mb-4">
        <BrandedForumHeader
          name={forum.name}
          coachName={forum.profile?.displayName}
          slogan={forum.slogan}
          logoUrl={forum.logoMediaId ? '/api/media/objects/' + forum.logoMediaId : undefined}
          brandColor={forum.brandColor}
          contactEmail={forum.contactEmail}
          contactUrl={forum.contactUrl}
          memberCount={forum.showMemberCount ? forum._count.members : undefined}
        />
      </div>
      {forum.guidelines && (
        <div className="rounded-xl border border-plum-100 bg-plum-50/50 p-3 text-sm text-plum-900/80 mb-6">
          {forum.guidelines}
        </div>
      )}
      <ForumFeed forumId={forumId} role="MEMBER" categories={categories} />
    </div>
  )
}
