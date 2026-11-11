'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LogoMark } from '@/components/brand/Logo'
import { useSession, signOut } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Menu, X, ShoppingBag, Bell, User, ChevronDown, Search } from 'lucide-react'
import { chatrestoreSiteHref } from '@/lib/site-urls'

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/about', label: 'About' },
  { href: '/programs', label: 'Programs' },
  { href: '/events', label: 'Events' },
  { href: '/blog', label: 'Blog' },
  { href: '/shop', label: 'Shop' },
  { href: '/church', label: 'For Churches' },
  { href: process.env.NEXT_PUBLIC_COACH_URL || 'http://coach.localhost:3001', label: 'Coachings' },
]

/** ChatRestore's sign-up landing lives on its own subdomain, so the link is absolute. */
const CHATRESTORE_APP = chatrestoreSiteHref('/app')

export function Header() {
  const { data: session } = useSession()
  const [mobileOpen, setMobileOpen] = useState(false)
  const user = session?.user as any
  const pathname = usePathname()
  const isCurrent = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname?.startsWith(`${href}/`))

  useEffect(() => setMobileOpen(false), [pathname])
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-white/95 backdrop-blur-md shadow-sm">
      <div className="container flex h-16 md:h-20 items-center justify-between px-4">
        {/* Logo */}
        <Link href="/" aria-label="MyVow home" className="flex items-center gap-3 group">
          <LogoMark priority className="w-10 h-10 md:w-12 md:h-12 transition-transform group-hover:scale-105" />
          <div className="hidden sm:block leading-none">
            <span className="font-serif text-xl md:text-2xl font-bold text-mv-plum">
              My<span className="text-mv-rose-ink">Vow</span>
            </span>
            <span className="block text-[11px] text-mv-ink/65 mt-0.5">
              Restoring homes, one vow at a time
            </span>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav aria-label="Main" className="hidden lg:flex items-center gap-1">
          {NAV_LINKS.map((link) => (
            <Link 
              key={link.href} 
              href={link.href} 
              aria-current={isCurrent(link.href) ? 'page' : undefined}
              className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-plum-800 hover:bg-rose-50 rounded-lg transition-all"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* Right Side Actions */}
        <div className="flex items-center gap-2">
          <Link href="/search" aria-label="Search" className="p-2.5 hover:bg-rose-50 rounded-lg lg:hidden transition-colors">
            <Search className="w-5 h-5 text-gray-600" aria-hidden="true" />
          </Link>

          <Button asChild size="sm" className="btn-gradient hidden sm:inline-flex">
            <Link href={CHATRESTORE_APP}>Try ChatRestore</Link>
          </Button>

          <Link href="/shop/cart" aria-label="Shopping cart" className="p-2.5 hover:bg-rose-50 rounded-lg relative transition-colors">
            <ShoppingBag className="w-5 h-5 text-gray-600" aria-hidden="true" />
          </Link>

          {session ? (
            <>
              <Link href="/notifications" aria-label="Notifications" className="p-2.5 hover:bg-rose-50 rounded-lg relative hidden sm:block transition-colors">
                <Bell className="w-5 h-5 text-gray-600" aria-hidden="true" />
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="gap-1 hover:bg-rose-50" aria-label="Account menu">
                    <div aria-hidden="true" className="w-8 h-8 rounded-full bg-gradient-to-br from-rose-400 to-plum-800 flex items-center justify-center text-sm font-medium text-white shadow-md">
                      {user?.name?.[0] ?? 'U'}
                    </div>
                    <ChevronDown className="w-3 h-3 hidden sm:block" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <div className="px-2 py-1.5">
                    <p className="text-sm font-medium">{user?.name}</p>
                    <p className="text-xs text-muted-foreground">{user?.email}</p>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild><Link href="/account">My Account</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href="/ambassador">Ambassador</Link></DropdownMenuItem>
                  {(user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN') && (
                    <DropdownMenuItem asChild><Link href="/admin">Admin Panel</Link></DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => signOut({ callbackUrl: '/' })} className="text-red-600">
                    Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <Button asChild variant="ghost" size="sm">
                <Link href="/auth/c/login">Log In</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/register">Sign Up</Link>
              </Button>
            </div>
          )}

          {/* Mobile menu toggle */}
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            aria-controls="site-mobile-menu"
            onClick={() => setMobileOpen(!mobileOpen)}
          >
            {mobileOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </Button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileOpen && (
        <div id="site-mobile-menu" className="lg:hidden border-t bg-background max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain">
          <nav aria-label="Mobile" className="container px-4 py-4 space-y-1">
            {NAV_LINKS.map((link) => (
              <Link key={link.href} href={link.href} aria-current={isCurrent(link.href) ? 'page' : undefined} className="block py-3 text-base font-medium hover:text-plum-800 aria-[current=page]:text-plum-800" onClick={() => setMobileOpen(false)}>
                {link.label}
              </Link>
            ))}
            <div className="pt-4 border-t space-y-2">
              <Button asChild className="w-full bg-plum-800 hover:bg-plum-900">
                <Link href={CHATRESTORE_APP}>Try ChatRestore</Link>
              </Button>
              {!session && (
                <div className="grid grid-cols-2 gap-2">
                  <Button asChild variant="outline" className="w-full"><Link href="/auth/c/login">Log In</Link></Button>
                  <Button asChild variant="outline" className="w-full"><Link href="/register">Sign Up</Link></Button>
                </div>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  )
}
