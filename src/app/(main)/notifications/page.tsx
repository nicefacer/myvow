'use client'

import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Bell,
  Check,
  CheckCheck,
  Info,
  Sparkles,
  Calendar,
  CalendarClock,
  ShoppingBag,
  AlertCircle,
  CreditCard,
  GraduationCap,
  LifeBuoy,
  MessageSquare,
  Quote,
  ShieldCheck,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react'
import Link from 'next/link'
import { CATEGORY_LABELS, isValidCategory } from '@/lib/notifications/categories'

/**
 * An icon per routing category, plus the legacy free-form `type` labels that
 * predate categories.
 *
 * Keyed off `category` first: notify() writes the category into both columns,
 * but rows written before categories existed carry only a `type`, and a
 * notification with no icon renders as a bare Bell for everything, which is
 * what this page did for every new category until the map caught up.
 */
const CATEGORY_ICON: Record<string, typeof Bell> = {
  bookings: Calendar,
  schedule: CalendarClock,
  store: ShoppingBag,
  earnings: Wallet,
  forum: Users,
  testimonials: Quote,
  moderation: ShieldCheck,
  support: LifeBuoy,
  chat: MessageSquare,
  group: UsersRound,
  community: UsersRound,
  friends: Users,
  courses: GraduationCap,
  billing: CreditCard,
  announcements: Sparkles,
  // Legacy `type` values from before categories.
  subscription: Sparkles,
  event: Calendar,
  order: ShoppingBag,
  system: Info,
  alert: AlertCircle,
}

function iconFor(row: { category?: string | null; type?: string | null }): typeof Bell {
  return CATEGORY_ICON[row.category ?? ''] ?? CATEGORY_ICON[row.type ?? ''] ?? Bell
}

export default function NotificationsPage() {
  const { data: session } = useSession()
  const [notifications, setNotifications] = useState<any[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!session) return
    fetch('/api/notifications')
      .then(r => r.json())
      .then(data => {
        setNotifications(data.notifications ?? [])
        setUnreadCount(data.unreadCount ?? 0)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [session])

  async function markAllRead() {
    await fetch('/api/notifications', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAllRead: true }),
    })
    // The column is `isRead`; writing `read` left every row looking unread
    // until the next full load, so "mark all read" appeared to do nothing.
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })))
    setUnreadCount(0)
  }

  async function markRead(ids: string[]) {
    await fetch('/api/notifications', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationIds: ids }),
    })
    setNotifications(prev => prev.map(n => ids.includes(n.id) ? { ...n, isRead: true } : n))
    setUnreadCount(prev => Math.max(0, prev - ids.length))
  }

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="text-center max-w-md">
          <CardContent className="pt-10 pb-8 space-y-4">
            <Bell className="h-12 w-12 mx-auto text-gray-400" />
            <h2 className="text-xl font-bold">Notifications</h2>
            <p className="text-gray-500">Sign in to view your notifications.</p>
            <Link href="/auth/c/login"><Button>Sign In</Button></Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <section className="bg-white border-b py-8">
        <div className="container mx-auto px-4 flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Bell className="h-6 w-6" /> Notifications
              {unreadCount > 0 && <Badge>{unreadCount} new</Badge>}
            </h1>
          </div>
          {unreadCount > 0 && (
            <Button variant="outline" size="sm" onClick={markAllRead} className="gap-2">
              <CheckCheck className="h-4 w-4" />Mark All Read
            </Button>
          )}
        </div>
      </section>

      <div className="container mx-auto px-4 py-6 max-w-3xl">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <Card key={i} className="animate-pulse"><CardContent className="py-4 h-16" /></Card>
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="text-center py-20 text-gray-500">
            <Bell className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">No notifications</p>
            <p className="text-sm">You&apos;re all caught up!</p>
          </div>
        ) : (
          <div className="space-y-2">
            {notifications.map(n => {
              const Icon = iconFor(n)
              // `notifications` is any[], so narrow through a typed local --
              // isValidCategory cannot narrow an `any` in place.
              const category: unknown = n.category
              const label = isValidCategory(category) ? CATEGORY_LABELS[category] : null
              const text = (
                <>
                  <p className={`text-sm ${!n.isRead ? 'font-semibold' : ''}`}>{n.title}</p>
                  {n.message && <p className="text-xs text-gray-500 mt-1">{n.message}</p>}
                  <p className="text-xs text-gray-400 mt-1">
                    {label ? `${label} / ` : ''}
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </>
              )
              return (
                <Card key={n.id} className={`transition-colors ${!n.isRead ? 'bg-rose-50 border-rose-200' : ''}`}>
                  <CardContent className="flex items-start gap-3 py-4">
                    <div className={`p-2 rounded-full ${!n.isRead ? 'bg-rose-100' : 'bg-gray-100'}`}>
                      <Icon className={`h-4 w-4 ${!n.isRead ? 'text-plum-800' : 'text-gray-400'}`} />
                    </div>
                    {/*
                      Every notify() call passes a link, and this page ignored
                      it -- so an alert told you something had happened and
                      gave you no way to go and see it.
                    */}
                    {n.link ? (
                      <Link
                        href={n.link}
                        onClick={() => { if (!n.isRead) markRead([n.id]) }}
                        className="flex-1 min-w-0 hover:opacity-80"
                      >
                        {text}
                      </Link>
                    ) : (
                      <div className="flex-1 min-w-0">{text}</div>
                    )}
                    {!n.isRead && (
                      <Button variant="ghost" size="sm" onClick={() => markRead([n.id])} aria-label="Mark as read">
                        <Check className="h-4 w-4" />
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
