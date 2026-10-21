import Link from 'next/link'
import { Scale } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { listClaimsFor, surfaceLabel } from '@/lib/disputes/views'
import { ClaimStatusLine } from '@/components/disputes/ClaimStatusLine'

export const metadata = { title: 'Claims | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * Claims against a coach's work.
 *
 * Their income is on the page, so it leads with the clock: a claim they do not
 * answer inside 48 hours goes to MyVow to decide, which is slower for everyone
 * and takes the choice out of their hands. Nothing here is phrased as an
 * accusation -- most claims are a misunderstanding about scope, and the page
 * that greets a coach at the worst moment of their week should not read like a
 * charge sheet.
 */

const money = (cents: number, currency: string) => `${currency} ${(cents / 100).toFixed(2)}`

const day = (d: Date) => d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

export default async function CoachClaimsPage() {
  const user = await requireUser('/auth/o/login')
  const { asSeller } = await listClaimsFor(user.id)
  const waiting = asSeller.filter((c) => c.turn.who === 'SELLER')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Claims</h1>
        <p className="mt-1 text-slate-500">
          Where a client has asked for money back, and what you can do about each one.
        </p>
      </div>

      {waiting.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">
            {waiting.length === 1 ? 'One claim is waiting on you.' : `${waiting.length} claims are waiting on you.`}
          </span>{' '}
          You can accept what was asked, or make one offer of your own inside the policy band. If the
          deadline passes, a member of MyVow staff decides it instead.
        </p>
      )}

      {asSeller.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Scale className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm text-slate-500">No claims. Long may it last.</p>
          <p className="mx-auto mt-2 max-w-md text-xs text-slate-400">
            If one ever arrives, you answer it here: a client asks for a percentage back, you accept it
            or offer a figure inside the band, and the money is held until the two of you agree or MyVow
            decides.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {asSeller.map((claim) => (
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
                  {claim.resolvedBps !== null && (
                    <p className="text-xs text-slate-500">you keep {(10_000 - claim.resolvedBps) / 100}%</p>
                  )}
                  {claim.counterOfferBps !== null && claim.resolvedBps === null && (
                    <p className="text-xs text-slate-500">you offered {claim.counterOfferBps / 100}%</p>
                  )}
                </div>
              </div>

              <div className="mt-3">
                <ClaimStatusLine
                  turn={claim.turn}
                  viewer="SELLER"
                  frozenByChargeback={claim.frozenByChargeback}
                />
              </div>

              <Link
                href={`/coach/provider-dashboard/claims/${claim.id}`}
                className="mt-3 inline-block text-sm font-semibold text-mv-plum underline"
              >
                {claim.turn.who === 'SELLER' ? 'Answer this claim' : 'Open the claim'}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
