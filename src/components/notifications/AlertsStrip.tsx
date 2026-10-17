import Link from 'next/link'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import type { AlertSummary } from '@/lib/notifications/alerts'
import { categoryLabel, safeNotificationHref, timeAgo } from '@/components/notifications/notification-format'

/**
 * "Needs your attention" on a dashboard home (Slice 25b): the reader's unread
 * ACTION/URGENT notices -- a booking request to answer, an order to deliver, a
 * submission to review. The page loads them with loadAlerts(); this only
 * renders, and renders nothing when there are none, so a quiet day costs no
 * screen space.
 */
export function AlertsStrip({ alerts, centerHref }: { alerts: AlertSummary; centerHref: string }) {
  if (alerts.rows.length === 0) return null

  return (
    <section aria-label="Needs your attention" className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-rose-900">
          <AlertTriangle className="h-4 w-4" /> Needs your attention
          <span className="rounded-full bg-rose-600 px-2 text-xs font-bold leading-5 text-white">{alerts.total}</span>
        </h2>
        <Link
          href={centerHref}
          className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 hover:text-rose-950"
        >
          View all <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <ul className="space-y-2">
        {alerts.rows.map((n) => (
          <li key={n.id}>
            <Link
              href={safeNotificationHref(n.link) ?? centerHref}
              className="flex items-start justify-between gap-3 rounded-xl bg-white px-4 py-3 text-sm shadow-sm ring-1 ring-rose-100 hover:ring-rose-300"
            >
              <span className="min-w-0">
                <span className="block font-medium text-slate-900">{n.title}</span>
                <span className="block truncate text-slate-600">{n.message}</span>
              </span>
              <span className="shrink-0 text-xs text-slate-400">
                {categoryLabel(n.category)} · {timeAgo(n.createdAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
