'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'

/**
 * The contact-details form: address and phone.
 *
 * Both are optional to *save* here -- Settings is self-service and a free member
 * may set one, both, or neither. The compulsion for paid clients, ambassadors,
 * coaches and staff is enforced at those actions, not in this form. On success it
 * refreshes the session (useSession().update()) so anything keyed on the token
 * re-reads, then either navigates to `callbackUrl` (the standalone page) or shows
 * an inline confirmation (embedded in the dashboard Settings).
 */

interface ContactAddressValue {
  houseNumber: string
  street: string
  city: string
  zip: string
  state: string
  country: string
}

const EMPTY: ContactAddressValue = {
  houseNumber: '',
  street: '',
  city: '',
  zip: '',
  state: '',
  country: '',
}

const FIELDS: { key: keyof ContactAddressValue; label: string; placeholder?: string }[] = [
  { key: 'houseNumber', label: 'House / building number' },
  { key: 'street', label: 'Street' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State / province' },
  { key: 'zip', label: 'ZIP / postal code' },
  { key: 'country', label: 'Country', placeholder: 'Two-letter code, e.g. US' },
]

export function ContactAddressForm({
  initial,
  initialPhone = null,
  callbackUrl,
}: {
  initial?: ContactAddressValue | null
  initialPhone?: string | null
  /** When set, navigate here after saving; otherwise stay and confirm inline. */
  callbackUrl?: string
}) {
  const router = useRouter()
  const { update } = useSession()
  const [value, setValue] = useState<ContactAddressValue>(initial ?? EMPTY)
  const [phone, setPhone] = useState(initialPhone ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  const set = (key: keyof ContactAddressValue) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValue((v) => ({ ...v, [key]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const res = await fetch('/api/account/contact-address', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...value, phone }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? 'Could not save your details')

      // Refresh the token so anything keyed on it re-reads, then continue.
      await update()
      if (callbackUrl) {
        router.replace(callbackUrl)
        router.refresh()
      } else {
        setSaved(true)
        router.refresh()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your details')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 max-w-lg">
      <div className="grid sm:grid-cols-2 gap-4">
        {FIELDS.map((f) => (
          <label key={f.key} className="block text-sm">
            <span className="text-slate-700">{f.label}</span>
            <input
              value={value[f.key]}
              onChange={set(f.key)}
              placeholder={f.placeholder}
              autoComplete="off"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </label>
        ))}
      </div>

      <label className="block text-sm">
        <span className="text-slate-700">Phone number</span>
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          onFocus={() => setSaved(false)}
          placeholder="Include country code, e.g. +1 555 123 4567"
          autoComplete="tel"
          inputMode="tel"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
        />
      </label>

      <p className="text-xs text-slate-500">
        A physical address where you can be reached (PO boxes cannot be used) and a phone number.
      </p>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {saved && !error && (
        <p role="status" className="text-sm text-mv-leaf">
          Saved.
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="rounded-md bg-mv-plum px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {saving ? 'Saving...' : 'Save contact details'}
      </button>
    </form>
  )
}
