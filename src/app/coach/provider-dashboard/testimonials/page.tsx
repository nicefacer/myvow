import type { Metadata } from 'next'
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

  // No storefront yet. This used to call notFound(), which told a coach the
  // page did not exist when the truth is that her storefront has not been
  // created -- and a storefront is only created when an admin approves a coach
  // application (see ensureProfileForUser). A COACH role granted any other way
  // leaves her with every nav link and a 404 behind this one. Every sibling
  // page in this dashboard degrades instead (`profile ? ... : null`), so this
  // one does too, and says what is actually missing.
  if (!profile) {
    return (
      <div className="space-y-6">
        <Heading />
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Your storefront is not set up yet</h2>
          <p className="mt-1 text-sm text-slate-500">
            Testimonials belong to a coach storefront, and yours has not been created. That happens
            when an administrator approves your coach application. Once it is approved, the
            testimonials clients leave you appear here and you choose which ones go public.
          </p>
        </div>
      </div>
    )
  }

  const testimonials = await listCoachTestimonials(profile.id)

  return (
    <div className="space-y-6">
      <Heading />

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

/** Shared by both branches, so the page is recognisably itself either way. */
function Heading() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Testimonials</h1>
      <p className="mt-1 max-w-3xl text-sm text-slate-500">
        What clients have said about working with you. You decide which ones appear on your
        storefront; you cannot change the words, because they are not yours.
      </p>
    </div>
  )
}
