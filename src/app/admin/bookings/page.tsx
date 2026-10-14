import type { Metadata } from 'next'
import { BookingsLogBook } from '@/components/admin/BookingsLogBook'

export const metadata: Metadata = { title: 'Bookings | MyVow Admin' }

/**
 * The bookings log book: every booking on the platform, with the aggregate
 * panels beside it.
 *
 * A client component over /api/admin/bookings rather than a server component,
 * because the page is filters and paging -- state the server would have to
 * round-trip through the URL on every keystroke. The route re-reads the role
 * from the database, so the authorisation does not live in this page.
 */
export default function AdminBookingsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Bookings</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-500">
          Every booking made on the platform, and what happened to it. Rows show public display
          names and never open a sealed record; the client&rsquo;s own note is not shown here, only
          whether there was one. Aggregates withhold any group small enough to identify somebody.
        </p>
      </div>
      <BookingsLogBook />
    </div>
  )
}
