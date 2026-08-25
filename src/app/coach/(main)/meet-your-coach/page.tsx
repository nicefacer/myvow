import Link from 'next/link'
import { Users, ChevronRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { NotBuiltNotice } from '@/components/ui/not-built-notice'

export const metadata = { title: 'Meet Your Coach | MyVow' }

export const dynamic = 'force-dynamic'

/**
 * Coach directory.
 *
 * There is no CoachProfile model carrying titles, rates, specialties or
 * reviews, so this lists the real accounts holding the COACH role rather than
 * inventing a marketplace.
 */
export default async function MeetYourCoachPage() {
  const coaches = await prisma.user.findMany({
    where: { role: 'COACH', isActive: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true, firstName: true, lastName: true, avatar: true },
  })

  return (
    <div className="min-h-screen bg-mv-mist-soft py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div>
          <h1 className="text-3xl sm:text-4xl font-serif font-bold text-mv-plum mb-3">
            Meet your coach
          </h1>
          <p className="text-mv-ink/70 max-w-2xl">
            Trained counsellors who walk with couples through restoration — and who pick up when
            MyVow AI hands a case over.
          </p>
        </div>

        <NotBuiltNotice
          feature="Coach profiles"
          detail="Titles, hourly rates, specialties and reviews have no model in the schema yet, so only names are shown. Ask for coach profiles and the directory can carry the full detail."
        />

        {coaches.length === 0 ? (
          <div className="rounded-2xl border border-mv-plum/10 bg-white p-12 text-center">
            <Users className="w-10 h-10 text-mv-plum/20 mx-auto mb-4" />
            <p className="text-sm text-mv-ink/60">No coaches are listed yet.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {coaches.map((coach) => (
              <Link
                key={coach.id}
                href={`/coach/meet-your-coach/${coach.id}`}
                className="rounded-2xl border border-mv-plum/10 bg-white p-6 hover:border-mv-rose/40 hover:shadow-lg hover:shadow-mv-plum/5 transition-all group"
              >
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-full bg-mv-mist flex items-center justify-center text-mv-plum font-serif text-xl font-bold shrink-0 overflow-hidden">
                    {coach.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coach.avatar}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      coach.firstName.charAt(0)
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-mv-plum truncate">
                      {coach.firstName} {coach.lastName}
                    </p>
                    <p className="text-xs text-mv-ink/50">MyVow coach</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-mv-ink/30 ml-auto group-hover:text-mv-rose transition-colors" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
