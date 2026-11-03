import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { getUserPlan } from '@/lib/plans'
import { PLAN_MESSAGE_CAP, ROLLING_WINDOW_HOURS, ROLLING_WINDOW_MS } from '@/lib/chatrestore/caps'
import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import { ChatRestoreSettings } from '@/components/ai/ChatRestoreSettings'

export const metadata = { title: 'Settings - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * ChatRestore's settings.
 *
 * The main site's equivalent is src/components/account/AccountSettings.tsx,
 * shared by four role dashboards. This is deliberately not that component: it
 * is light themed and carries Events, Shop purchases and the Boost store,
 * which describe the MyVow membership rather than ChatRestore. Showing them to
 * somebody who signed up for a model would be the same mistake as sending them
 * MyVow's confirmation email.
 *
 * The endpoints underneath ARE shared -- export, cancel and delete are the
 * existing ones, not second copies. Only the page is ChatRestore's own.
 *
 * `plan` comes from getUserPlan rather than the raw subscription tier, so a
 * comped or referral-floored member sees the plan they actually have
 * (resolvePlan in src/lib/plans.ts takes the higher of the two).
 */
export default async function ChatRestoreSettingsPage() {
  const user = await workspacePageUser()
  const windowStart = new Date(Date.now() - ROLLING_WINDOW_MS)

  const [plan, account, subscription, used, connectorsOn] = await Promise.all([
    getUserPlan(user.id),
    prisma.user.findUnique({
      where: { id: user.id },
      select: { emailVerified: true, createdAt: true },
    }),
    // covenant_subscriptions is a Phase-1 RLS table, read through the
    // restricted role scoped to this user -- their own settings page.
    withRls(user.id, user.role, (tx) =>
      tx.covenantSubscription.findUnique({
        where: { userId: user.id },
        select: { status: true, stripeSubId: true },
      })
    ),
    // The same rolling window the rate limiter counts by, so the number shown
    // here is the number that decides whether the next message is allowed.
    prisma.chatUsageEvent.count({
      where: { userId: user.id, createdAt: { gte: windowStart } },
    }),
    withRls(user.id, user.role, (tx) =>
      tx.chatRestoreConnector.count({ where: { userId: user.id, enabled: true } })
    ),
  ])

  return (
    <WorkspaceShell
      user={user}
      active="settings"
      title="Settings"
      subtitle="Your account, your plan, what the model may reach, and your data."
    >
      <ChatRestoreSettings
        firstName={user.firstName}
        lastName={user.lastName}
        email={user.email}
        emailVerified={Boolean(account?.emailVerified)}
        memberSince={(account?.createdAt ?? new Date()).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}
        plan={plan}
        // Null unless Stripe is actually billing this plan. A comped or
        // referral-floored member has a tier with no subscription behind it,
        // and offering them a cancel button would be offering to cancel
        // nothing.
        subscriptionStatus={subscription?.stripeSubId ? (subscription.status ?? null) : null}
        used={used}
        cap={PLAN_MESSAGE_CAP[plan]}
        windowHours={ROLLING_WINDOW_HOURS}
        connectorsOn={connectorsOn}
      />
    </WorkspaceShell>
  )
}
