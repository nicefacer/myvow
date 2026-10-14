import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { ownerForumFor } from '@/lib/coach-forum/access'
import { listCategories, listMembers } from '@/lib/coach-forum/forum'
import { CoachForumManager } from '@/components/coach/forum/CoachForumManager'

export const metadata = { title: 'My Forum | MyVow Coach' }
export const dynamic = 'force-dynamic'

export default async function CoachForumPage() {
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
    : null

  const forum = user ? await ownerForumFor(user.id) : null

  if (!forum) {
    return (
      <div className="p-6">
        <h1 className="font-serif text-2xl">My Forum</h1>
        <p className="mt-3 text-sm text-slate-500">
          Forums belong to coaches. This page is empty because this account is staff or admin
          rather than an approved coach.
        </p>
      </div>
    )
  }

  const [categories, members, pendingCount] = await Promise.all([
    listCategories(forum.id),
    listMembers(forum.id),
    prisma.coachForumPost.count({ where: { forumId: forum.id, moderationStatus: 'PENDING' } }),
  ])

  return (
    <CoachForumManager
      forum={{
        id: forum.id,
        name: forum.name,
        description: forum.description,
        guidelines: forum.guidelines,
        postApprovalRequired: forum.postApprovalRequired,
      }}
      initialCategories={categories}
      initialMembers={members.map((m) => ({
        id: m.id,
        status: m.status,
        createdAt: m.createdAt.toISOString(),
        user: m.user,
      }))}
      pendingCount={pendingCount}
    />
  )
}
