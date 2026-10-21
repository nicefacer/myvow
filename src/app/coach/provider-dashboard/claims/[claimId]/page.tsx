import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { claimDetailFor, surfaceLabel } from '@/lib/disputes/views'
import { readThread } from '@/lib/disputes/messages'
import { ClaimStatusLine } from '@/components/disputes/ClaimStatusLine'
import { ClaimThread } from '@/components/disputes/ClaimThread'
import { SellerClaimAnswer } from '@/components/disputes/ClaimActions'
import { ReportConduct } from '@/components/moderation/ReportConduct'

export const metadata = { title: 'Claim | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * One claim, as the coach sees it.
 *
 * The answer box is the point of the page, and it shows them what each figure
 * leaves them in money rather than in percentages they have to convert while
 * upset. What it does not do is hide the band's ceiling: it is their
 * protection, and a coach who does not know it exists cannot rely on it.
 */

const money = (cents: number, currency: string) => `${currency} ${(cents / 100).toFixed(2)}`

export default async function CoachClaimPage({ params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const user = await requireUser('/auth/o/login')
  const claim = await claimDetailFor(claimId, user.id)
  if (!claim || claim.role !== 'SELLER') notFound()

  const thread = await readThread({ claimId, readerUserId: user.id })
  const answerable = claim.open && claim.turn.who === 'SELLER' && !claim.frozenByChargeback

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <Link href="/coach/provider-dashboard/claims" className="text-sm text-slate-500 underline">
          Back to claims
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          {surfaceLabel(claim.surface)}
        </h1>
        <p className="mt-1 text-slate-500">
          {money(claim.grossCents, claim.currency)} paid - the client has asked for{' '}
          {claim.requestedBps / 100}%, which is{' '}
          {money(claim.refundCentsAtRequested, claim.currency)}, leaving you{' '}
          {money(claim.grossCents - claim.refundCentsAtRequested, claim.currency)}.
        </p>
      </div>

      <ClaimStatusLine turn={claim.turn} viewer="SELLER" frozenByChargeback={claim.frozenByChargeback} />

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-500">What the client said</h2>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{claim.clientStatement}</p>
        </div>
        {claim.sellerReply && (
          <div>
            <h2 className="text-sm font-semibold text-slate-500">What you said</h2>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{claim.sellerReply}</p>
            {claim.counterOfferBps !== null && (
              <p className="mt-1 text-sm text-slate-600">
                You offered {claim.counterOfferBps / 100}%
                {claim.refundCentsAtCounterOffer !== null
                  ? ` -- ${money(claim.refundCentsAtCounterOffer, claim.currency)} back, you keep ${money(
                      claim.grossCents - claim.refundCentsAtCounterOffer,
                      claim.currency
                    )}`
                  : ''}
                .
              </p>
            )}
          </div>
        )}
        {claim.resolutionNote && (
          <div>
            <h2 className="text-sm font-semibold text-slate-500">
              {claim.settledBy === 'ADMIN' ? 'What MyVow decided' : 'How it was settled'}
            </h2>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{claim.resolutionNote}</p>
          </div>
        )}
      </section>

      {answerable && (
        <SellerClaimAnswer
          claimId={claim.id}
          requestedBps={claim.requestedBps}
          requestedCents={claim.refundCentsAtRequested}
          grossCents={claim.grossCents}
          currency={claim.currency}
          bandFloorBps={claim.bandFloorBps}
          bandCeilingBps={claim.bandCeilingBps}
        />
      )}

      {claim.resolvedBps !== null && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          Settled at {claim.resolvedBps / 100}% back to the client, so you keep{' '}
          {(10_000 - claim.resolvedBps) / 100}% of the fee
          {claim.settledBy === 'PARTIES' ? ', agreed between the two of you' : ', decided by MyVow'}. Your
          share follows the ordinary release path.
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

      <ReportConduct claimId={claim.id} about="the client" />
    </div>
  )
}
