import { DecoyReadings } from '@/components/myvow-ai/DecoyReadings'

/**
 * A real route, so the URL the panic control pushes resolves to something if
 * the user reloads. A dead path in the address bar would itself be a tell.
 */
export default function ReadingsPage() {
  return <DecoyReadings />
}
