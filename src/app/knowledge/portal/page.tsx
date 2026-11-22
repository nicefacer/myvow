import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { contributorsForUser } from '@/lib/knowledge/contributor'
import { categoryTree } from '@/lib/knowledge/taxonomy'
import { ContributorLibrary } from '@/components/knowledge/ContributorLibrary'

export const metadata: Metadata = { title: 'Contributor portal | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * The contributor portal.
 *
 * Gated here rather than in src/middleware.ts, for the same reason the church
 * dashboard is: a contributor is not a global Role, they are a user holding an
 * ACTIVE membership of a contributor account. Every other portal in this
 * codebase is gated by the role hierarchy in middleware, and these two cannot
 * be.
 *
 * Someone acting for more than one archive -- a preacher who also catalogues
 * for a university library -- picks which one with ?contributor=. Defaulting to
 * their first membership and offering the switch is deliberate: the alternative
 * is an interstitial that everybody with one archive has to click through.
 */
export default async function ContributorPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ contributor?: string }>
}) {
  const { contributor: requested } = await searchParams

  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect('/auth/c/login?callbackUrl=/knowledge/portal')

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const memberships = user ? await contributorsForUser(user.id) : []

  if (memberships.length === 0) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <h1 className="font-serif text-2xl text-slate-900">Contributor portal</h1>
        <p className="mt-3 text-sm text-slate-600">
          You do not act for a contributor on MyVow. If your congregation, school or library
          contributes material and you should have access, ask one of its owners to invite you --
          or{' '}
          <Link href="/knowledge" className="font-medium text-plum-800 underline">
            register as a contributor
          </Link>
          .
        </p>
      </div>
    )
  }

  const chosen = memberships.find((m) => m.contributorId === requested) ?? memberships[0]

  const contributor = await prisma.knowledgeContributor.findUnique({
    where: { id: chosen.contributorId },
    select: {
      id: true,
      denominationId: true,
      displayName: true,
      kind: true,
      status: true,
      statusNote: true,
      defaultAttributionText: true,
      denomination: { select: { name: true, shortName: true } },
    },
  })
  // Resolved from an ACTIVE membership a moment ago, so this is a deleted row
  // rather than a permission problem.
  if (!contributor) redirect('/knowledge')

  const categories = await categoryTree(contributor.denominationId)

  const verified = contributor.status === 'VERIFIED'

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <header className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-wide text-plum-800">
          {contributor.denomination.shortName ?? contributor.denomination.name} library
        </p>
        <h1 className="mt-1 font-serif text-3xl text-slate-900">{contributor.displayName}</h1>
        {memberships.length > 1 && (
          <p className="mt-2 text-sm text-slate-600">
            You also act for:{' '}
            {memberships
              .filter((m) => m.contributorId !== contributor.id)
              .map((m) => (
                <Link
                  key={m.contributorId}
                  href={`/knowledge/portal?contributor=${m.contributorId}`}
                  className="mr-2 font-medium text-plum-800 underline"
                >
                  {m.displayName}
                </Link>
              ))}
          </p>
        )}
      </header>

      {!verified && (
        <Card className="mb-8 border-amber-200 bg-amber-50">
          <CardHeader>
            <CardTitle className="text-lg">
              {contributor.status === 'PENDING'
                ? 'We are checking your registration'
                : contributor.status === 'SUSPENDED'
                  ? 'This account is paused'
                  : 'This account is closed'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-800">
            <p>
              {contributor.status === 'PENDING'
                ? 'You can prepare material now. It can be submitted once we have verified who you are, and we will email you when that is done.'
                : contributor.status === 'SUSPENDED'
                  ? 'Material you have already contributed is kept, and is not being served while the account is paused.'
                  : 'This account has been closed. Material contributed under it has been withdrawn.'}
            </p>
            {contributor.statusNote && (
              <p className="mt-2">
                <span className="font-semibold">Note from us: </span>
                {contributor.statusNote}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <ContributorLibrary
        contributorId={contributor.id}
        canGrant={chosen.role === 'OWNER'}
        canWithdraw={chosen.role === 'OWNER'}
        categories={categories.map((parent) => ({
          slug: parent.slug,
          label: parent.label,
          children: parent.children.map((child) => ({ slug: child.slug, label: child.label })),
        }))}
      />

      <section className="mt-12 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <h2 className="font-semibold text-slate-900">What we do and do not record</h2>
        <p className="mt-1">
          We record every use of your material and the exact credit line it carried. We do not
          record who was asking, and we could not tell you even if we wanted to: the question and
          the questioner are never stored against your material.
        </p>
        <p className="mt-2">
          Training is the one permission that cannot be undone after the fact. A model that has been
          trained cannot unlearn, so a later withdrawal removes your material from the library and
          the index but not from a model trained before it. That is why the box is separate, off by
          default, and never implied by any other permission.
        </p>
      </section>
    </div>
  )
}
