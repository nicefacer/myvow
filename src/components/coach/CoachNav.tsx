'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Menu, X } from 'lucide-react'

/**
 * Matrimony+ header navigation.
 *
 * The links used to render inline at every width, which overflowed a 375px
 * viewport by ~100px — "Sign In" and "Get Started" were clipped off-screen and
 * could not be tapped on a phone. They collapse into a disclosure below `md`.
 */

const LINKS = [
  { href: '/coach', label: 'Matrimony+ Coach (AI)' },
  { href: '/coach/meet-your-coach', label: 'Meet Your Coaches' },
]

export function CoachNav() {
  const [open, setOpen] = useState(false)

  return (
    <>
      {/* Desktop */}
      <nav className="hidden items-center gap-4 md:flex">
        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="text-sm font-medium text-mv-plum transition-colors hover:text-mv-rose-ink"
          >
            {link.label}
          </Link>
        ))}
        <Link
          href="/auth/o/login"
          className="text-sm font-medium text-mv-plum transition-colors hover:text-mv-rose-ink"
        >
          Sign In
        </Link>
        <Link
          href="/coach/apply"
          className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-medium text-mv-mist shadow-sm transition-colors hover:bg-mv-plum-soft"
        >
          Get Started
        </Link>
      </nav>

      {/* Mobile */}
      <div className="flex items-center gap-2 md:hidden">
        <Link
          href="/coach/apply"
          className="rounded-lg bg-mv-plum px-3.5 py-2 text-sm font-medium text-mv-mist shadow-sm"
        >
          Get Started
        </Link>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="coach-mobile-nav"
          aria-label={open ? 'Close menu' : 'Open menu'}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-mv-plum hover:bg-mv-plum/[0.06]"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <nav
          id="coach-mobile-nav"
          className="absolute inset-x-0 top-16 border-b border-mv-plum/10 bg-mv-mist-soft px-4 py-3 shadow-lg md:hidden"
        >
          {[...LINKS, { href: '/auth/o/login', label: 'Sign In' }].map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className="flex min-h-[48px] items-center rounded-lg px-3 text-sm font-medium text-mv-plum hover:bg-mv-plum/[0.06]"
            >
              {link.label}
            </Link>
          ))}
          <Link
            href="/coach/apply"
            onClick={() => setOpen(false)}
            className="flex min-h-[48px] items-center rounded-lg px-3 text-sm font-medium text-mv-rose-ink hover:bg-mv-plum/[0.06]"
          >
            Apply as a coach
          </Link>
        </nav>
      )}
    </>
  )
}
