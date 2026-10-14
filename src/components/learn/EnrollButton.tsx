'use client'

/**
 * Enrol in a coach course: free courses open at once, paid ones go to Stripe
 * Checkout. Signed-out visitors are sent to sign in and brought back here.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Loader2 } from 'lucide-react'
import { toast } from '@/components/ui/use-toast'

export function EnrollButton({ courseId, slug, label }: { courseId: string; slug: string; label: string }) {
  const router = useRouter()
  const { status } = useSession()
  const [busy, setBusy] = useState(false)

  async function enroll() {
    if (status !== 'authenticated') {
      router.push(`/auth/c/login?callbackUrl=${encodeURIComponent(`/learn/${slug}`)}`)
      return
    }
    setBusy(true)
    try {
      const res = await fetch(`/api/learn/${courseId}/enroll`, { method: 'POST', credentials: 'same-origin' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Could not enrol.')
      if (body.status === 'CHECKOUT' && typeof body.checkoutUrl === 'string' && body.checkoutUrl.startsWith('https://')) {
        window.location.assign(body.checkoutUrl)
        return
      }
      router.push(`/client/dashboard/courses/${courseId}`)
    } catch (err) {
      toast({ title: 'Could not enrol', description: (err as Error).message, variant: 'destructive' })
      setBusy(false)
    }
  }

  return (
    <button type="button" onClick={() => void enroll()} disabled={busy || status === 'loading'} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-mv-plum px-5 py-3 text-base font-semibold text-white shadow-sm hover:bg-mv-plum/90 disabled:opacity-60">
      {busy && <Loader2 className="w-5 h-5 animate-spin" />} {label}
    </button>
  )
}
