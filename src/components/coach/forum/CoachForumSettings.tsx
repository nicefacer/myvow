'use client'

import { useEffect, useRef, useState } from 'react'
import { BrandedForumHeader } from './BrandedForumHeader'

interface ForumSettings {
  id: string
  name: string
  guidelines: string | null
  isActive: boolean
  slogan: string | null
  logoMediaId: string | null
  brandColor: string | null
  contactEmail: string | null
  contactUrl: string | null
  membersCanPost: boolean
  allowComments: boolean
  showMemberCount: boolean
  _count?: { members: number; posts: number }
}

const HEX = /^#[0-9a-fA-F]{6}$/
const TEXT_KEYS = ['name', 'slogan', 'guidelines', 'brandColor', 'contactEmail', 'contactUrl'] as const
const BOOL_KEYS = ['isActive', 'membersCanPost', 'allowComments', 'showMemberCount'] as const
type TextKey = (typeof TEXT_KEYS)[number]
type BoolKey = (typeof BOOL_KEYS)[number]

interface Draft {
  name: string
  slogan: string
  guidelines: string
  brandColor: string
  contactEmail: string
  contactUrl: string
  isActive: boolean
  membersCanPost: boolean
  allowComments: boolean
  showMemberCount: boolean
}

function toDraft(f: ForumSettings): Draft {
  return {
    name: f.name ?? '',
    slogan: f.slogan ?? '',
    guidelines: f.guidelines ?? '',
    brandColor: f.brandColor ?? '',
    contactEmail: f.contactEmail ?? '',
    contactUrl: f.contactUrl ?? '',
    isActive: f.isActive,
    membersCanPost: f.membersCanPost,
    allowComments: f.allowComments,
    showMemberCount: f.showMemberCount,
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body?.error ?? 'Something went wrong.')
  }
  return res.json() as Promise<T>
}

/**
 * Presign, PUT, complete (same flow as the coach-credential upload), then
 * attach the finished MediaObject as the forum logo.
 */
async function uploadLogo(file: File, forumId: string): Promise<ForumSettings> {
  const start = await api<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>(
    '/api/media/uploads',
    {
      method: 'POST',
      body: JSON.stringify({
        purpose: 'coach-forum-logo',
        scopeId: forumId,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        originalName: file.name,
      }),
    }
  )
  const put = await fetch(start.uploadUrl, { method: 'PUT', headers: start.headers, body: file })
  if (!put.ok) throw new Error('Upload failed.')
  await api(`/api/media/uploads/${start.mediaId}/complete`, { method: 'POST' })
  const { forum } = await api<{ forum: ForumSettings }>('/api/coach/forum/logo', {
    method: 'POST',
    body: JSON.stringify({ mediaObjectId: start.mediaId }),
  })
  return forum
}

function Switch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div>
        <div className="text-sm font-medium text-slate-900">{label}</div>
        {hint ? <div className="text-xs text-slate-500">{hint}</div> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={
          'relative h-6 w-11 shrink-0 rounded-full transition-colors ' +
          (checked ? 'bg-emerald-600' : 'bg-slate-300')
        }
      >
        <span
          className={
            'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ' +
            (checked ? 'left-[22px]' : 'left-0.5')
          }
        />
      </button>
    </div>
  )
}

export function CoachForumSettings() {
  const [saved, setSaved] = useState<ForumSettings | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    api<{ forum: ForumSettings }>('/api/coach/forum')
      .then(({ forum }) => {
        if (cancelled) return
        setSaved(forum)
        setDraft(toDraft(forum))
      })
      .catch((e) => !cancelled && setLoadError(e instanceof Error ? e.message : 'Could not load.'))
    return () => {
      cancelled = true
    }
  }, [])

  if (loadError) {
    return (
      <section className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">My Forum</h2>
        <p className="mt-2 text-sm text-red-600" role="alert">
          {loadError}
        </p>
      </section>
    )
  }
  if (!saved || !draft) {
    return (
      <section className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">My Forum</h2>
        <p className="mt-2 text-sm text-slate-500">Loading forum settings...</p>
      </section>
    )
  }

  const base = toDraft(saved)
  const changedText = TEXT_KEYS.filter((k) => draft[k] !== base[k])
  const changedBool = BOOL_KEYS.filter((k) => draft[k] !== base[k])
  const dirty = changedText.length + changedBool.length > 0

  const setText = (k: TextKey, v: string) => {
    setDraft({ ...draft, [k]: v })
    setNotice(null)
  }
  const setBool = (k: BoolKey, v: boolean) => {
    setDraft({ ...draft, [k]: v })
    setNotice(null)
  }

  async function save() {
    if (!draft || !saved) return
    setError(null)
    setNotice(null)
    const color = draft.brandColor.trim()
    if (color && !HEX.test(color)) {
      setError('Brand color must be a #rrggbb color.')
      return
    }
    if (!draft.name.trim()) {
      setError('Forum name is required.')
      return
    }
    const patch: Record<string, string | boolean | null> = {}
    for (const k of changedText) {
      const v = draft[k].trim()
      // name is required (never cleared); every other text field clears with null, never ''.
      patch[k] = k === 'name' ? v : v === '' ? null : v
    }
    for (const k of changedBool) patch[k] = draft[k]
    setSaving(true)
    try {
      const { forum } = await api<{ forum: ForumSettings }>('/api/coach/forum', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      })
      const next = { ...saved, ...forum, _count: saved._count }
      setSaved(next)
      setDraft(toDraft(next))
      setNotice('Settings saved.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    } finally {
      setSaving(false)
    }
  }

  async function onPickLogo(file: File | undefined) {
    if (!file || !saved) return
    setLogoBusy(true)
    setError(null)
    try {
      const forum = await uploadLogo(file, saved.id)
      // Functional update: a concurrent Save must not be clobbered by a
      // render-time snapshot of `saved` taken before it resolved.
      setSaved((prev) => (prev ? { ...prev, logoMediaId: forum.logoMediaId } : prev))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not upload the logo.')
    } finally {
      setLogoBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function removeLogo() {
    if (!saved) return
    setLogoBusy(true)
    setError(null)
    try {
      await api('/api/coach/forum/logo', { method: 'DELETE' })
      setSaved((prev) => (prev ? { ...prev, logoMediaId: null } : prev))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove the logo.')
    } finally {
      setLogoBusy(false)
    }
  }

  const colorValid = HEX.test(draft.brandColor.trim())
  const field = 'w-full rounded-md border border-slate-300 px-3 py-2 text-sm'
  const label = 'mb-1 block text-sm font-medium text-slate-700'

  return (
    <section className="mb-8 space-y-6 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">My Forum</h2>
        <p className="text-sm text-slate-500">Brand your community and choose how members take part.</p>
      </div>

      <div data-testid="forum-preview">
        <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Live preview</div>
        <BrandedForumHeader
          name={draft.name || 'Your forum'}
          slogan={draft.slogan.trim() || null}
          logoUrl={saved.logoMediaId ? `/api/media/objects/${saved.logoMediaId}` : null}
          brandColor={draft.brandColor.trim() || null}
          contactEmail={draft.contactEmail.trim() || null}
          contactUrl={draft.contactUrl.trim() || null}
          memberCount={draft.showMemberCount ? (saved._count?.members ?? 0) : null}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="cf-name" className={label}>
            Forum name
          </label>
          <input
            id="cf-name"
            className={field}
            maxLength={120}
            value={draft.name}
            onChange={(e) => setText('name', e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="cf-slogan" className={label}>
            Slogan
          </label>
          <input
            id="cf-slogan"
            className={field}
            maxLength={160}
            value={draft.slogan}
            onChange={(e) => setText('slogan', e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="cf-guidelines" className={label}>
            Community guidelines
          </label>
          <textarea
            id="cf-guidelines"
            className={field}
            rows={4}
            maxLength={4000}
            value={draft.guidelines}
            onChange={(e) => setText('guidelines', e.target.value)}
          />
        </div>
        <div>
          <span className={label}>Brand color</span>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Brand color picker"
              className="h-10 w-12 cursor-pointer rounded border border-slate-300"
              value={colorValid ? draft.brandColor.trim() : '#000000'}
              onChange={(e) => setText('brandColor', e.target.value)}
            />
            <input
              aria-label="Brand color hex"
              className={field}
              placeholder="#rrggbb"
              maxLength={7}
              value={draft.brandColor}
              onChange={(e) => setText('brandColor', e.target.value)}
            />
          </div>
        </div>
        <div>
          <span className={label}>Logo</span>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label="Logo file"
              disabled={logoBusy}
              onChange={(e) => onPickLogo(e.target.files?.[0])}
              className="text-sm"
            />
            {saved.logoMediaId ? (
              <button
                type="button"
                disabled={logoBusy}
                onClick={removeLogo}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
              >
                Remove logo
              </button>
            ) : null}
          </div>
          {logoBusy ? <p className="mt-1 text-xs text-slate-500">Working...</p> : null}
        </div>
        <div>
          <label htmlFor="cf-email" className={label}>
            Contact email
          </label>
          <input
            id="cf-email"
            type="email"
            className={field}
            value={draft.contactEmail}
            onChange={(e) => setText('contactEmail', e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="cf-url" className={label}>
            Contact URL
          </label>
          <input
            id="cf-url"
            className={field}
            placeholder="https://"
            value={draft.contactUrl}
            onChange={(e) => setText('contactUrl', e.target.value)}
          />
        </div>
      </div>

      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-4">
        <Switch
          label="Forum enabled"
          hint="When off, members cannot see or use your forum."
          checked={draft.isActive}
          onChange={(v) => setBool('isActive', v)}
        />
        <Switch
          label="Members can post"
          checked={draft.membersCanPost}
          onChange={(v) => setBool('membersCanPost', v)}
        />
        <Switch
          label="Allow comments"
          checked={draft.allowComments}
          onChange={(v) => setBool('allowComments', v)}
        />
        <Switch
          label="Show member count"
          checked={draft.showMemberCount}
          onChange={(v) => setBool('showMemberCount', v)}
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save forum settings'}
        </button>
        {error ? (
          <span className="text-sm text-red-600" role="alert">
            {error}
          </span>
        ) : null}
        {notice ? <span className="text-sm text-emerald-700">{notice}</span> : null}
      </div>
    </section>
  )
}
