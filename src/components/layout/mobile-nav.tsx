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
      className="fixed bottom-0 left-0 right-0 z-50 bg-background border-t lg:hidden safe-area-bottom"
    >
      <div className="flex items-center justify-around h-16">
        {TABS.map((tab) => {
          const active = pathname === tab.href
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                'flex flex-col items-center gap-1 py-1 px-3 text-xs transition-colors',
                active ? 'text-plum-800' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <tab.icon className={cn('w-5 h-5', active && 'fill-plum-800/20')} />
              <span>{tab.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
