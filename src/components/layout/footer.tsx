"use client"

import Link from 'next/link'
import { LogoMark } from '@/components/brand/Logo'
import { COMPANY } from '@/lib/company'
import { FOOTER_LINKS, type FooterLink } from '@/lib/footer-links'
import { Facebook, Twitter, Instagram, Youtube, Mail, MapPin, Phone } from 'lucide-react'
import { useEffect, useState } from 'react'

const LINKS = FOOTER_LINKS

const SOCIALS = [
  { href: 'https://facebook.com', icon: Facebook, label: 'Facebook' },
  { href: 'https://twitter.com', icon: Twitter, label: 'Twitter' },
  { href: 'https://instagram.com', icon: Instagram, label: 'Instagram' },
  { href: 'https://youtube.com', icon: Youtube, label: 'YouTube' },
]

/**
 * One footer link. An off-site destination (`external`) is rendered as a
 * plain anchor that opens in a new tab with `rel="noopener noreferrer"`,
 * because a client-side Link to someone else's domain is both wrong and a
 * silent exit from the product; everything else stays a Link.
 */
function FooterNavLink({
  link,
  className,
  children,
}: {
  link: FooterLink
  className: string
  /** Decoration rendered before the label, e.g. the hover bullet. */
  children?: React.ReactNode
}) {
  if (link.external) {
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
        {link.label}
      </a>
    )
  }
  return (
    <Link href={link.href} className={className}>
      {children}
      {link.label}
    </Link>
  )
}

export function Footer() {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <footer className="bg-gradient-to-b from-gray-900 to-gray-950 text-gray-300">
      {/* Top accent line */}
      <div className="h-1 bg-gradient-to-r from-plum-700 via-mv-rose to-plum-700" />
      
      <div className="container px-4 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12">
          {/* Brand */}
          <div className="lg:col-span-1">
            <div className="flex items-center gap-3 mb-6">
              <LogoMark tone="light" className="w-12 h-12" />
              <div>
                <span className="font-serif text-2xl font-bold text-white">
                  My<span className="text-mv-rose">Vow</span>
                </span>
              </div>
            </div>
            <p className="text-sm leading-relaxed mb-6 text-gray-400">
              Restoring homes, one vow at a time — Restoring broken homes through faith-based marriage principles and the transformative power of God&apos;s Word.
            </p>
            
            {/* Contact info */}
            <div className="space-y-3 mb-6">
              <div className="flex items-center gap-3 text-sm">
                <MapPin className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{COMPANY.address.formatted}</span>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <Phone className="w-4 h-4 text-rose-400" />
                <a href={`tel:${COMPANY.phone.e164}`} className="hover:text-rose-400 transition-colors">{COMPANY.phone.display}</a>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <Mail className="w-4 h-4 text-rose-400" />
                <span>{COMPANY.supportEmail}</span>
              </div>
            </div>
            
            <div className="flex gap-3">
              {SOCIALS.map((s) => (
                <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label}
                  className="w-10 h-10 rounded-xl bg-gray-800 flex items-center justify-center hover:bg-gradient-to-r hover:from-plum-700 hover:to-rose-400 transition-all duration-300 hover:scale-110">
                  <s.icon className="w-4 h-4" />
                </a>
              ))}
            </div>
          </div>

          {/* Ministry */}
          <div>
            <h4 className="font-semibold text-white mb-6 text-lg">Ministry</h4>
            <ul className="space-y-3">
              {LINKS.ministry.map((l) => (
                <li key={l.href} className="group">
                  <FooterNavLink
                    link={l}
                    className="text-sm hover:text-rose-400 transition-colors inline-flex items-center gap-2"
                  >
                    <span className="w-1.5 h-1.5 bg-rose-400 rounded-full opacity-0 group-hover:opacity-100 transition-opacity" />
                  </FooterNavLink>
                </li>
              ))}
            </ul>
          </div>

          {/* Resources */}
          <div>
            <h4 className="font-semibold text-white mb-6 text-lg">Resources</h4>
            <ul className="space-y-3">
              {LINKS.resources.map((l) => (
                <li key={l.href} className="group">
                  <FooterNavLink
                    link={l}
                    className="text-sm hover:text-rose-400 transition-colors inline-flex items-center gap-2"
                  >
                    <span className="w-1.5 h-1.5 bg-rose-400 rounded-full opacity-0 group-hover:opacity-100 transition-opacity" />
                  </FooterNavLink>
                </li>
              ))}
            </ul>
          </div>

          {/* Newsletter */}
          <div>
            <h4 className="font-semibold text-white mb-6 text-lg">Stay Connected</h4>
            <p className="text-sm mb-4 text-gray-400">Get updates on our programs, events, and stories of transformation.</p>
            {mounted ? (
              <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
                <div>
                  <input type="email" placeholder="Your email address" autoComplete="off" data-lpignore="true" data-form-type="other" className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-400 focus:border-transparent" />
                </div>
                <div>
                  <button type="submit" className="w-full px-4 py-3 bg-gradient-to-r from-plum-700 to-rose-500 text-white rounded-xl text-sm font-semibold hover:from-plum-800 hover:to-rose-400 transition-all flex items-center justify-center gap-2">
                    <Mail className="w-4 h-4" />
                    Subscribe
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3 opacity-0">
                <div className="w-full h-12 bg-gray-800 rounded-xl"></div>
                <div className="w-full h-12 bg-gray-800 rounded-xl"></div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Legal. A full-width row rather than a column: there are sixteen
          entries now -- the policies, the two audience-specific agreements,
          the school pair and the contact form -- and they are what a reader
          scans the bottom of a page for. /legal is the page that says what
          each one decides. */}
      <div className="border-t border-gray-800">
        <nav aria-label="Legal" className="container px-4 py-5">
          <h4 className="sr-only">Legal</h4>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {LINKS.legal.map((l) => (
              <li key={l.href}>
                <FooterNavLink
                  link={l}
                  className="text-xs text-gray-400 hover:text-rose-400 transition-colors"
                />
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-gray-800">
        <div className="container px-4 py-6 flex flex-col sm:flex-row justify-between items-center gap-4">
          <p className="text-sm text-gray-500">&copy; {new Date().getFullYear()} MyVow — Restoring Homes Through Faith. All rights reserved.</p>
          <p className="text-sm text-gray-500">A registered PBS organization in DE</p>
        </div>
      </div>
    </footer>
  )
}
