import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { claimDetailFor, surfaceLabel } from '@/lib/disputes/views'
import { readThread } from '@/lib/disputes/messages'
import { ClaimStatusLine } from '@/components/disputes/ClaimStatusLine'
import { ClaimThread } from '@/components/disputes/ClaimThread'
import { BuyerClaimActions } from '@/components/disputes/ClaimActions'
import { ReportConduct } from '@/components/moderation/ReportConduct'

export const metadata = { title: 'Claim | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * One claim, as the buyer sees it.
 *
 * Three things on the page and in this order: whose turn it is, the two
 * accounts of the work side by side, and the decision that is theirs. The
 * figures are shown as money as well as percentages, because nobody should
 * have to work out what 40% of their own purchase is while deciding whether to
 * accept it.
 */

const money = (cents: number, currency: string) => `${currency} ${(cents / 100).toFixed(2)}`

export default async function ClientClaimPage({ params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const user = await requireUser('/auth/c/login')
  const claim = await claimDetailFor(claimId, user.id)
  // A claim that is not theirs answers exactly as one that does not exist.
  if (!claim || claim.role !== 'BUYER') notFound()

  const thread = await readThread({ claimId, readerUserId: user.id })

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <Link href="/client/dashboard/claims" className="text-sm text-slate-500 underline">
          Back to my claims
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          {surfaceLabel(claim.surface)}
        </h1>
        <p className="mt-1 text-slate-500">
          {money(claim.grossCents, claim.currency)} paid - you asked for {claim.requestedBps / 100}%
          back, which is {money(claim.refundCentsAtRequested, claim.currency)}.
        </p>
      </div>

      <ClaimStatusLine turn={claim.turn} viewer="BUYER" frozenByChargeback={claim.frozenByChargeback} />

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-500">What you said</h2>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{claim.clientStatement}</p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-500">What your coach said</h2>
          {claim.sellerReply ? (
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{claim.sellerReply}</p>
          ) : (
            <p className="mt-1 text-sm text-slate-500">
              Nothing yet. They have until the deadline above.
            </p>
          )}
        </div>
        {claim.resolutionNote && (
          <div>
            <h2 className="text-sm font-semibold text-slate-500">
              What MyVow decided{claim.settledBy === 'ADMIN' ? '' : ' (settled between you)'}
            </h2>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{claim.resolutionNote}</p>
          </div>
        )}
      </section>

      {claim.open && !claim.frozenByChargeback && (
        <BuyerClaimActions
          claimId={claim.id}
          counterOfferBps={claim.counterOfferBps}
          counterOfferCents={claim.refundCentsAtCounterOffer}
          grossCents={claim.grossCents}
          currency={claim.currency}
          canDecide={claim.turn.who === 'BUYER'}
        />
      )}

      {claim.resolvedBps !== null && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Settled at {claim.resolvedBps / 100}%
          {claim.resolvedBps > 0 && claim.refundDueAt
            ? `. The refund goes out in the run on ${claim.refundDueAt.toLocaleDateString('en', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}, then five to ten business days to reach your card.`
            : '. No money changes hands.'}
        </p>
      )}

      <ClaimThread
        claimId={claim.id}
        open={thread.open}
        initial={thread.messages.map((m) => ({
          id: m.id,
          authorRole: m.authorRole,
          mine: m.mine,
          body: m.body,
          createdAt: m.createdAt.toISOString(),
        }))}
      />

      <ReportConduct claimId={claim.id} about="your coach" />
    </div>
  )
}
