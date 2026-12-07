'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { LiveChatSession } from '@/lib/chatwoot/live-chat'

/**
 * The Chatwoot live-chat widget, mounted on demand.
 *
 * Asks /api/support/live-chat whether this viewer may chat. Only when the
 * answer is yes is the Chatwoot SDK loaded -- a visitor who is not eligible
 * makes no request to the chat server at all.
 *
 * The SDK is inserted with createElement from this bundled, nonced code, which
 * the page's `'strict-dynamic'` Content Security Policy trusts; the instance
 * origin is added to frame-src and connect-src in src/middleware.ts.
 *
 * Two shapes:
 *   - `bubble`: Chatwoot's own floating launcher, used across /help.
 *   - `button`: no floating bubble; an inline "Start live chat" button, used
 *     on the dashboard Support pages where the bubble would cover the
 *     reply box.
 */

type ChatwootApi = {
  toggle: (state?: 'open' | 'close') => void
  setUser: (identifier: string, user: Record<string, string>) => void
  setCustomAttributes: (attrs: Record<string, string>) => void
  setLabel: (label: string) => void
  reset: () => void
}

declare global {
  interface Window {
    $chatwoot?: ChatwootApi
    chatwootSettings?: Record<string, unknown>
    chatwootSDK?: { run: (opts: { websiteToken: string; baseUrl: string }) => void }
  }
}

/** The last member identity given to the widget on this device. */
const LAST_IDENTITY_KEY = 'myvow.chat.identity'

let sdkRequested = false

function readLastIdentity(): string | null {
  try {
    return window.localStorage.getItem(LAST_IDENTITY_KEY)
  } catch {
    return null
  }
}

function writeLastIdentity(value: string | null) {
  try {
    if (value) window.localStorage.setItem(LAST_IDENTITY_KEY, value)
    else window.localStorage.removeItem(LAST_IDENTITY_KEY)
  } catch {
    /* storage blocked: identity still works, only the account-switch reset is skipped */
  }
}

function identify(session: Extract<LiveChatSession, { available: true }>) {
  const chat = window.$chatwoot
  if (!chat) return
  const user = session.user
  const last = readLastIdentity()

  // Another account (or a signed-out visitor) used the widget on this device
  // before. Start a clean session so nobody sees somebody else's thread.
  if ((user?.identifier ?? null) !== last && last !== null) chat.reset()

  if (user) {
    chat.setUser(user.identifier, {
      name: user.name,
      email: user.email,
      ...(user.identifierHash ? { identifier_hash: user.identifierHash } : {}),
    })
    chat.setCustomAttributes({ plan: user.plan, source: 'myvow' })
    writeLastIdentity(user.identifier)
  } else {
    writeLastIdentity(null)
  }
}

function loadSdk(session: Extract<LiveChatSession, { available: true }>, hideBubble: boolean) {
  if (typeof window === 'undefined') return
  if (window.$chatwoot) {
    identify(session)
    return
  }

  window.addEventListener('chatwoot:ready', () => identify(session), { once: true })
  if (sdkRequested) return
  sdkRequested = true

  window.chatwootSettings = {
    hideMessageBubble: hideBubble,
    position: 'right',
    locale: 'en',
    type: 'standard',
    launcherTitle: 'Chat with MyVow support',
  }

  const script = document.createElement('script')
  script.src = `${session.baseUrl}/packs/js/sdk.js`
  script.async = true
  script.defer = true
  script.onload = () => {
    window.chatwootSDK?.run({ websiteToken: session.websiteToken, baseUrl: session.baseUrl })
  }
  script.onerror = () => {
    sdkRequested = false
  }
  document.body.appendChild(script)
}

export function useLiveChat(hideBubble: boolean) {
  const [session, setSession] = useState<LiveChatSession | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/support/live-chat', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<LiveChatSession>) : null))
      .then((data) => {
        if (cancelled || !data) return
        setSession(data)
        if (data.available) loadSdk(data, hideBubble)
      })
      .catch(() => {
        if (!cancelled)
          setSession({
            available: false,
            reason: 'unconfigured',
            message: 'Live chat could not be reached. Please email us or submit a ticket.',
          })
      })
    return () => {
      cancelled = true
    }
  }, [hideBubble])

  const open = useCallback(() => {
    window.$chatwoot?.toggle('open')
  }, [])

  return { session, open }
}

/** Floating Chatwoot bubble. Renders nothing itself. */
export function LiveChatBubble() {
  useLiveChat(false)
  return null
}

/**
 * Inline live-chat control. Shows the start button when chat is available, and
 * otherwise says why not and what to do instead.
 */
export function LiveChatButton({
  upgradeHref,
  signInHref = '/auth/c/login?callbackUrl=%2Fhelp%2Fcontact',
  hideBubble = true,
}: {
  upgradeHref?: string
  signInHref?: string
  hideBubble?: boolean
}) {
  const { session, open } = useLiveChat(hideBubble)

  if (!session) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Checking live chat...
      </p>
    )
  }

  if (session.available) {
    return (
      <Button type="button" onClick={open} className="gap-2">
        <MessageCircle className="h-4 w-4" /> Start live chat
      </Button>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">{session.message}</p>
      {session.reason === 'signin' && (
        <Button asChild variant="outline" size="sm">
          <Link href={signInHref}>Sign in</Link>
        </Button>
      )}
      {session.reason === 'plan' && upgradeHref && (
        <Button asChild variant="outline" size="sm">
          <Link href={upgradeHref}>See plans</Link>
        </Button>
      )}
    </div>
  )
}
