import Link from 'next/link'
import { Scale } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { listClaimsFor, surfaceLabel } from '@/lib/disputes/views'
import { ClaimStatusLine } from '@/components/disputes/ClaimStatusLine'

export const metadata = { title: 'My Claims | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * The claims a member has raised, across everything they have bought.
 *
 * One list rather than one per surface, because a buyer does not think in
 * surfaces -- they think "I asked for money back on that thing". What the page
 * leads with is whose turn it is and by when, since a claim lost to a deadline
 * is the one real way somebody is worse off for having used this.
 */

const money = (cents: number, currency: string) => `${currency} ${(cents / 100).toFixed(2)}`

const day = (d: Date) => d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

export default async function ClientClaimsPage() {
  const user = await requireUser('/auth/c/login')
  const { asBuyer } = await listClaimsFor(user.id)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Claims</h1>
        <p className="mt-1 text-slate-500">
          Money you have asked to have back, and where each one stands.
        </p>
      </div>

      {asBuyer.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Scale className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm text-slate-500">You have not raised a claim.</p>
          <p className="mx-auto mt-2 max-w-md text-xs text-slate-500">
            If something you bought was not delivered, or fell short of what you agreed, you can raise a
            claim from the order itself. Your coach answers first; MyVow only steps in if the two of you
            cannot agree.
          </p>
          <Link
            href="/client/dashboard/service-orders"
            className="mt-4 inline-block rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white"
          >
            My orders
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {asBuyer.map((claim) => (
            <li key={claim.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{surfaceLabel(claim.surface)}</p>
                  <p className="text-sm text-slate-500">
                    Raised {day(claim.filedAt)} on {money(claim.grossCents, claim.currency)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-mv-plum">
                    {claim.resolvedBps !== null
                      ? `${claim.resolvedBps / 100}% settled`
                      : `${claim.requestedBps / 100}% asked`}
                  </p>
                  {claim.counterOfferBps !== null && claim.resolvedBps === null && (
                    <p className="text-xs text-slate-500">{claim.counterOfferBps / 100}% offered</p>
                  )}
                </div>
              </div>

              <div className="mt-3">
                <ClaimStatusLine
                  turn={claim.turn}
                  viewer="BUYER"
                  frozenByChargeback={claim.frozenByChargeback}
                />
              </div>

              {claim.refundDueAt && (
                <p className="mt-2 text-sm text-slate-600">
                  Your refund goes out in the run on{' '}
                  {claim.refundDueAt.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}
                  , then five to ten business days to reach your card.
                </p>
              )}

              <Link
                href={`/client/dashboard/claims/${claim.id}`}
                className="mt-3 inline-block text-sm font-semibold text-mv-plum underline"
              >
                Open the claim
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
