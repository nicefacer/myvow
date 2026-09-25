'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react'
import { CapCaptcha, resetCap } from '@/components/auth/CapCaptcha'
import {
  CLINICAL_SPECIALTIES,
  FEE_TERMS_VERSION,
  GRIDLOCK_PROMPT,
  PROFESSIONAL_DESIGNATIONS,
  PROFESSIONAL_NETWORKS,
  TAKE_RATE_LABEL,
  TAKE_RATE_TERMS,
  THEOLOGY_PROMPT,
} from '@/lib/coach-marketplace'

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
    designation: '',
    licenseState: '',
    licenseNumber: '',
    theologyFramework: '',
    gridlockApproach: '',
  })
  // Multi-select and attestation answers are not plain strings, so they sit
  // outside `form` rather than being stringified in and out of it.
  const [clinicalSpecialties, setClinicalSpecialties] = useState<string[]>([])
  const [networks, setNetworks] = useState<string[]>([])
  const [privateOffice, setPrivateOffice] = useState<'' | 'yes' | 'no'>('')
  const [escrowAccepted, setEscrowAccepted] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const handleCaptcha = useCallback((token: string) => setCaptchaToken(token), [])

  const toggle = (list: string[], set: (v: string[]) => void) => (value: string) =>
    set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

  const update =
    (field: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (clinicalSpecialties.length === 0) {
      setError('Select at least one area of specialised clinical practice.')
      return
    }

    if (privateOffice !== 'yes') {
      setError(
        'A private, soundproof and secure office is required to conduct sessions on this platform.'
      )
      return
    }

    if (!escrowAccepted) {
      setError('You must accept the escrow routing and fee terms to apply.')
      return
    }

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
          clinicalSpecialties,
          networks,
          privateOfficeCertified: privateOffice === 'yes',
          escrowAccepted,
          // The terms version this page showed, so the server records what was
          // actually on screen and refuses a page loaded before a terms change.
          feeTermsVersion: FEE_TERMS_VERSION,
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

            {/* ============================================================
                SECTION A - Clinical profile & capabilities
                ============================================================ */}
            <SectionHeading
              letter="A"
              title="Clinical profile & capabilities"
              blurb="Verified against your state licensing board before your profile is published."
            />

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <label htmlFor="designation" className="text-sm font-medium text-mv-ink/80">
                  Primary professional designation
                </label>
                <select
                  id="designation"
                  required
                  value={form.designation}
                  onChange={update('designation')}
                  className={FIELD}
                >
                  <option value="">Select your designation...</option>
                  {PROFESSIONAL_DESIGNATIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="licenseState" className="text-sm font-medium text-mv-ink/80">
                  State of primary jurisdictional licensure
                </label>
                <input
                  id="licenseState"
                  required
                  maxLength={60}
                  placeholder="e.g. Texas"
                  value={form.licenseState}
                  onChange={update('licenseState')}
                  className={FIELD}
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="licenseNumber" className="text-sm font-medium text-mv-ink/80">
                  Active licence number
                </label>
                <input
                  id="licenseNumber"
                  required
                  maxLength={60}
                  value={form.licenseNumber}
                  onChange={update('licenseNumber')}
                  className={FIELD}
                />
              </div>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-mv-ink/80">
                Certified areas of specialised clinical practice
                <span className="text-mv-ink/40"> (select all that apply)</span>
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {CLINICAL_SPECIALTIES.map((option) => (
                  <CheckOption
                    key={option}
                    label={option}
                    checked={clinicalSpecialties.includes(option)}
                    onChange={() => toggle(clinicalSpecialties, setClinicalSpecialties)(option)}
                  />
                ))}
              </div>
            </fieldset>

            {/* ============================================================
                SECTION B - Theological position & approach
                ============================================================ */}
            <SectionHeading
              letter="B"
              title="Theological position & approach"
              blurb="Read by a MyVow administrator during review. Answer in your own words; there is no model answer."
            />

            <div className="space-y-2">
              <label htmlFor="theologyFramework" className="text-sm font-medium text-mv-ink/80">
                {THEOLOGY_PROMPT}
              </label>
              <textarea
                id="theologyFramework"
                required
                rows={6}
                minLength={80}
                maxLength={4000}
                value={form.theologyFramework}
                onChange={update('theologyFramework')}
                className={`${FIELD} resize-none`}
              />
              <p className="text-xs text-mv-ink/45">At least 80 characters.</p>
            </div>

            <div className="space-y-2">
              <label htmlFor="gridlockApproach" className="text-sm font-medium text-mv-ink/80">
                {GRIDLOCK_PROMPT}
              </label>
              <textarea
                id="gridlockApproach"
                required
                rows={6}
                minLength={80}
                maxLength={4000}
                value={form.gridlockApproach}
                onChange={update('gridlockApproach')}
                className={`${FIELD} resize-none`}
              />
              <p className="text-xs text-mv-ink/45">At least 80 characters.</p>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-mv-ink/80">
                Active membership in good standing
                <span className="text-mv-ink/40"> (select all that apply)</span>
              </legend>
              <div className="grid gap-2">
                {PROFESSIONAL_NETWORKS.map((option) => (
                  <CheckOption
                    key={option}
                    label={option}
                    checked={networks.includes(option)}
                    onChange={() => toggle(networks, setNetworks)(option)}
                  />
                ))}
              </div>
            </fieldset>

            {/* ============================================================
                SECTION C - Telehealth compliance & availability
                ============================================================ */}
            <SectionHeading
              letter="C"
              title="Telehealth compliance & terms"
              blurb="Both attestations are required. Neither can be waived after listing."
            />

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-mv-ink/80">
                Do you confirm that you possess a private, soundproof and secure physical office
                space from which you will conduct counselling sessions, where you cannot be overheard
                booked through this platform?
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <RadioOption
                  name="privateOffice"
                  label="Yes, I certify."
                  checked={privateOffice === 'yes'}
                  onChange={() => setPrivateOffice('yes')}
                />
                <RadioOption
                  name="privateOffice"
                  label="No."
                  checked={privateOffice === 'no'}
                  onChange={() => setPrivateOffice('no')}
                />
              </div>
              {privateOffice === 'no' && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  A private, soundproof room is a hard requirement for sessions booked here. We
                  cannot list a profile without it &mdash; but do apply once you have one.
                </p>
              )}
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-mv-ink/80">
                Escrow routing and fee terms
              </legend>
              <div className="rounded-2xl border border-mv-plum/15 bg-mv-mist/60 p-5">
                <p className="text-sm leading-relaxed text-mv-ink/70">{TAKE_RATE_TERMS}</p>
                <p className="mt-3 text-3xl font-bold text-mv-plum">{TAKE_RATE_LABEL}</p>
              </div>
              <CheckOption
                label={`I explicitly accept and agree to the automated electronic escrow routing engine for platform transaction management, and to the fee terms above: a ${TAKE_RATE_LABEL} platform fee plus the payment processor's actual transaction fee, both deducted from my payout on confirmed client milestones.`}
                checked={escrowAccepted}
                onChange={() => setEscrowAccepted((v) => !v)}
              />
            </fieldset>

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

/* ===========================================================================
   Form furniture
   =========================================================================== */

function SectionHeading({
  letter,
  title,
  blurb,
}: {
  letter: string
  title: string
  blurb: string
}) {
  return (
    <div className="border-t border-mv-plum/10 pt-8">
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-mv-plum text-sm font-bold text-white">
          {letter}
        </span>
        <h3 className="text-lg font-semibold text-mv-plum">{title}</h3>
      </div>
      <p className="mt-2 text-sm text-mv-ink/55">{blurb}</p>
    </div>
  )
}

function CheckOption({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition-colors ${
        checked
          ? 'border-mv-rose/50 bg-mv-rose/[0.07] text-mv-ink'
          : 'border-slate-200 bg-slate-50 text-mv-ink/75 hover:border-mv-plum/25'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-mv-plum"
      />
      <span className="leading-relaxed">{label}</span>
    </label>
  )
}

function RadioOption({
  name,
  label,
  checked,
  onChange,
}: {
  name: string
  label: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 text-sm transition-colors ${
        checked
          ? 'border-mv-rose/50 bg-mv-rose/[0.07] text-mv-ink'
          : 'border-slate-200 bg-slate-50 text-mv-ink/75 hover:border-mv-plum/25'
      }`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="h-4 w-4 shrink-0 border-slate-300 accent-mv-plum"
      />
      {label}
    </label>
  )
}
