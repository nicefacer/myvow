import { pageMetadata } from '@/lib/seo'

/**
 * Metadata for /events.
 *
 * In a layout because /events is a client component (the type and date
 * filters are stateful). Without it the events roll inherited the site-wide
 * title from the (main) layout.
 */
export const metadata = pageMetadata({
  title: 'Marriage Events, Workshops and Retreats',
  description:
    'Upcoming marriage workshops, conferences, retreats and webinars from MyVow. Join couples rebuilding their homes, online or in person. Many events are free.',
  path: '/events',
  keywords: [
    'marriage workshop',
    'christian marriage conference',
    'marriage retreat',
    'marriage webinar',
    'couples event',
  ],
})

export default function EventsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
