import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'
import { decryptFromBytes } from '@/lib/encryption'
import { OPEN_CLAIM_STATUSES } from '@/lib/disputes/claim-state'

/** Which kind of purchase a claim is about, in the queue's own words. */
const SURFACE_LABEL: Record<string, string> = {
  ESCROW: 'Counseling session',
  COACH_ORDER: 'Coach service',
  COURSE_SALE: 'Course',
  SHOP_ITEM: 'Shop line',
}

/**
 * Who the claim is waiting on. It matters on this desk: a claim awaiting
 * either party is NOT yet a decision to make, and taking it early would be
 * exactly the reaching-in the policy forbids (amendment M6).
 */
const WAITING_ON = {
  AWAITING_COUNSELOR: 'the seller',
  AWAITING_CLIENT: 'the buyer',
  AWAITING_REVIEW: 'MyVow',
}

export const metadata = { title: 'Disputes | MyVow Admin' }
export const dynamic = 'force-dynamic'

function open(sealed: Uint8Array | null): string {
  if (!sealed) return '—'
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(could not decrypt)'
  }
}

function money(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

/**
 * The money a decision here moves, as the ledger holds it.
 *
 * The counselor is paid their share less the processor's actual fee, and a
 * refund changes who bears that fee, so the person deciding sees the recorded
 * fee -- or plainly that it is not recorded yet, in which case a partial
 * refund or a release will be refused until it is.
 */
function EscrowSplit({
  escrow,
}: {
  escrow: {
    sourceCurrency: string
    platformFeeBps: number
    platformTakeCents: number
    counselorPayoutCents: number
    processorFeeCents: number | null
    processorFeeCurrency: string | null
  }
}) {
  const fee = escrow.processorFeeCents
  const counselorNet = fee === null ? null : Math.max(0, escrow.counselorPayoutCents - fee)
  return (
    <div>
      <p className="font-medium">Split</p>
      <p className="text-slate-700">
        Platform ({(escrow.platformFeeBps / 100).toFixed(2)}%) {escrow.sourceCurrency}{' '}
        {money(escrow.platformTakeCents)} &middot; processor fee{' '}
        {fee === null ? (
          <span className="font-medium text-amber-700">not recorded yet</span>
        ) : (
          <>
            {escrow.processorFeeCurrency} {money(fee)}
          </>
        )}{' '}
        &middot; counselor share {escrow.sourceCurrency} {money(escrow.counselorPayoutCents)}
        {counselorNet !== null && (
          <>
            {' '}
            (paid {escrow.sourceCurrency} {money(counselorNet)} on release with no refund)
          </>
        )}
      </p>
    </div>
  )
}

/**
 * The one claim nobody here can decide with money.
 *
 * A card dispute that took the money while the escrow was still MyVow's to
 * pay out freezes it at DISPUTED and marks the row (chargebackAt). The claim
 * then looks exactly like any other in this queue, which is the trap: the
 * likeliest resolution, no refund, would credit the counselor for a charge the
 * card network has already taken back. releaseEscrow and refundEscrow both
 * refuse a marked escrow, so the resolve route cannot do it -- this says so
 * before somebody spends their afternoon on it.
 */
function FrozenByChargeback({
  escrow,
}: {
  escrow: { chargebackAt: Date | null; chargebackDisputeId: string | null }
}) {
  return (
    <div className="rounded border border-red-300 bg-red-50 p-3">
      <p className="font-medium text-red-900">
        Frozen by a card dispute &mdash; no decision here moves money
      </p>
      <p className="mt-1 text-red-800">
        The client&apos;s bank took the money back on{' '}
        {escrow.chargebackAt ? format(escrow.chargebackAt, 'd MMM yyyy, HH:mm') : 'an unknown date'}{' '}
        {escrow.chargebackDisputeId ? `(dispute ${escrow.chargebackDisputeId})` : '(dispute not recorded)'}
        , and nothing was credited to the counselor. Both a release and a refund are refused while
        this stands: the client already has their money, so a release would pay the counselor out of
        MyVow&apos;s own balance and a refund would pay the client twice.
      </p>
      <p className="mt-1 text-red-800">
        The card network decides this one. Win the dispute in Stripe and the escrow returns to its
        ordinary release path; lose it and it closes as charged back. Work the dispute there, not
        here.
      </p>
    </div>
  )
}

export default async function DisputesPage() {
  // Every state that is still waiting on somebody, read from the state table
  // rather than listed here: a claim awaiting the BUYER belongs in this queue
  // too, because its deadline will land it on this desk.
  const claims = await prisma.disputeClaim.findMany({
    where: { status: { in: [...OPEN_CLAIM_STATUSES] } },
    orderBy: { createdAt: 'asc' },
    include: {
      triage: true,
      escrow: {
        select: {
          grossAmountSourceCents: true,
          sourceCurrency: true,
          scopeContentHash: true,
          platformFeeBps: true,
          platformTakeCents: true,
          counselorPayoutCents: true,
          processorFeeCents: true,
          processorFeeCurrency: true,
          chargebackAt: true,
          chargebackDisputeId: true,
          counselor: { select: { firstName: true, lastName: true, providerType: true } },
        },
      },
    },
  })

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Disputes</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Every refund is decided here by a person. The AI brief organises the material and
        deliberately proposes no figure &mdash; a suggested number would anchor the decision.
      </p>

      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        The band binds this desk as it binds the parties: an attended job is settled at a refund of
        30% to 80%, at nothing where the work was done as agreed, or at everything where the
        instructions were ignored. How either party has BEHAVED is decided separately and changes no
        figure here.
      </p>

      {claims.length === 0 && (
        <p className="mt-6 text-sm text-slate-500">Nothing awaiting review.</p>
      )}

      <div className="mt-6 space-y-4">
        {claims.map((claim) => (
          <Card key={claim.id}>
            <CardHeader>
              <CardTitle className="text-base">
                {SURFACE_LABEL[claim.surface]} &middot;{' '}
                {claim.claimType.replace(/_/g, ' ').toLowerCase()} &mdash;{' '}
                {(claim.requestedRefundBps / 100).toFixed(0)}% requested
                {claim.escrow
                  ? ` on ${claim.escrow.sourceCurrency} ${(claim.escrow.grossAmountSourceCents / 100).toFixed(2)}`
                  : ''}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-xs text-slate-500">
                {claim.escrow ? (
                  <>
                    {claim.escrow.counselor.firstName} {claim.escrow.counselor.lastName} &middot;{' '}
                    {claim.escrow.counselor.providerType.replace(/_/g, ' ').toLowerCase()} &middot;{' '}
                  </>
                ) : null}
                filed {format(claim.createdAt, 'd MMM yyyy, HH:mm')} &middot; waiting on{' '}
                {WAITING_ON[claim.status as keyof typeof WAITING_ON] ?? claim.status.toLowerCase()}
                {claim.escrow && !claim.escrow.scopeContentHash && (
                  <span className="ml-2 font-medium text-amber-700">
                    no scope agreement was in force
                  </span>
                )}
              </p>
              {claim.counterOfferBps !== null && (
                <p className="text-slate-700">
                  <span className="font-medium">Between them:</span> the buyer asked for{' '}
                  {(claim.requestedRefundBps / 100).toFixed(0)}% and the seller offered{' '}
                  {(claim.counterOfferBps / 100).toFixed(0)}%
                  {claim.clientDecisionDueAt
                    ? `, which the buyer has until ${format(claim.clientDecisionDueAt, 'd MMM, HH:mm')} to answer`
                    : ''}
                  .
                </p>
              )}
              {claim.escrow?.chargebackAt && <FrozenByChargeback escrow={claim.escrow} />}
              {claim.escrow && <EscrowSplit escrow={claim.escrow} />}
              <div>
                <p className="font-medium">Client</p>
                <p className="text-slate-700">{open(claim.encryptedClientStatement)}</p>
              </div>
              <div>
                <p className="font-medium">Seller</p>
                <p className="text-slate-700">
                  {claim.counselorRepliedAt
                    ? open(claim.encryptedCounselorReply)
                    : `No reply yet (due ${format(claim.counselorReplyDueAt, 'd MMM, HH:mm')})`}
                </p>
              </div>
              {claim.triage && (
                <div>
                  <p className="font-medium">AI brief</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-3 text-xs">
                    {open(claim.triage.encryptedBrief)}
                  </pre>
                  <p className="mt-1 text-xs text-slate-500">
                    {claim.triage.modelVersion} &middot; input{' '}
                    {claim.triage.inputHash.slice(0, 12)}&hellip;
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
