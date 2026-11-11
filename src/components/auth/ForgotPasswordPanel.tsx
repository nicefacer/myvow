'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ArrowLeft, Loader2, Mail } from 'lucide-react'
import type { AuthBrand } from '@/lib/auth-brand'
import { brandCopy } from '@/lib/auth-brand-copy'

/**
 * "Send me a reset link", shared by both front doors.
 *
 * The POST is relative, so it carries the host the member is on, and
 * /api/auth/forgot-password reads that host to decide whose mail to send and
 * which site the link comes back to (src/lib/auth-brand.ts). A ChatRestore
 * member who reset from here used to be handed a MyVow-branded link onto the
 * main site -- setting a password on a site they had never visited.
 *
 * The endpoint answers identically whether or not the address has an account,
 * so nothing here can be used to find out which addresses are registered. That
 * is also why the confirmation copy is conditional ("if an account exists")
 * rather than stating that a mail was sent.
 */
export interface ForgotPasswordPanelProps {
  brand: AuthBrand
  tone?: 'light' | 'dark'
}

const SKIN = {
  light: {
    card: 'rounded-3xl bg-white border border-mv-plum/10 shadow-xl shadow-mv-plum/5',
    wordmark: 'font-serif text-xl font-bold text-mv-plum',
    heading: 'font-serif text-2xl font-semibold text-mv-plum',
    body: 'text-sm text-mv-ink/65 leading-relaxed',
    field: '',
    label: '',
    button: 'bg-mv-plum hover:bg-mv-plum-soft text-white',
    link: 'text-mv-ink/65 hover:text-mv-plum',
    inputIcon: 'text-mv-ink/35',
  },
  dark: {
    card: 'rounded-3xl bg-[#1f1f1f] border border-white/10 shadow-2xl shadow-black/40',
    wordmark: 'text-xl font-semibold text-white',
    heading: 'text-2xl font-semibold text-white',
    body: 'text-sm text-[#b4b4b4] leading-relaxed',
    field: 'bg-[#2f2f2f] border-white/10 text-white placeholder:text-[#8f8f8f]',
    label: 'text-[#ececec]',
    button: 'bg-white hover:bg-white/90 text-[#171717]',
    link: 'text-[#8f8f8f] hover:text-mv-rose',
    inputIcon: 'text-[#8f8f8f]',
  },
} as const

export function ForgotPasswordPanel({ brand, tone = 'light' }: ForgotPasswordPanelProps) {
  const copy = brandCopy(brand)
  const s = SKIN[tone]

  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    setSent(true)
    setLoading(false)
  }

  return (
    <div className={`w-full max-w-md p-8 sm:p-10 ${s.card}`}>
      <div className="text-center">
        <p className={`mb-2 ${s.wordmark}`}>
          {brand === 'CHATRESTORE' ? (
            <>
              Chat<span className={tone === 'dark' ? 'text-mv-rose' : 'text-mv-rose-ink'}>Restore</span>
            </>
          ) : (
            copy.name
          )}
        </p>
        <h1 className={`${s.heading} mb-2`}>
          {sent ? 'Check your inbox' : 'Reset your password'}
        </h1>
        <p className={`${s.body} mb-7`}>
          {sent
            ? `If an account exists for ${email}, a reset link is on its way. It expires in one hour.`
            : 'Enter your email and we will send you a link to choose a new password.'}
        </p>
      </div>

      {!sent && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email" className={s.label}>
              Email address
            </Label>
            <div className="relative">
              <Mail
                className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${s.inputIcon}`}
              />
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`pl-10 ${s.field}`}
                required
              />
            </div>
          </div>
          <Button type="submit" className={`w-full min-h-[48px] ${s.button}`} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Send reset link
          </Button>
        </form>
      )}

      <div className="mt-7 flex justify-center">
        <Link
          href={copy.loginPath}
          className={`text-sm flex items-center gap-1 transition ${s.link}`}
        >
          <ArrowLeft className="w-4 h-4" /> Back to sign in
        </Link>
      </div>
    </div>
  )
}
