import { PayoutQueue } from '@/components/admin/PayoutQueue'

export const metadata = { title: 'Withdrawals | MyVow Admin' }
export const dynamic = 'force-dynamic'

/**
 * The withdrawal queue (money-safety core, decision D4). No money leaves MyVow
 * without a named person approving it, over a figure the system has already
 * checked with Stripe. This is where that person does it: the queue, the
 * figure, the result of the automatic check, and the two decisions.
 *
 * Nothing on this page transfers anything. Authorising marks a payout eligible;
 * the Friday run is the only code that transfers (resolution R2).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export default function AdminPayoutsPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="font-serif text-2xl">Withdrawals</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          Every withdrawal waiting for a decision, oldest request first. The system has already checked each figure
          against Stripe, so you are approving a number, not working one out; a request the check has not passed cannot
          be authorised. Authorising does not move money: the Friday run transfers authorised withdrawals in this order
          after the window closes. Rejecting returns the money to the seller balance with your reason on the entry, and
          is how a withdrawal the Friday run cannot pay is unwound. You cannot authorise your own.
        </p>
      </div>
      <PayoutQueue />
    </div>
  )
}
