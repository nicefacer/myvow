'use client'

import { forwardRef } from 'react'

/**
 * Same-page fragment link.
 *
 * Native fragment navigation is unreliable on this layout: `html` and `body`
 * both carry `overflow-x: hidden`, which makes the document the scroll
 * container, and the browser's smooth scroll gets interrupted part-way. Next's
 * `<Link>` has the same problem plus its own router handling.
 *
 * Driving `scrollIntoView` ourselves is deterministic. The hash is still
 * written to the URL so the link remains shareable and the back button
 * behaves, and the plain `href` keeps it a real link for middle-click,
 * right-click and keyboard use.
 */

interface AnchorLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  /** Target element id, without the leading '#'. */
  targetId: string
}

export const AnchorLink = forwardRef<HTMLAnchorElement, AnchorLinkProps>(function AnchorLink(
  { targetId, children, onClick, ...props },
  ref
) {
  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented) return

    // Let the browser handle modified clicks (new tab, download, etc.).
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return
    }

    const target = document.getElementById(targetId)
    if (!target) return // no such section — fall through to default behaviour

    event.preventDefault()

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })

    // Keep the URL shareable without triggering a second, competing scroll.
    window.history.replaceState(null, '', `#${targetId}`)
  }

  return (
    <a ref={ref} href={`#${targetId}`} onClick={handleClick} {...props}>
      {children}
    </a>
  )
})
