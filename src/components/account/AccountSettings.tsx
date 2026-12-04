import Link from 'next/link'
import {
  KeyRound,
  Mail,
  ShieldCheck,
  User as UserIcon,
  Sparkles,
  CalendarDays,
  Bell,
} from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { buildEvalConsentTerms, evalConsentFor } from '@/lib/knowledge/eval-consent'
import { hashTerms } from '@/lib/pricing/rosca'
import { EvalConsentCard } from '@/components/account/EvalConsentCard'
import { withRls } from '@/lib/rls'
import { getIdentity } from '@/lib/identity'
import { listMemberTransactions } from '@/lib/member-transactions'
import { TransactionLog } from '@/components/account/TransactionLog'
import { ShopPurchases } from '@/components/account/ShopPurchases'
import { listBuyerShopOrders } from '@/lib/shop/buyer'
import { DeleteAccountCard } from '@/components/account/DeleteAccountCard'
import { ContactAddressForm } from '@/components/account/ContactAddressForm'
import { NotificationPreferences } from '@/components/notifications/NotificationPreferences'
import { BoostStore } from '@/components/account/BoostStore'
import { CorpusChoices } from '@/components/knowledge/CorpusChoices'

/**
 * Shared account settings body used by every role dashboard, so profile,
 * subscription, transactions, events, security and the delete control stay identical
 * wherever they are shown. This is the dashboard-native home for everything the
 * standalone /account page used to carry.
 *
 * Two optional props let one dashboard differ without forking the component:
 * `leadCard` renders something above the rest, and `hideEvents` drops the
 * Events card. Only the coach dashboard passes either. Everything else is
 * identical for every role, which is the whole point of this file.
 */
export async function AccountSettings({
  userId,
  transactionsHref,
  hideEvents = false,
  leadCard,
}: {
  userId: string
  /** Full transaction log page for this dashboard, when it has one. */
  transactionsHref?: string
  /**
   * Drops the Events card.
   *
   * Only the coach dashboard passes this. Her settings page replaces that card
   * with "Set your store", because a coach's relationship to events is that
   * she RUNS them -- which lives on her Events page -- not that she is
   * registered for them. Every other role keeps the card, which is why this is
   * a prop here rather than a deletion: this component is shared by four role
   * dashboards and cutting the card would cut it from all of them.
   */
  hideEvents?: boolean
  /**
   * A card to render above the rest, for whatever this role's settings page
   * most needs first. Deliberately a slot rather than a coach-shaped prop, so
   * the next role with a lead card does not need this component changed again.
   */
  leadCard?: React.ReactNode
}) {
  // The person's own name/email come from the sealed identity record, not off
  // User, so this survives the plaintext drop. A self-read, not a reveal.
  const [user, identity] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        emailVerified: true,
        createdAt: true,
        subjectId: true,
      },
    }),
    getIdentity(userId),
  ])

  if (!user || !identity) return null

  // Event registrations are keyed by email, not userId, so they are matched on
  // the sealed identity email — the same self-read used above, never a reveal.
  // covenant_subscriptions is a Phase-1 RLS table (Slice 7); this is the
  // viewer's own settings page, so it reads through the restricted app role.
  const [transactions, subscription, registrations, shopOrders] = await Promise.all([
    listMemberTransactions(
      { userId, role: user.role, subjectId: user.subjectId, email: identity.email },
      10
    ),
    withRls(userId, user.role, (tx) => tx.covenantSubscription.findUnique({ where: { userId } })),
    // Skipped when the card is hidden: an email-keyed lookup for a card
    // nobody is going to see.
    hideEvents
      ? Promise.resolve([])
      : prisma.eventRegistration.findMany({
          where: { email: identity.email },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            status: true,
            event: { select: { title: true, slug: true, startDate: true } },
          },
        }),
    // Slice 23e: shop purchases, with downloads for digital items.
    listBuyerShopOrders(userId, 20),
  ])

  const rows = [
    { icon: UserIcon, label: 'Name', value: `${identity.firstName} ${identity.lastName}` },
    { icon: Mail, label: 'Email', value: identity.email },
    { icon: ShieldCheck, label: 'Role', value: user.role.replace('_', ' ') },
  ]

  const plan = subscription?.tier ?? 'FREE'

  // The exact wording the member will be shown, and its hash, so the control
  // can send both back and the server can check they match what was displayed.
  // See grantEvalConsent: otherwise the stored record is whatever the client
  // chose to send, which is worthless as evidence.
  const evalTerms = buildEvalConsentTerms()
  const evalTermsHash = hashTerms(evalTerms)
  const evalConsent = await evalConsentFor(user.subjectId)

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Settings</h1>
        <p className="text-slate-500 mt-1">
          Your profile, subscription, transactions, events, security and account controls.
        </p>
      </div>

      {leadCard}

      {/* Profile ------------------------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-5">Profile</h2>
        <dl className="divide-y divide-slate-100">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center gap-4 py-3.5">
              <row.icon className="w-4 h-4 text-slate-500 shrink-0" />
              <dt className="text-sm text-slate-500 w-28 shrink-0">{row.label}</dt>
              <dd className="text-sm font-medium text-slate-900 break-all">{row.value}</dd>
            </div>
          ))}
          <div className="flex items-center gap-4 py-3.5">
            <Mail className="w-4 h-4 text-slate-500 shrink-0" />
            <dt className="text-sm text-slate-500 w-28 shrink-0">Email status</dt>
            <dd className="text-sm font-medium">
              {user.emailVerified ? (
                <span className="text-mv-leaf">Verified</span>
              ) : (
                <span className="text-amber-600">
                  Not verified ·{' '}
                  <Link href="/verify-email" className="underline hover:text-mv-plum">
                    resend link
                  </Link>
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* Contact details ----------------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-1">Contact details</h2>
        <p className="text-sm text-slate-500 mb-5">
          A physical address and phone number where you can be reached. Stored encrypted and shown
          to no one without an accountable, recorded reason. Optional for free members; required
          before checkout, an ambassador or coach application, or staff onboarding.
        </p>
        <ContactAddressForm
          initial={identity.address ?? null}
          initialPhone={identity.phone ?? null}
        />
      </section>

      {/* Subscription -------------------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-semibold text-lg text-mv-plum flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-mv-rose-ink" />
            Subscription
          </h2>
          <Link
            href="/chatrestore"
            className="text-sm font-medium text-mv-plum hover:text-mv-rose-ink transition"
          >
            View plans
          </Link>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5">
          <div>
            <p className="text-sm font-bold text-plum-950 tracking-wide">{plan} PLAN</p>
            {subscription?.planType ? (
              <p className="text-xs text-slate-500 mt-0.5">{subscription.planType.replace(/_/g, ' ')}</p>
            ) : null}
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-bold ${
              (subscription?.status ?? 'ACTIVE') === 'ACTIVE'
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            {subscription?.status ?? 'ACTIVE'}
          </span>
        </div>
      </section>

      {/* Transaction log ------------------------------------------- */}
      <TransactionLog transactions={transactions} fullLogHref={transactionsHref} />

      {/* Shop purchases ----------------------------------------------- */}
      <ShopPurchases orders={shopOrders} />

      {/* Events -------------------------------------------------------- */}
      {!hideEvents && (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-semibold text-lg text-mv-plum flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-mv-rose-ink" />
            Events
          </h2>
          <Link
            href="/events"
            className="text-sm font-medium text-mv-plum hover:text-mv-rose-ink transition"
          >
            Browse events
          </Link>
        </div>
        {registrations.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">
            You are not registered for any events yet.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {registrations.map((reg) => (
              <li key={reg.id} className="flex items-center justify-between gap-4 py-3.5">
                <div className="min-w-0">
                  <Link
                    href={`/events/${reg.event.slug}`}
                    className="text-sm font-medium text-slate-900 hover:text-mv-plum truncate block"
                  >
                    {reg.event.title}
                  </Link>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {new Date(reg.event.startDate).toLocaleDateString()}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 capitalize shrink-0">
                  {reg.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      {/* Boosting ------------------------------------------------------- */}
      {/*
        The brief: boosting is activated in every user's dashboard from their
        settings page. This component is shared by the client, staff,
        ambassador and coach dashboards, so putting it here reaches all four
        at once instead of four copies drifting apart.

        Not gated on role. It reads /api/boost/mine, which returns only the
        caller's own content, so a member with nothing to boost sees an empty
        state rather than a section that should not be there. A coach keeps
        CoachBoostSettings as well: that one is the storefront opt-in, which is
        a different thing from buying a placement for a listing.
      */}
      <BoostStore />

      {/* Keeping questions to improve answers -------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-1">
          Keeping your questions to improve answers
        </h2>
        <p className="text-sm text-slate-500 mb-4">
          Off unless you turn it on. The full wording is below rather than behind a link, because
          what it asks for is that a leader of your own library may read a question you typed.
        </p>
        <EvalConsentCard
          termsText={evalTerms}
          termsSha256={evalTermsHash}
          consented={evalConsent.consented}
          stale={evalConsent.stale}
        />
      </section>

      {/* Fellowship libraries ------------------------------------------ */}
      {/*
        Which contributed libraries this member's companion may draw on. Here
        rather than in a role dashboard for the same reason BoostStore is:
        this component is shared by the client, staff, ambassador and coach
        dashboards, so one mount reaches all four.

        Not gated on role or on church membership. It reads
        /api/knowledge/my-corpus, which resolves the caller's own subject and
        returns only their own configuration, and it renders nothing at all
        when no library exists yet -- so a deployment with no denomination
        seeded shows no section rather than an empty one.
      */}
      <CorpusChoices />

      {/* Notifications ------------------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-1 flex items-center gap-2">
          <Bell className="w-5 h-5 text-mv-rose-ink" />
          Notifications
        </h2>
        <NotificationPreferences role={user.role} />
      </section>

      {/* Security ------------------------------------------------------ */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-5">Security</h2>

        <div className="flex items-start gap-4 py-3.5 border-b border-slate-100">
          <Mail className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-slate-900">Verification code</p>
            <p className="text-sm text-slate-500 mt-0.5">
              When you sign in we email you a six-digit code as the second layer. It expires after
              five minutes, and MyVow will never ask you for it by email, phone, text or chat.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-4 pt-4">
          <KeyRound className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-slate-900">Password</p>
            <p className="text-sm text-slate-500 mt-0.5">
              Change it any time via the{' '}
              <Link href="/forgot-password" className="text-mv-plum underline hover:text-mv-rose-ink">
                password reset flow
              </Link>
              . A password reset also stops us trusting every browser you have asked us to
              remember, so each one will need a fresh code at its next sign-in.
            </p>
          </div>
        </div>
      </section>

      {/* Your data ----------------------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-3">Your data</h2>
        <p className="text-sm text-slate-500 mb-4">
          Download everything MyVow holds for you as a single JSON file.
        </p>
        <a
          href="/api/account/export"
          className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-mv-plum hover:bg-mv-mist transition min-h-[44px]"
        >
          Export my data
        </a>
      </section>

      {/* Danger zone --------------------------------------------------- */}
      <DeleteAccountCard />
    </div>
  )
}
