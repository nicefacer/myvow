'use client'

import { useState } from 'react'
import Link from 'next/link'

/**
 * Buys one package of a coach product (Slice 22c). POSTs to the product
 * checkout and follows the Stripe URL it returns.
 *
 * Signed out, it is a sign-in link that returns the visitor to this product.
 * A refusal with a `redirect` (missing contact details) or a clinical-gate
 * `code` is shown with a way forward rather than swallowed -- this is money.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function BuyPackageButton({
  productId,
  packageId,
  signedIn,
  returnPath,
  className,
  track,
  children,
}: {
  productId: string
  packageId: string | null
  signedIn: boolean
  /** Where sign-in should bring the visitor back to. */
  returnPath: string
  className: string
  /** The SECTION_CLICK key this button is counted under (spec 6.1). */
  track?: string
  children: React.ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; href: string | null } | null>(null)

  if (!signedIn) {
    return (
      <Link href={`/auth/c/login?callbackUrl=${encodeURIComponent(returnPath)}`} className={className} data-track={track}>
        {children}
      </Link>
    )
  }

  async function buy() {
    if (busy || !packageId) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/coach/products/${encodeURIComponent(productId)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packageId }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && typeof data?.checkoutUrl === 'string') {
        window.location.href = data.checkoutUrl
        return
      }
      setError({
        message: data?.error ?? 'Checkout could not start. Please try again.',
        href: typeof data?.redirect === 'string' ? data.redirect : null,
      })
    } catch {
      setError({ message: 'Checkout could not start. Please check your connection and try again.', href: null })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={buy}
        disabled={busy || !packageId}
        data-track={track}
        className={`${className} disabled:opacity-60`}
      >
        {busy ? 'Opening checkout' : children}
      </button>
      <div role="alert" className="mt-2 text-sm text-red-700 empty:hidden">
        {error && (
          <>
            {error.message}{' '}
            {error.href && (
              <Link href={error.href} className="underline">
                Fix this
              </Link>
            )}
          </>
        )}
      </div>
    </>
  )
}
