'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  KeyRound,
  Loader2,
  Mail,
  Plug,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react'
import { PLAN_LABEL, type Plan } from '@/lib/plans'

/**
 * ChatRestore's own settings.
 *
 * Deliberately NOT src/components/account/AccountSettings.tsx, which four role
 * dashboards share. That component is light-themed and carries Events, Shop
 * purchases and the Boost store -- a fair description of the MyVow membership
 * and a baffling page to show somebody who signed up for a model and may never
 * have heard of it. The same reasoning that gave ChatRestore its own
 * confirmation page rather than the main site's gives it its own settings.
 *
 * What it does share is the machinery underneath: the export, cancel and
 * delete endpoints are the existing ones, not second copies. A second
 * implementation of account deletion is how one of them stops deleting
 * something.
 *
 * Plain ASCII only, like the rest of this repository.
 */

export interface ChatRestoreSettingsProps {
  firstName: string
  lastName: string
  email: string
  emailVerified: boolean
  memberSince: string
  plan: Plan
  /** Null when the plan is not billed through Stripe (free, or comped). */
  subscriptionStatus: string | null
  /** Messages in the current rolling window, and the cap, or null for no cap. */
  used: number
  cap: number | null
  windowHours: number
  connectorsOn: number
}

const CARD = 'rounded-2xl border border-white/10 bg-[#1f1f1f] p-5 sm:p-6'
const H2 = 'text-base font-semibold text-white'
const SUB = 'mt-1 text-sm leading-relaxed text-[#8f8f8f]'
const ROW = 'flex items-start gap-3 py-2.5'

export function ChatRestoreSettings(props: ChatRestoreSettingsProps) {
  const {
    firstName,
    lastName,
    email,
    emailVerified,
    memberSince,
    plan,
    subscriptionStatus,
    used,
    cap,
    windowHours,
    connectorsOn,
  } = props

  const [busy, setBusy] = useState<'cancel' | 'export' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Set from the cancel response, not from the database.
  //
  // The cancel endpoint calls Stripe and records nothing locally -- the
  // downgrade arrives later on the customer.subscription.deleted webhook, and
  // until then `status` is still ACTIVE. So a scheduled cancellation is not
  // knowable on a fresh page load, and this deliberately shows it only for the
  // session that performed it rather than guessing from a status that has not
  // changed yet. Reading it back properly would mean either storing it on
  // CovenantSubscription or asking Stripe on render; both are worth doing and
  // neither is this page's job to decide.
  const [cancelAt, setCancelAt] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteText, setDeleteText] = useState('')
  const [deleting, setDeleting] = useState(false)

  const paid = plan !== 'FREE'

  async function cancelSubscription() {
    setError(null)
    setNotice(null)
    setBusy('cancel')
    try {
      const res = await fetch('/api/chatrestore/subscription/cancel', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'We could not cancel that just now.')
        return
      }
      // Deliberately says "until the end of the period" rather than "cancelled":
      // the endpoint cancels at period end and the downgrade arrives on a
      // webhook, so telling her she is on Free now would be wrong.
      const when =
        typeof data.cancelAt === 'number'
          ? new Date(data.cancelAt * 1000).toLocaleDateString()
          : typeof data.cancelAt === 'string'
            ? new Date(data.cancelAt).toLocaleDateString()
            : null
      setCancelAt(when ?? 'the end of this period')
      setNotice(
        when
          ? `Your plan stays active until ${when}, then returns to Free.`
          : 'Your plan stays active until the end of the period you have paid for.'
      )
    } catch {
      setError('We could not reach the server.')
    } finally {
      setBusy(null)
    }
  }

  async function exportData() {
    setError(null)
    setNotice(null)
    setBusy('export')
    try {
      const res = await fetch('/api/chatrestore/account/export')
      if (!res.ok) {
        setError('We could not build your export just now.')
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'chatrestore-export.json'
      a.click()
      URL.revokeObjectURL(url)
      setNotice('Your export has downloaded.')
    } catch {
      setError('We could not reach the server.')
    } finally {
      setBusy(null)
    }
  }

  async function deleteAccount() {
    setError(null)
    setDeleting(true)
    try {
      const res = await fetch('/api/chatrestore/account', { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'We could not delete your account just now.')
        setDeleting(false)
        return
      }
      // A real navigation: the session has to be torn down server-side.
      window.location.href = '/api/auth/signout'
    } catch {
      setError('We could not reach the server.')
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-5">
      {notice && (
        <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {notice}
        </p>
      )}
      {error && (
        <p className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {/* --------------------------------------------------------- Account */}
      <section className={CARD}>
        <h2 className={H2}>Account</h2>
        <div className="mt-3 divide-y divide-white/5">
          <div className={ROW}>
            <UserIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#8f8f8f]" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-[#8f8f8f]">Name</span>
              <span className="block text-sm text-[#ececec]">
                {firstName} {lastName}
              </span>
            </span>
          </div>
          <div className={ROW}>
            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#8f8f8f]" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-[#8f8f8f]">Email</span>
              <span className="block break-all text-sm text-[#ececec]">{email}</span>
            </span>
            {emailVerified ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-emerald-300">
                <CheckCircle2 className="h-2.5 w-2.5" /> Verified
              </span>
            ) : (
              <Link
                href="/verify-email"
                className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-amber-300 hover:bg-amber-500/20"
              >
                Confirm
              </Link>
            )}
          </div>
          <div className={ROW}>
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8f8f8f]" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-[#8f8f8f]">With ChatRestore since</span>
              <span className="block text-sm text-[#ececec]">{memberSince}</span>
            </span>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ Plan */}
      <section className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className={H2}>Plan</h2>
            <p className={SUB}>
              You are on <strong className="text-[#ececec]">{PLAN_LABEL[plan] ?? plan}</strong>
              {subscriptionStatus && subscriptionStatus !== 'ACTIVE'
                ? ` (${subscriptionStatus.toLowerCase().replace('_', ' ')})`
                : ''}
              .
            </p>
          </div>
          <Link
            href="/app/upgrade"
            className="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-medium text-[#171717] hover:bg-white/90"
          >
            <CreditCard className="mr-1 inline h-4 w-4" />
            {paid ? 'Change plan' : 'Upgrade'}
          </Link>
        </div>

        <div className="mt-4 rounded-xl bg-white/[0.03] px-4 py-3">
          <p className="text-xs text-[#8f8f8f]">
            Messages in the last {windowHours} hours
          </p>
          {cap === null ? (
            <p className="mt-1 text-sm text-[#ececec]">
              {used} sent. No cap on this plan, within fair use.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-[#ececec]">
                {used} of {cap}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-mv-rose"
                  style={{ width: `${Math.min(100, Math.round((used / cap) * 100))}%` }}
                />
              </div>
            </>
          )}
        </div>

        {/* Cancel is offered only where there is something to cancel, and it
            says what it actually does. The endpoint cancels at period end and
            the downgrade arrives on a webhook, so this never claims the plan
            has already changed. */}
        {paid && subscriptionStatus && !cancelAt && (
          <button
            onClick={cancelSubscription}
            disabled={busy === 'cancel'}
            className="mt-4 text-sm text-[#8f8f8f] underline underline-offset-2 hover:text-red-400 disabled:opacity-60"
          >
            {busy === 'cancel' ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> : null}
            Cancel at the end of this period
          </button>
        )}
        {cancelAt && (
          <p className="mt-4 text-sm text-amber-300">
            Cancellation scheduled. You keep this plan until {cancelAt}.
          </p>
        )}
      </section>

      {/* ------------------------------------------------------ Connectors */}
      <section className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className={H2}>Connectors</h2>
            <p className={SUB}>
              {connectorsOn === 0
                ? 'Nothing optional is switched on. The safety floor is always active.'
                : `${connectorsOn} optional connector${connectorsOn === 1 ? '' : 's'} switched on, plus the safety floor.`}
            </p>
          </div>
          <Link
            href="/app/connectors"
            className="shrink-0 rounded-lg border border-white/15 px-3 py-2 text-sm text-[#ececec] hover:bg-[#2f2f2f]"
          >
            <Plug className="mr-1 inline h-4 w-4" /> Manage
          </Link>
        </div>
      </section>

      {/* -------------------------------------------------------- Security */}
      <section className={CARD}>
        <h2 className={H2}>Security</h2>
        <p className={SUB}>
          Signing in needs your password and a six-digit code we email you. The code expires after
          five minutes, and ChatRestore will never ask you for it -- not by email, not on the phone.
        </p>
        <Link
          href="/forgot-password"
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm text-[#ececec] hover:bg-[#2f2f2f]"
        >
          <KeyRound className="h-4 w-4" /> Change your password
        </Link>
      </section>

      {/* ------------------------------------------------------- Your data */}
      <section className={CARD}>
        <h2 className={H2}>Your data</h2>
        <p className={SUB}>
          Your conversations are encrypted, and they are not training data. Take a copy whenever you
          want it.
        </p>

        <button
          onClick={exportData}
          disabled={busy === 'export'}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm text-[#ececec] hover:bg-[#2f2f2f] disabled:opacity-60"
        >
          {busy === 'export' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Download everything we hold
        </button>

        <div className="mt-6 rounded-xl border border-red-500/20 bg-red-500/[0.06] p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-red-300">
            <AlertTriangle className="h-4 w-4" /> Delete your account
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[#b4b4b4]">
            This removes your conversations, your library and your projects. It cannot be undone, so
            download your data first if you want to keep it.
          </p>

          {confirmDelete ? (
            <div className="mt-3 space-y-2">
              <label htmlFor="delete-confirm" className="block text-xs text-[#8f8f8f]">
                Type DELETE to confirm
              </label>
              <input
                id="delete-confirm"
                value={deleteText}
                onChange={(e) => setDeleteText(e.target.value)}
                autoComplete="off"
                className="w-full rounded-lg border border-red-500/30 bg-[#2f2f2f] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-red-400"
              />
              <div className="flex gap-2">
                <button
                  onClick={deleteAccount}
                  disabled={deleteText !== 'DELETE' || deleting}
                  className="rounded-lg bg-red-500/80 px-3 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {deleting ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> : null}
                  Delete my account
                </button>
                <button
                  onClick={() => {
                    setConfirmDelete(false)
                    setDeleteText('')
                  }}
                  className="rounded-lg border border-white/15 px-3 py-2 text-sm text-[#ececec] hover:bg-[#2f2f2f]"
                >
                  Keep my account
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-red-500/30 px-3 py-2 text-sm text-red-300 hover:bg-red-500/10"
            >
              <Trash2 className="h-4 w-4" /> Delete my account
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
