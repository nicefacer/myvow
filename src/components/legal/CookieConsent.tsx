'use client'

import Link from 'next/link'
import { Cookie } from 'lucide-react'
import { useCookieChoice } from './useCookieChoice'

/**
 * The cookie dialog, shown until the viewer answers it.
 *
 * Two decisions worth defending.
 *
 * It is NOT modal and it does not trap focus. A cookie notice that holds a
 * reader hostage before they can read a page is hostile, and this one is
 * doubly so: a visitor who came here in a crisis should reach the crisis
 * guidance without first negotiating a consent form. It is anchored to the
 * bottom, it is dismissible by answering, and the page behind it works.
 *
 * Its copy does not claim more than the Decline button can deliver. The
 * strictly necessary cookies cannot be refused -- without them sign-in does
 * not work -- so the dialog says that plainly instead of implying a choice it
 * cannot honour. What Decline really does is stop the one optional cookie ever
 * being offered, which src/lib/cookie-consent.ts implements and the sign-in
 * form obeys.
 */
export function CookieConsent() {
  const { choice, ready, accept, decline } = useCookieChoice()

  // `ready` gates the first paint: the choice is in localStorage, which the
  // server cannot read, so rendering before the client has looked would flash
  // this dialog at every viewer who already answered it.
  if (!ready || choice !== null) return null

  return (
    <div
      role="dialog"
      aria-labelledby="cookie-consent-title"
      aria-describedby="cookie-consent-body"
      className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-4 lg:bottom-4 lg:left-4 lg:right-auto lg:max-w-md"
    >
      <div className="rounded-2xl border border-mv-plum/15 bg-white p-5 shadow-2xl shadow-mv-plum/10 sm:p-6">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-mv-plum/10">
            <Cookie className="h-4 w-4 text-mv-plum" aria-hidden="true" />
          </span>
          <h2 id="cookie-consent-title" className="font-serif text-lg font-semibold text-mv-plum">
            Cookies on MyVow
          </h2>
        </div>

        <div id="cookie-consent-body" className="space-y-2.5 text-sm leading-relaxed text-mv-ink/75">
          <p>
            We set <strong>no analytics, advertising or cross-site tracking cookies</strong>. Not a
            reduced set &mdash; none.
          </p>
          <p>
            A few are strictly necessary to sign you in and protect the forms you submit. Those
            cannot be switched off, because without them signing in does not work at all.
          </p>
          <p>
            <strong>One is optional:</strong> remembering this device, so you are not emailed a
            sign-in code every time. Accept and we will offer you that choice at sign-in; decline
            and we will never set it.
          </p>
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={accept}
            className="flex-1 rounded-xl bg-gradient-to-r from-plum-700 to-rose-500 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:from-plum-800 hover:to-rose-400"
          >
            Accept
          </button>
          <button
            type="button"
            onClick={decline}
            className="flex-1 rounded-xl border border-mv-plum/20 px-4 py-2.5 text-sm font-semibold text-mv-plum transition-colors hover:bg-mv-plum/5"
          >
            Decline
          </button>
        </div>

        <p className="mt-3.5 text-xs text-mv-ink/55">
          Either way you can change your mind at any time.{' '}
          <Link href="/cookie-preferences" className="underline hover:text-mv-plum">
            Every cookie we set is listed here
          </Link>
          .
        </p>
      </div>
    </div>
  )
}
