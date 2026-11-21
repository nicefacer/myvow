'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CapCaptcha, resetCap } from '@/components/auth/CapCaptcha'
import { TICKET_CATEGORIES } from '@/lib/chatwoot/ticket-categories'

/**
 * The Help Center ticket form for visitors who are not signed in. Posts to
 * /api/help/ticket, which files it into the Chatwoot API inbox. Replies are
 * sent to the email given here.
 */
export function HelpTicketForm({ supportEmail }: { supportEmail: string }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [category, setCategory] = useState<string>(TICKET_CATEGORIES[0])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [website, setWebsite] = useState('')
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reference, setReference] = useState<number | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!captchaToken && !captchaUnavailable) {
      setError('Please complete the captcha below.')
      return
    }
    setSending(true)
    try {
      const res = await fetch('/api/help/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, category, subject, body, website, captchaToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; reference?: number }
      if (!res.ok || !data.ok) {
        setError(data.error ?? 'Your ticket was not sent. Please try again.')
        resetCap()
        setCaptchaToken('')
        return
      }
      setReference(data.reference ?? null)
    } catch {
      setError(`We could not reach the server. Please try again, or email ${supportEmail}.`)
    } finally {
      setSending(false)
    }
  }

  if (reference !== null) {
    return (
      <div role="status" className="flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">Your ticket was sent.</p>
          <p className="text-sm">
            Reference #{reference}. We will reply to {email}. Reply to that email to continue the conversation.
          </p>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ticket-name">Your name</Label>
          <Input id="ticket-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="name" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ticket-email">Email for our reply</Label>
          <Input
            id="ticket-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            maxLength={254}
            autoComplete="email"
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ticket-category">Category</Label>
        <select
          id="ticket-category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {TICKET_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ticket-subject">Subject</Label>
        <Input id="ticket-subject" value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} maxLength={200} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ticket-body">How can we help?</Label>
        <Textarea
          id="ticket-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          required
          minLength={10}
          maxLength={5000}
          rows={6}
          placeholder="What were you trying to do, what happened instead, and on which page? Please do not include passwords, codes or card numbers."
        />
      </div>
      {/* Honeypot: hidden from people and from assistive technology. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label htmlFor="ticket-website">Website</label>
        <input id="ticket-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      <CapCaptcha onChange={setCaptchaToken} onUnavailable={setCaptchaUnavailable} />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" disabled={sending} className="gap-2">
        {sending && <Loader2 className="h-4 w-4 animate-spin" />}
        {sending ? 'Sending...' : 'Send ticket'}
      </Button>
    </form>
  )
}
