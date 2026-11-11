'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Calendar, Sparkles, ShoppingBag, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import { chatrestoreSiteHref } from '@/lib/site-urls'

const TABS = [
  { href: '/', icon: Home, label: 'Home' },
  { href: '/events', icon: Calendar, label: 'Events' },
  { href: chatrestoreSiteHref('/app'), icon: Sparkles, label: 'ChatRestore' },
  { href: '/shop', icon: ShoppingBag, label: 'Shop' },
  { href: '/account', icon: User, label: 'Account' },
]

export function MobileNav() {
  const pathname = usePathname()

  return (
    <nav
      data-mobile-nav
      aria-label="Quick links"
      className="fixed bottom-0 left-0 right-0 z-50 bg-background border-t lg:hidden safe-area-bottom"
    >
      <div className="flex items-stretch justify-around h-16">
        {TABS.map((tab) => {
          const active = tab.href === '/' ? pathname === '/' : pathname === tab.href || pathname?.startsWith(`${tab.href}/`)
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                // Each tab fills its share of the bar, so the whole cell is the tap target.
                'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-xs transition-colors',
                active ? 'text-plum-800 font-semibold' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <tab.icon aria-hidden="true" className={cn('w-5 h-5', active && 'fill-plum-800/20')} />
              <span className="truncate max-w-full">{tab.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
