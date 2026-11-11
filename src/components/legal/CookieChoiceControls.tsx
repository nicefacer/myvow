'use client'

import { Check, X } from 'lucide-react'
import { useCookieChoice } from './useCookieChoice'

/**
 * The live control on the Cookie Preferences page.
 *
 * The page is otherwise a server-rendered inventory. This is the part that has
 * to know what the viewer actually chose, so it is a client island rather than
 * the whole page being dynamic.
 *
 * It states the current choice before offering to change it. A preferences
 * screen that shows two buttons and no indication of where you stand makes the
 * viewer guess which one is already in force.
 */
export function CookieChoiceControls() {
  const { choice, ready, accept, decline } = useCookieChoice()

  const status = !ready
    ? 'Checking this browser…'
    : choice === 'accepted'
      ? 'You accepted the optional cookie on this browser.'
      : choice === 'declined'
        ? 'You declined the optional cookie on this browser.'
        : 'You have not answered yet on this browser.'

  const consequence = !ready
    ? null
    : choice === 'accepted'
      ? 'The “remember this device” box is offered when you sign in. It is still unticked unless you tick it — accepting the category is not the same as asking for the cookie.'
      : choice === 'declined'
        ? 'The “remember this device” box is not offered, and myvow_device is never set. You will be emailed a sign-in code every time, which is the stricter option.'
        : 'Until you answer, we treat it as a decline: the box is not offered and the optional cookie is not set.'

  return (
    <div className="not-prose my-8 rounded-2xl border border-mv-plum/15 bg-white/70 p-5 sm:p-6">
      <p className="text-sm font-semibold text-mv-plum">Your choice on this browser</p>
      <p className="mt-2 text-sm text-mv-ink/75" aria-live="polite">
        {status}
      </p>
      {consequence && <p className="mt-1.5 text-sm text-mv-ink/60">{consequence}</p>}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={accept}
          disabled={!ready || choice === 'accepted'}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-plum-700 to-rose-500 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:from-plum-800 hover:to-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          Accept the optional cookie
        </button>
        <button
          type="button"
          onClick={decline}
          disabled={!ready || choice === 'declined'}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-mv-plum/20 px-4 py-2.5 text-sm font-semibold text-mv-plum transition-colors hover:bg-mv-plum/5 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          Decline it
        </button>
      </div>

      <p className="mt-3.5 text-xs text-mv-ink/55">
        This choice is kept in your browser&apos;s own storage, not in a cookie and not on our
        servers. It therefore applies to this browser on this site only: you will be asked again on
        another device, and separately on the ChatRestore and Matrimony+ sites. Clearing your site
        data clears it too.
      </p>
    </div>
  )
}
