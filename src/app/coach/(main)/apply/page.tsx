'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react'
import { CapCaptcha, resetCap } from '@/components/auth/CapCaptcha'

const FIELD =
  'w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-mv-rose/40 focus:border-mv-rose/40 outline-none transition-all'

export default function CoachApplicationPage() {
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    title: '',
    credentials: '',
    yearsExperience: '',
    specialties: '',
    website: '',
    motivation: '',
  })
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const handleCaptcha = useCallback((token: string) => setCaptchaToken(token), [])

  const update =
    (field: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!captchaToken && !captchaUnavailable) {
      setError('Please complete the captcha below.')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/coach/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          yearsExperience: form.yearsExperience ? Number(form.yearsExperience) : undefined,
          specialties: form.specialties
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          captchaToken,
        }),
      })

      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(data.error ?? 'We could not submit your application.')
        resetCap()
        setCaptchaToken('')
        setLoading(false)
        return
      }

      setSubmitted(true)
    } catch {
      setError('Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-mv-mist-soft flex items-center justify-center p-4">
        <div className="bg-white max-w-md w-full rounded-3xl shadow-xl border border-mv-plum/10 p-8 text-center space-y-6">
          <div className="w-20 h-20 bg-leaf-50 text-mv-leaf rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <h2 className="text-2xl font-serif font-bold text-mv-plum">Application received</h2>
          <p className="text-mv-ink/70 leading-relaxed">
            Thank you for applying. Our team will review your credentials and be in touch within two
            to three business days.
          </p>
          <Link
            href="/coach/meet-your-coach"
            className="inline-block w-full py-3 bg-mv-plum text-white rounded-xl font-semibold hover:bg-mv-plum-soft transition-colors min-h-[48px]"
          >
            Return to directory
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-mv-mist-soft py-20 px-4">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="text-center space-y-4">
          <h1 className="text-4xl font-serif font-bold tracking-tight text-mv-plum">
            Apply as a coach
          </h1>
          <p className="text-lg text-mv-ink/70 max-w-xl mx-auto">
            Help couples build stronger, healthier marriages. Tell us about your practice.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-3xl shadow-xl border border-mv-plum/10 overflow-hidden"
        >
          <div className="mv-gradient-hero p-8 text-white">
            <h2 className="text-xl font-semibold">Professional profile</h2>
            <p className="text-white/70 text-sm mt-1">
              We use this to verify your credentials before listing you.
            </p>
          </div>

          <div className="p-8 space-y-6">
            {error && (
              <div className="p-3 text-sm text-red-700 bg-red-50 rounded-xl border border-red-200">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label htmlFor="fullName" className="text-sm font-medium text-mv-ink/80">
                  Full name
                </label>
                <input id="fullName" required value={form.fullName} onChange={update('fullName')} className={FIELD} />
              </div>
              <div className="space-y-2">
                <label htmlFor="email" className="text-sm font-medium text-mv-ink/80">
                  Email address
                </label>
                <input id="email" required type="email" value={form.email} onChange={update('email')} className={FIELD} />
              </div>
              <div className="space-y-2">
                <label htmlFor="phone" className="text-sm font-medium text-mv-ink/80">
                  Phone number <span className="text-mv-ink/40">(optional)</span>
                </label>
                <input id="phone" type="tel" value={form.phone} onChange={update('phone')} className={FIELD} />
              </div>
              <div className="space-y-2">
                <label htmlFor="yearsExperience" className="text-sm font-medium text-mv-ink/80">
                  Years of experience <span className="text-mv-ink/40">(optional)</span>
                </label>
                <input
                  id="yearsExperience"
                  type="number"
                  min={0}
                  max={80}
                  value={form.yearsExperience}
                  onChange={update('yearsExperience')}
                  className={FIELD}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="title" className="text-sm font-medium text-mv-ink/80">
                Professional title
              </label>
              <input
                id="title"
                required
                placeholder="e.g. Licensed Marriage & Family Therapist"
                value={form.title}
                onChange={update('title')}
                className={FIELD}
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="credentials" className="text-sm font-medium text-mv-ink/80">
                Credentials &amp; licensing body <span className="text-mv-ink/40">(optional)</span>
              </label>
              <input
                id="credentials"
                placeholder="e.g. LMFT, licensed in Georgia (#12345)"
                value={form.credentials}
                onChange={update('credentials')}
                className={FIELD}
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="specialties" className="text-sm font-medium text-mv-ink/80">
                Primary specialties <span className="text-mv-ink/40">(comma separated)</span>
              </label>
              <input
                id="specialties"
                required
                placeholder="Communication, Infidelity recovery, Intimacy"
                value={form.specialties}
                onChange={update('specialties')}
                className={FIELD}
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="website" className="text-sm font-medium text-mv-ink/80">
                Website <span className="text-mv-ink/40">(optional)</span>
              </label>
              <input
                id="website"
                type="url"
                placeholder="https://"
                value={form.website}
                onChange={update('website')}
                className={FIELD}
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="motivation" className="text-sm font-medium text-mv-ink/80">
                Why do you want to coach here?
              </label>
              <textarea
                id="motivation"
                required
                rows={5}
                minLength={20}
                value={form.motivation}
                onChange={update('motivation')}
                className={`${FIELD} resize-none`}
              />
              <p className="text-xs text-mv-ink/45">At least 20 characters.</p>
            </div>

            <CapCaptcha
              onChange={handleCaptcha}
              onUnavailable={setCaptchaUnavailable}
              className="flex justify-center"
            />
          </div>

          <div className="bg-mv-mist p-8 border-t border-mv-plum/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <p className="text-sm text-mv-ink/55 max-w-md">
              By submitting you agree to our{' '}
              <Link href="/terms" className="underline hover:text-mv-plum">
                Terms &amp; Conditions
              </Link>
              .
            </p>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-2 bg-mv-plum hover:bg-mv-plum-soft text-white px-8 py-3 rounded-xl font-bold transition-transform active:scale-95 shadow-sm min-h-[48px] disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Submit application
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
