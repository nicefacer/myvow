import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { denominationBySlug } from '@/lib/knowledge/tenancy'
import { ContributorRegistrationForm } from '@/components/knowledge/ContributorRegistrationForm'

export const metadata: Metadata = {
  title: 'Register as a contributor | MyVow',
  description: 'Register your congregation, school, library or archive as a knowledge contributor.',
}

export const dynamic = 'force-dynamic'

/**
 * Contributor registration for one denomination.
 *
 * Signed in is required, and said so plainly with a link rather than a
 * redirect that loses the invitation token: the person registering becomes the
 * first owner of the archive and will put their name to a rights grant, so an
 * anonymous registration would create an archive nobody can be shown to
 * control.
 *
 * A paused intake is shown as the real state it is -- the fellowship exists,
 * its library exists, and new contributions are closed for now -- rather than
 * as a missing page. Somebody who has just scanned four hundred bulletins
 * deserves better than a 404.
 */
export default async function RegisterContributorPage({
  params,
  searchParams,
}: {
  params: Promise<{ denomination: string }>
  searchParams: Promise<{ invite?: string }>
}) {
  const { denomination: slug } = await params
  const { invite } = await searchParams

  const denomination = await denominationBySlug(slug)
  if (!denomination) notFound()

  const session = await getServerSession(authOptions)
  const signedIn = Boolean(session?.user?.email)
  const name = denomination.shortName ?? denomination.name

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <nav className="mb-6 text-sm">
        <Link href="/knowledge" className="text-plum-800 underline">
          Knowledge Acquisition Portal
        </Link>
      </nav>

      <h1 className="font-serif text-3xl text-slate-900">Register as a {name} contributor</h1>
      <p className="mt-3 text-slate-700">
        Registering opens an account and contributes nothing on its own. You upload each item
        separately, and each one carries its own permission grant that you fill in.
      </p>

      {invite && (
        <p className="mt-4 rounded-lg border border-plum-200 bg-plum-50 p-3 text-sm text-slate-700">
          You followed an invitation from the MyVow team. Register below and we will link your
          account to that conversation.
        </p>
      )}

      {!denomination.acceptingContributions ? (
        <div className="mt-8 rounded-lg border border-amber-200 bg-amber-50 p-4" role="status">
          <p className="font-semibold text-slate-900">
            {denomination.name} is not accepting new contributions at the moment.
          </p>
          <p className="mt-1 text-sm text-slate-700">
            Material already contributed is unaffected.{' '}
            <Link href="/contact" className="font-medium text-plum-900 underline">
              Tell us what you hold
            </Link>{' '}
            and we will come back to you when the intake reopens.
          </p>
        </div>
      ) : !signedIn ? (
        <div className="mt-8 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="font-semibold text-slate-900">Sign in first</p>
          <p className="mt-1 text-sm text-slate-700">
            Whoever registers becomes the first owner of this archive and will put their name to its
            permission grants, so registration needs an account.
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            <Link
              href={`/auth/c/login?callbackUrl=${encodeURIComponent(
                `/knowledge/${denomination.slug}/register${invite ? `?invite=${invite}` : ''}`
              )}`}
              className="font-semibold text-plum-900 underline"
            >
              Sign in
            </Link>
            <Link href="/register" className="font-semibold text-plum-900 underline">
              Create an account
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-8">
          <ContributorRegistrationForm
            denominationSlug={denomination.slug}
            denominationName={name}
            inviteToken={invite ?? null}
          />
        </div>
      )}
    </div>
  )
}
