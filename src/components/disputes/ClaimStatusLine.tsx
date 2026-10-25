import type { ClaimTurn } from '@/lib/disputes/views'

/**
 * Whose turn a claim is, until when, and what happens if nothing is done.
 *
 * The one thing a dispute screen must not get wrong. Both sides are on 48
 * hours and silence sends the claim to a reviewer rather than awarding it to
 * anybody (amendment M4) -- so the deadline is written as its consequence
 * instead of as a date in a corner, for the party who is about to miss it.
 *
 * Presentational and server-rendered: it holds no state and takes no action.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

function when(dueAt: Date | null): string {
  if (!dueAt) return ''
  return dueAt.toLocaleString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

export function ClaimStatusLine({
  turn,
  viewer,
  frozenByChargeback,
}: {
  turn: ClaimTurn
  viewer: 'BUYER' | 'SELLER' | 'ADMIN'
  frozenByChargeback: boolean
}) {
  if (frozenByChargeback) {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
        <span className="font-semibold">The card payment has already been taken back.</span> There is no
        money here for the two of you to divide, so this claim is not decided by an agreement: it follows
        the card dispute, which MyVow is working with the bank.
      </p>
    )
  }

  const yours = turn.who === viewer
  if (turn.who === 'MYVOW') {
    return (
      <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <span className="font-semibold">With MyVow.</span> A member of staff reads both accounts and the
        evidence of the work, and decides. How either of you has behaved is handled separately and cannot
        change the figure. The payment stays held until they decide.
      </p>
    )
  }
  if (turn.who === 'NOBODY') {
    return (
      <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        This claim is closed.
      </p>
    )
  }

  const subject = yours ? 'you' : turn.who === 'SELLER' ? 'your coach' : 'the client'
  return (
    <p
      className={
        yours
          ? 'rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900'
          : 'rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700'
      }
    >
      <span className="font-semibold">
        {yours ? 'Waiting on you' : `Waiting on ${subject}`}
        {turn.dueAt ? `, until ${when(turn.dueAt)}` : ''}.
      </span>{' '}
      If the deadline passes with no answer, the claim goes to a member of MyVow staff to decide. Nobody
      wins by saying nothing -- it only takes the choice out of {yours ? 'your' : 'their'} hands.
    </p>
  )
}
