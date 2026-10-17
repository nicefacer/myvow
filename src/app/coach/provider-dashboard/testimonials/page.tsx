import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { prisma } from '@/lib/prisma'
import { listCoachTestimonials } from '@/lib/testimonials/coach-testimonials'
import { ReceivedTestimonials } from '@/components/coach/testimonials/ReceivedTestimonials'
import { GoLiveTestimonial } from '@/components/testimonials/GoLiveTestimonial'

export const metadata: Metadata = { title: 'Testimonials | MyVow Coach' }
export const dynamic = 'force-dynamic'

/**
 * The coach's own testimonials: what clients said about her work, and whether
 * it is on her storefront.
 *
 * The last step of the coach's workflow -- deliver a session, receive a
 * testimonial, earn -- had nowhere to land. Clients, ambassadors and staff
 * each had a testimonials page; a coach had only the "go live" capture widget
 * on her dashboard home, so a testimonial she received could not be read or
 * published anywhere. The capture widget moves here too, next to the results.
 */
export default async function CoachTestimonialsPage() {
  const user = await requireUser('/auth/o/login')
  const profile = await prisma.coachProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, handle: true },
  })
  if (!profile) notFound()

  const testimonials = await listCoachTestimonials(profile.id)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Testimonials</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          What clients have said about working with you. You decide which ones appear on your
          storefront; you cannot change the words, because they are not yours.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">Capture one live</h2>
        <p className="mb-4 mt-1 text-sm text-slate-500">
          Go live with a client to record a testimony. Opt in to record and it arrives below,
          unpublished, for you to review first.
        </p>
        <GoLiveTestimonial coachProfileId={profile.id} />
      </div>

      <ReceivedTestimonials initial={testimonials} />
    </div>
  )
}
