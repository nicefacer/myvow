/**
 * What a shared auth page says and where its links go, per brand.
 *
 * /verify-email, /reset-password, /forgot-password, /auth/verify and
 * /auth/welcome are each one page served unchanged on every host (SHARED_PATHS
 * in src/middleware.ts). Before this, every one of them was written as MyVow:
 * the confirmation screen's "Sign in" button was hardcoded to /auth/c/login,
 * so someone who created a ChatRestore account, opened the link in their mail
 * and confirmed their address was handed to the membership login for a product
 * they had never signed up for. That is the reported bug.
 *
 * The brand is resolved on the SERVER, from the Host header, by the page
 * wrapping each of these components (brandForHost in src/lib/auth-brand.ts)
 * and passed down as a prop. Reading window.location during render instead
 * would be a hydration mismatch -- the server pass has no window and would
 * render MyVow's copy under ChatRestore's host -- and reading it in an effect
 * would paint MyVow's copy first and correct it a frame later, which on a slow
 * connection is long enough to read.
 *
 * This module is a pure mapping: no nodemailer, no server imports, safe for a
 * client component to pull in. The templates live in src/lib/chatrestore/email.ts
 * and are reached only through the server-side dispatcher.
 */

import type { AuthBrand } from '@/lib/auth-brand'

/** Everything a shared auth page needs in order to wear one brand. */
export interface BrandCopy {
  /** The product's name, for copy that has to say it. */
  name: string
  /** The sign-in page on THIS host. */
  loginPath: string
  /** The sign-up page on THIS host. */
  registerPath: string
  /** Where a confirmed, signed-in person is headed on this host. */
  home: string
  /** One sentence for the screen that has just confirmed an address. */
  confirmed: string
}

const COPY: Record<AuthBrand, BrandCopy> = {
  // ChatRestore's front door is /login and /signup on its own host, and the
  // workspace is the only thing that host serves -- hostHome() in
  // src/lib/portal-home.ts pins it, so a sign-in completed there lands on /app
  // whatever callbackUrl was asked for.
  //
  // `loginPath` is /login here while the /ai/app portal in src/middleware.ts
  // turns a visitor away to /signup, and the difference is the point. The
  // portal is reached by someone signed out who probably has no account yet.
  // These pages are reached by someone who has just proved they do: they
  // confirmed an address, or set a new password. Sending them to sign-up to
  // find the sign-in link would be asking them to create the account they
  // already have.
  CHATRESTORE: {
    name: 'ChatRestore',
    loginPath: '/login',
    registerPath: '/signup',
    home: '/app',
    confirmed:
      'Your address is verified. Sign in and we will email you a six-digit code. It is the second layer that protects your account, it expires after five minutes, and ChatRestore will never ask you for it.',
  },
  MYVOW: {
    name: 'MyVow',
    loginPath: '/auth/c/login',
    registerPath: '/register',
    home: '/client/dashboard',
    confirmed:
      'Your address is verified. Sign in and we will email you a six-digit code. It is the second layer that protects your account, it expires after five minutes, and MyVow will never ask you for it.',
  },
}

/** The copy for a brand. */
export function brandCopy(brand: AuthBrand): BrandCopy {
  return COPY[brand]
}
