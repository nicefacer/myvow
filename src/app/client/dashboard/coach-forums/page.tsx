import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { Users, ArrowRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { memberForumsFor } from '@/lib/coach-forum/access'

export const metadata = { title: 'Coach Forums · MyVow' }
export const dynamic = 'force-dynamic'

export default async function CoachForumsPage() {
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
    : null
  const forums = user ? await memberForumsFor(user.id) : []

  return (
    <div className="max-w-3xl">
      <h1 className="font-serif text-2xl text-slate-900">Coach Forums</h1>
      <p className="mt-2 text-sm text-slate-600">
        Private communities run by the coaches you work with. Post, comment and connect with others on
        the same journey.
      </p>

      {forums.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          You are not part of any coach forums yet. When a coach adds you to their community, it will
          appear here.
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {forums.map((forum) => (
            <Link
              key={forum.id}
              href={`/client/dashboard/coach-forums/${forum.id}`}
              className="group rounded-2xl border border-slate-200 bg-white p-5 hover:border-plum-300 transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-plum-100 overflow-hidden flex items-center justify-center shrink-0">
                  {forum.profile.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={forum.profile.avatar} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <Users className="w-5 h-5 text-plum-600" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 truncate group-hover:text-plum-700">{forum.name}</p>
                  <p className="text-xs text-slate-500 truncate">with {forum.profile.displayName}</p>
                </div>
              </div>
              {forum.description && <p className="text-sm text-slate-600 mt-3 line-clamp-2">{forum.description}</p>}
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-plum-700">
                Open <ArrowRight className="w-4 h-4" />
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
