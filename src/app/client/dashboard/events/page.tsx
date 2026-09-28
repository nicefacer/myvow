import { redirect } from 'next/navigation'

/**
 * Events are no longer part of the member dashboard. Old links and bookmarks
 * that still point here land on the public events listing.
 */
export default function ClientEventsPage() {
  redirect('/events')
}
