import type { Metadata } from 'next'
import { DecoyReadings } from '@/components/chatrestore/DecoyReadings'

/**
 * The tab title matters here as much as the pixels.
 *
 * Without this the route inherits the site default, and a browser tab reading
 * something other than a calendar is exactly the tell the decoy exists to
 * avoid. Anyone glancing at the device sees a parish calendar, top to bottom.
 */
export const metadata: Metadata = {
  title: 'Daily Readings & Community Calendar',
  robots: { index: false, follow: false },
}

/**
 * A real route, so the URL the panic control pushes resolves to something if
 * the user reloads. A dead path in the address bar would itself be a tell.
 */
export default function ReadingsPage() {
  return <DecoyReadings />
}
