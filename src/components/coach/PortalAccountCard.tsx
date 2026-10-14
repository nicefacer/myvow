'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'

type StorefrontIdentity = { displayName: string; title: string; avatar: string | null }

/**
 * The signed-in coach's own identity in the portal sidebar.
 *
 * Reads, in order: her CoachProfile (displayName, title, avatar -- every
 * approved coach has a draft one), then the session's user name, then a neutral
 * initial. A freshly approved coach has title '' and no avatar, so each field
 * falls back on its own. No avatar is an initial, never <img src="">, which a
 * browser resolves against the current page and draws broken.
 */
export function PortalAccountCard() {
  const { data: session } = useSession()
  const [profile, setProfile] = useState<StorefrontIdentity | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/coach/storefront')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.profile) setProfile(data.profile)
      })
      // No profile (or not signed in yet) leaves the session fallback in place.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const name = profile?.displayName?.trim() || session?.user?.name?.trim() || 'Coach'
  const title = profile?.title?.trim() || 'Coach'
  const avatar = profile?.avatar || null

  return (
    <div className="flex items-center gap-3 px-3 py-3 mb-2 bg-plum-950/30 rounded-xl border border-plum-900/50">
      <div className="w-8 h-8 rounded-full bg-plum-600 overflow-hidden shrink-0 flex items-center justify-center">
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element -- 32px coach-supplied avatar on any host
          <img src={avatar} alt="" className="w-full h-full object-cover" />
        ) : (
          <span className="text-sm font-semibold text-white">{name.charAt(0).toUpperCase()}</span>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-white truncate">{name}</p>
        <p className="text-xs text-plum-400 truncate">{title}</p>
      </div>
    </div>
  )
}
