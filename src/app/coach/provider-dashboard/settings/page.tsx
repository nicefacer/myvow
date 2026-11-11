import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, Store } from 'lucide-react'
import { AccountSettings } from '@/components/account/AccountSettings'
import { CoachForumSettings } from '@/components/coach/forum/CoachForumSettings'
import { CoachBoostSettings } from '@/components/coach/boost/CoachBoostSettings'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Settings · MyVow',
}

export const dynamic = 'force-dynamic'

export default async function CoachSettingsPage() {
  const user = await requireUser('/auth/o/login')
  const profile = await prisma.coachProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, boostOptIn: true, isPublished: true },
  })
  return (
    <>
      {profile ? <CoachBoostSettings initialOptIn={profile.boostOptIn} /> : null}
      {profile ? <CoachForumSettings /> : null}
      <AccountSettings
        userId={user.id}
        /*
         * The Events card goes, and Set your store takes its place.
         *
         * A coach's relationship to events is that she RUNS them, which lives
         * on her Events page -- not that she is registered for them, which is
         * what that card listed. AccountSettings is shared by four role
         * dashboards, so this is a prop rather than a deletion: every other
         * role keeps the card.
         */
        hideEvents
        leadCard={profile ? <SetYourStoreCard isPublished={profile.isPublished} /> : null}
      />
    </>
  )
}

/** The entry point to the storefront editor, first thing on the page. */
function SetYourStoreCard({ isPublished }: { isPublished: boolean }) {
  return (
    <section className="rounded-2xl border border-plum-200 bg-plum-50/60 p-6 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="flex items-center gap-2 font-semibold text-lg text-mv-plum">
            <Store className="h-5 w-5 text-mv-rose-ink" />
            Set your store
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Your front store is your profile on Meet your coach: who you are, what you offer,
            when you can be booked, your products, your reviews, your qualifications, and the
            work you have done. Arrange it and write it in your own words.
          </p>
          {!isPublished && (
            <p className="mt-2 text-sm font-medium text-amber-700">
              It is not published yet, so nobody can find it.
            </p>
          )}
        </div>
        <Link
          href="/coach/provider-dashboard/settings/store"
          className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-700"
        >
          Open the editor <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  )
}
