'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu, X } from 'lucide-react'
import { LogoMark } from '@/components/brand/Logo'
import { cn } from '@/lib/utils'

/**
 * Navigation for the ChatRestore subdomain.
 *
 * Hrefs are host-relative: on chatrestore.<host> the middleware rewrites `/model`
 * to `/ai/model`, so the links here must not carry the `/ai` prefix themselves.
 */
export const AI_NAV = [
  { href: '/', label: 'Overview' },
  { href: '/about', label: 'About' },
  { href: '/use-cases', label: 'Use cases' },
  { href: '/model', label: 'Model' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/blog', label: 'Blog' },
  { href: '/milestones', label: 'Milestones' },
  { href: '/funding', label: 'Funding' },
]

export function AiSiteNav() {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()

  // usePathname reports the rewritten path (/ai/model), so compare on the tail.
  const current = pathname.replace(/^\/ai(?=\/|$)/, '') || '/'

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-mv-ink/85 backdrop-blur-md">
      <div className="container mx-auto flex h-16 items-center gap-4 px-4">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <LogoMark priority className="h-9 w-9" />
          <span className="font-serif text-lg font-bold tracking-tight text-white">
            Chat<span className="text-mv-rose">Restore</span>
          </span>
        </Link>

        <nav className="ml-auto hidden items-center gap-1 lg:flex">
          {AI_NAV.map((item) => {
            const active = current === item.href
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active ? 'bg-white/10 text-white' : 'text-white/65 hover:bg-white/5 hover:text-white'
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <Link
            href="/app"
            className="rounded-lg bg-mv-rose px-4 py-2 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
          >
            Open ChatRestore
          </Link>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? 'Close menu' : 'Open menu'}
            className="rounded-lg p-2 text-white/80 hover:bg-white/10 lg:hidden"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-white/10 bg-mv-ink px-4 py-3 lg:hidden">
          {AI_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={cn(
                'block rounded-lg px-3 py-2.5 text-sm font-medium',
                current === item.href ? 'bg-white/10 text-white' : 'text-white/70'
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  )
}
