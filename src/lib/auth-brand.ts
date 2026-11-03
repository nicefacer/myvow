/**
 * Which product's account system a request belongs to.
 *
 * MyVow and ChatRestore share one identity on purpose -- one email is one
 * person, and a member reaches ChatRestore from their dashboard without
 * signing out. What they do not share is the front door. The registration,
 * verification, reset and code endpoints live at /api/auth/* and are served
 * unchanged on every host (SHARED_PATHS in src/middleware.ts), so a single
 * handler answers both products, and before this module it answered both of
 * them as MyVow: a ChatRestore sign-up got MyVow branding and a confirmation
 * link onto the main site's members area.
 *
 * This is the one place that decides, and the Host header is what it decides
 * on. The middleware already trusts that header to choose which tree serves a
 * request at all, so keying the brand off anything else -- a flag in the
 * request body, say -- would add a second, weaker answer to a question already
 * settled, and one a caller could set to whatever it liked. A body field
 * cannot be trusted to say which product a person is looking at; the host they
 * are looking at it on can.
 *
 * Nothing here reads or writes an account. Brand decides the envelope of a
 * message and the host its links point at, and never who the message is about
 * or what they are allowed to reach.
 */

import {
  sendChatRestorePasswordResetEmail,
  sendChatRestoreVerificationCodeEmail,
  sendChatRestoreVerificationEmail,
  sendChatRestoreWelcomeEmail,
} from '@/lib/chatrestore/email'
import {
  sendPasswordResetEmail,
  sendVerificationCodeEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} from '@/lib/email'

export type AuthBrand = 'MYVOW' | 'CHATRESTORE'

/**
 * The subdomain ChatRestore is served on. Matched as a prefix on the host,
 * exactly as src/middleware.ts does it, so the two cannot disagree about which
 * requests are ChatRestore's -- a brand that said one thing while the router
 * said another is how a member ends up reading ChatRestore's mail about a page
 * the main site served them.
 */
const CHATRESTORE_PREFIX = 'chatrestore.'

/**
 * The brand of the current request, for a server component.
 *
 * The shared auth pages have no NextRequest to hand -- they are pages, not
 * route handlers -- so they read the header from next/headers and pass the
 * answer down to their client component as a prop. Doing it here keeps one
 * definition of which host is which product.
 */
export async function brandForHeaders(): Promise<AuthBrand> {
  const { headers } = await import('next/headers')
  const h = await headers()
  return brandForHost(h.get('host'))
}

/**
 * The brand for a Host header. Unknown or missing hosts are MyVow.
 *
 * Only the current subdomain is named here. The product's retired host is
 * handled one layer up -- src/middleware.ts forwards it with a 308 before any
 * handler runs, and a 308 preserves the method and the body -- so a request on
 * the old name never reaches this function, and naming it again here would be
 * a second answer to a question already settled.
 * __tests__/branding.test.ts enforces that boundary: the old host is mentioned
 * in the middleware that forwards it and nowhere else, because everywhere else
 * a mention means a rename was missed rather than handled.
 */
export function brandForHost(host: string | null | undefined): AuthBrand {
  if (!host) return 'MYVOW'
  return host.trim().toLowerCase().startsWith(CHATRESTORE_PREFIX) ? 'CHATRESTORE' : 'MYVOW'
}

/**
 * The brand for a request, read from its Host header.
 *
 * Takes the headers rather than the whole request so a route handler, a server
 * action and a test can all call it the same way.
 */
export function brandForRequest(req: { headers: { get(name: string): string | null } }): AuthBrand {
  return brandForHost(req.headers.get('host'))
}

/** The product's name, for copy that has to say it. */
export function brandName(brand: AuthBrand): string {
  return brand === 'CHATRESTORE' ? 'ChatRestore' : 'MyVow'
}

/* ---------------------------------------------------------------------------
   The four account messages, each dispatched to its brand's template.
   Callers pass a brand and never choose a template, so adding a third product
   is one case here rather than a grep across the auth routes.
   --------------------------------------------------------------------------- */

export async function sendAccountVerificationEmail({
  brand,
  to,
  name,
  token,
}: {
  brand: AuthBrand
  to: string
  name: string
  token: string
}) {
  if (brand === 'CHATRESTORE') {
    await sendChatRestoreVerificationEmail({ to, name, token })
    return
  }
  await sendVerificationEmail({ to, name, token })
}

export async function sendAccountWelcomeEmail({
  brand,
  to,
  name,
}: {
  brand: AuthBrand
  to: string
  name: string
}) {
  if (brand === 'CHATRESTORE') {
    await sendChatRestoreWelcomeEmail({ to, name })
    return
  }
  await sendWelcomeEmail({ to, name })
}

export async function sendAccountPasswordResetEmail({
  brand,
  to,
  name,
  token,
}: {
  brand: AuthBrand
  to: string
  name: string
  token: string
}) {
  if (brand === 'CHATRESTORE') {
    await sendChatRestorePasswordResetEmail({ to, name, token })
    return
  }
  await sendPasswordResetEmail({ to, name, token })
}

export async function sendAccountVerificationCodeEmail({
  brand,
  to,
  code,
  minutes,
  purpose = 'LOGIN',
}: {
  brand: AuthBrand
  to: string
  code: string
  minutes: number
  purpose?: 'LOGIN' | 'STEP_UP'
}) {
  if (brand === 'CHATRESTORE') {
    await sendChatRestoreVerificationCodeEmail({ to, code, minutes, purpose })
    return
  }
  await sendVerificationCodeEmail({ to, code, minutes, purpose })
}
