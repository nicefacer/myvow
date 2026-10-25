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

  // No storefront, so no forum. The old copy blamed a staff or admin account, which
  // this page never checks: ownerForumFor keys off CoachProfile alone, and a COACH
  // promoted any other way than an approved application has none -- so it told a
  // coach she was an admin. Say what is actually missing, as the sibling pages do.
  if (!forum) {
    return (
      <div className="p-6">
        <h1 className="font-serif text-2xl">My Forum</h1>
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Your storefront is not set up yet</h2>
          <p className="mt-1 text-sm text-slate-500">
            A forum belongs to a coach storefront, and yours has not been created. That happens
            when an administrator approves your coach application. Once it exists, your community
            opens here -- categories, your members, and posts waiting on your approval.
          </p>
        </div>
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
