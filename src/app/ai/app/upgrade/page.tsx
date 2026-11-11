import { withRls } from '@/lib/rls'
import { getUserPlan } from '@/lib/plans'
import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import { ChatRestoreUpgrade } from '@/components/ai/ChatRestoreUpgrade'

export const metadata = { title: 'Plans - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * ChatRestore's plans and payment, inside the workspace.
 *
 * ChatRestore is bought and priced on its own, so this is its own page rather
 * than a link out to the membership's /upgrade: someone who came for the model
 * should not have to visit another product to pay for this one. The tiers come
 * from MYVOW_AI_TIERS and the checkout is the existing shared route, which now
 * returns the member to this host rather than to the main site.
 *
 * `plan` is the resolved plan, not the raw tier, so a comped or
 * referral-floored member is shown what they actually have and is not invited
 * to buy something they already hold.
 */
export default async function ChatRestoreUpgradePage() {
  const user = await workspacePageUser()

  const [plan, subscription] = await Promise.all([
    getUserPlan(user.id),
    // covenant_subscriptions is a Phase-1 RLS table, read through the
    // restricted role scoped to this user.
    withRls(user.id, user.role, (tx) =>
      tx.covenantSubscription.findUnique({
        where: { userId: user.id },
        select: { status: true, stripeSubId: true },
      })
    ),
  ])

  // The same condition the checkout route refuses on (409), so the page can
  // say so before the member picks a card instead of after.
  const hasActiveSubscription = Boolean(
    subscription?.stripeSubId &&
      (subscription.status === 'ACTIVE' || subscription.status === 'PAST_DUE')
  )

  return (
    <WorkspaceShell
      user={user}
      active="upgrade"
      title="Plans"
      subtitle="Start free and stay free if that is what fits. The paid tiers add room to talk, deeper retrieval and a plan that remembers where you are."
    >
      <ChatRestoreUpgrade currentPlan={plan} hasActiveSubscription={hasActiveSubscription} />
    </WorkspaceShell>
  )
}
