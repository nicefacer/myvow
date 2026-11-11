'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'

/**
 * Register for an event.
 *
 * The only interactive part of the event page, so the only part that ships as
 * a client component. It takes the event's id and whether registration is
 * still open as props from the server component; it does not fetch the event.
 *
 * `status === 'loading'` is handled explicitly. The page this replaced read
 * `session` while it was still resolving and rendered "Login to Register" to
 * signed-in members for a beat, which is a confusing thing to show someone who
 * is already signed in.
 */
export function EventRegisterButton({
  eventId,
  registrationClosed,
  full,
}: {
  eventId: string
  registrationClosed: boolean
  full: boolean
}) {
  const { data: session, status } = useSession()
  const [registering, setRegistering] = useState(false)
  const [registered, setRegistered] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function register() {
    setRegistering(true)
    setError(null)
    try {
      const res = await fetch(`/api/events/${eventId}/register`, { method: 'POST' })
      if (res.ok) {
        setRegistered(true)
      } else {
        // The old version silently swallowed every failure and left the button
        // saying "Register Now", so a refusal looked like a dead button.
        const body = await res.json().catch(() => null)
        setError(body?.error ?? 'That did not go through. Please try again.')
      }
    } catch {
      setError('We could not reach the server. Please try again.')
    }
    setRegistering(false)
  }

  if (registrationClosed) {
    return (
      <Button className="w-full" disabled>
        Registration closed
      </Button>
    )
  }

  if (full && !registered) {
    return (
      <Button className="w-full" disabled>
        This event is full
      </Button>
    )
  }

  if (status === 'loading') {
    return (
      <Button className="w-full" disabled>
        Register
      </Button>
    )
  }

  if (!session) {
    return (
      <Link href={`/auth/c/login?callbackUrl=/events`}>
        <Button className="w-full">Sign in to register</Button>
      </Link>
    )
  }

  return (
    <div className="space-y-2">
      <Button className="w-full" onClick={register} disabled={registering || registered}>
        {registered ? 'You are registered' : registering ? 'Registering...' : 'Register now'}
      </Button>
      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
