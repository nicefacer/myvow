import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Users } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { NotBuiltNotice } from '@/components/ui/not-built-notice'

export const dynamic = 'force-dynamic'

/**
 * Individual coach page.
 *
 * The `handle` segment is the coach's user id — there is no profile model
 * carrying a slug, bio, rates, services or testimonials, so this shows only
 * what the account record actually holds.
 */
export default async function CoachProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>
}) {
  const { handle } = await params

  const coach = await prisma.user.findFirst({
    where: { id: handle, role: 'COACH', isActive: true },
    select: { id: true, firstName: true, lastName: true, avatar: true },
  })

  if (!coach) notFound()

  return (
    <div className="min-h-screen bg-mv-mist-soft py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <Link
          href="/coach/meet-your-coach"
          className="inline-flex items-center gap-1.5 text-sm text-mv-ink/60 hover:text-mv-plum transition"
        >
          <ArrowLeft className="w-4 h-4" />
          All coaches
        </Link>

        <div className="rounded-3xl border border-mv-plum/10 bg-white p-8">
          <div className="flex items-center gap-5">
            <div className="w-20 h-20 rounded-full bg-mv-mist flex items-center justify-center text-mv-plum font-serif text-2xl font-bold shrink-0 overflow-hidden">
              {coach.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={coach.avatar} alt="" className="w-full h-full object-cover" />
              ) : (
                coach.firstName.charAt(0)
              )}
            </div>
            <div>
              <h1 className="text-2xl font-serif font-bold text-mv-plum">
                {coach.firstName} {coach.lastName}
              </h1>
              <p className="text-sm text-mv-ink/55 flex items-center gap-1.5 mt-1">
                <Users className="w-3.5 h-3.5" />
                MyVow coach
              </p>
            </div>
          </div>
        </div>

        <NotBuiltNotice
          feature="Coach profiles"
          detail="Bios, specialties, session types, rates, availability and testimonials have no model in the schema, so none are shown here. Ask for coach profiles and booking, and they can be built."
        />
      </div>
    </div>
  )
}
