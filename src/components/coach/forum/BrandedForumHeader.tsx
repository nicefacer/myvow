'use client'

import { useState } from 'react'

export interface BrandedForumHeaderProps {
  name: string
  slogan?: string | null
  logoUrl?: string | null
  brandColor?: string | null
  contactEmail?: string | null
  contactUrl?: string | null
  /** Rendered only when a number (the caller decides whether to expose it). */
  memberCount?: number | null
}

const HEX = /^#[0-9a-fA-F]{6}$/
const STRICT_EMAIL = /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/

/** Only an http(s) URL is ever rendered as a link. */
function safeHttpUrl(value?: string | null): string | null {
  if (!value) return null
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/**
 * Shared, purely presentational coach-forum header. Used by the Settings live
 * preview and the real forum page so the two cannot drift. brandColor is only
 * ever applied as an inline color/background VALUE after a strict hex check.
 */
export function BrandedForumHeader({
  name,
  slogan,
  logoUrl,
  brandColor,
  contactEmail,
  contactUrl,
  memberCount,
}: BrandedForumHeaderProps) {
  const [brokenLogo, setBrokenLogo] = useState<string | null>(null)
  const color = brandColor && HEX.test(brandColor) ? brandColor : null
  const url = safeHttpUrl(contactUrl)
  const email = contactEmail && STRICT_EMAIL.test(contactEmail.trim()) ? contactEmail.trim() : null
  const showLogo = !!logoUrl && brokenLogo !== logoUrl
  const linkStyle = color ? { backgroundColor: color, borderColor: color, color: '#ffffff' } : undefined
  const linkClass =
    'inline-flex items-center rounded-md border px-3 py-1.5 text-sm font-medium ' +
    (color ? '' : 'border-slate-300 text-slate-700 hover:bg-slate-50')

  return (
    <header
      data-testid="forum-header"
      className="flex flex-wrap items-center gap-4 rounded-xl border-2 bg-white p-5"
      style={color ? { borderColor: color } : undefined}
    >
      {showLogo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl!}
          alt={`${name} logo`}
          className="h-16 w-16 shrink-0 rounded-lg object-cover"
          onError={() => setBrokenLogo(logoUrl!)}
        />
      )}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-xl font-semibold text-slate-900" style={color ? { color } : undefined}>
          {name}
        </h1>
        {slogan ? <p className="text-sm text-slate-600">{slogan}</p> : null}
        {typeof memberCount === 'number' ? (
          <p className="mt-1 text-xs text-slate-500">
            {memberCount} {memberCount === 1 ? 'member' : 'members'}
          </p>
        ) : null}
      </div>
      {(email || url) && (
        <div className="flex flex-wrap gap-2">
          {email && (
            <a href={`mailto:${email}`} className={linkClass} style={linkStyle}>
              Email
            </a>
          )}
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
              style={linkStyle}
            >
              Website
            </a>
          )}
        </div>
      )}
    </header>
  )
}
