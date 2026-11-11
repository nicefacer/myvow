'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  SECTION_KINDS,
  ALWAYS_VISIBLE,
  STOREFRONT_THEMES,
  type CoachStorefrontTheme,
} from '@/lib/coach-storefront/sections'
import { coachSiteHref } from '@/lib/site-urls'
import { SectionList, type EditorSection } from './SectionList'
import { SessionCardList, type SessionRow } from './SessionCardList'

export interface StorefrontProfile {
  displayName: string
  title: string
  about: string
  avatar: string | null
  coverImage: string | null
  location: string | null
  languages: string[]
  specialties: string[]
  /** A decimal amount as a string, e.g. "120.50". Never a float. */
  startingRate: string | null
  theme: CoachStorefrontTheme
  acceptingClients: boolean
  isPublished: boolean
}

interface StoredSection {
  kind: EditorSection['kind']
  isVisible: boolean
  sortOrder: number
  settings: unknown
}

function asSettings(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? { ...(raw as Record<string, unknown>) }
    : {}
}

/**
 * Local section state. A coach who has never arranged her page has no rows,
 * so seed from the canonical order with everything visible -- the order the
 * public page already falls back to. A partial stored list is completed with
 * the missing kinds (hidden, apart from the three that cannot be hidden), since
 * every save must carry all ten kinds.
 */
function seedSections(stored: StoredSection[]): EditorSection[] {
  if (stored.length === 0) {
    return SECTION_KINDS.map((kind, i) => ({
      kind,
      isVisible: true,
      sortOrder: i,
      settings: {},
    }))
  }
  const have = new Set(stored.map((s) => s.kind))
  const known: EditorSection[] = stored.map((s) => ({
    kind: s.kind,
    isVisible: ALWAYS_VISIBLE.includes(s.kind) ? true : s.isVisible,
    sortOrder: s.sortOrder,
    settings: asSettings(s.settings),
  }))
  const missing: EditorSection[] = SECTION_KINDS.filter((k) => !have.has(k)).map((kind) => ({
    kind,
    isVisible: ALWAYS_VISIBLE.includes(kind),
    sortOrder: 0,
    settings: {},
  }))
  return [...known, ...missing].map((s, i) => ({ ...s, sortOrder: i }))
}

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-plum-500'

/**
 * Uploads a storefront photo or cover through the media pipeline (presign,
 * PUT the bytes, confirm) and returns the path to store. Uploaded rather than
 * linked so the image is always one the browser's CSP will load.
 */
async function uploadStorefrontImage(file: File, profileId: string): Promise<string> {
  const start = await fetch('/api/media/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      purpose: 'coach-profile-image',
      scopeId: profileId,
      contentType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      originalName: file.name,
    }),
  })
  const body = (await start.json().catch(() => null)) as { mediaId?: string; uploadUrl?: string; headers?: Record<string, string>; error?: string } | null
  if (!start.ok || !body?.mediaId || !body.uploadUrl) throw new Error(body?.error ?? 'The upload could not start.')
  const put = await fetch(body.uploadUrl, { method: 'PUT', headers: body.headers ?? {}, body: file })
  if (!put.ok) throw new Error('The upload failed. Please try again.')
  const done = await fetch(`/api/media/uploads/${body.mediaId}/complete`, { method: 'POST' })
  if (!done.ok) throw new Error('The upload could not be finished. Please try again.')
  return `/api/media/objects/${body.mediaId}`
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
}

export function StorefrontEditor({
  initialProfile,
  initialSections,
  initialServices,
  handle,
  profileId,
}: {
  initialProfile: StorefrontProfile
  initialSections: StoredSection[]
  initialServices: SessionRow[]
  handle: string | null
  /** The coach's own profile id: the scope storefront images upload to. */
  profileId: string
}) {
  const router = useRouter()
  const [displayName, setDisplayName] = useState(initialProfile.displayName)
  const [title, setTitle] = useState(initialProfile.title)
  const [about, setAbout] = useState(initialProfile.about)
  const [avatar, setAvatar] = useState(initialProfile.avatar ?? '')
  const [coverImage, setCoverImage] = useState(initialProfile.coverImage ?? '')
  const [location, setLocation] = useState(initialProfile.location ?? '')
  const [languages, setLanguages] = useState(initialProfile.languages.join(', '))
  const [specialties, setSpecialties] = useState(initialProfile.specialties.join(', '))
  const [startingRate, setStartingRate] = useState(initialProfile.startingRate ?? '')
  const [theme, setTheme] = useState<CoachStorefrontTheme>(initialProfile.theme)
  const [acceptingClients, setAcceptingClients] = useState(initialProfile.acceptingClients)
  const [sections, setSections] = useState<EditorSection[]>(() => seedSections(initialSections))
  const [isPublished, setIsPublished] = useState(initialProfile.isPublished)

  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState<'avatar' | 'cover' | null>(null)

  async function upload(which: 'avatar' | 'cover', file: File | undefined) {
    if (!file) return
    setUploading(which)
    setError(null)
    try {
      const path = await uploadStorefrontImage(file, profileId)
      edit(which === 'avatar' ? setAvatar : setCoverImage)(path)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setUploading(null)
    }
  }

  // One request for every change. Never one request per field or per section.
  async function save(patch: unknown): Promise<boolean> {
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const res = await fetch('/api/coach/storefront', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setError(body?.error ?? 'Could not save. Please try again.')
        return false
      }
      return true
    } catch {
      setError('Could not save. Please check your connection and try again.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function saveStorefront() {
    const ok = await save({
      profile: {
        displayName,
        title,
        about,
        avatar: avatar.trim() || null,
        coverImage: coverImage.trim() || null,
        location: location.trim() || null,
        languages: splitList(languages),
        specialties: splitList(specialties),
        startingRate: startingRate.trim() || null,
        theme,
        acceptingClients,
      },
      // The complete ordered list of all ten kinds, every time.
      sections: sections.map((s, i) => ({
        kind: s.kind,
        isVisible: ALWAYS_VISIBLE.includes(s.kind) ? true : s.isVisible,
        sortOrder: i,
        settings: s.settings,
      })),
    })
    if (ok) {
      setDirty(false)
      setSaved(true)
      router.refresh()
    }
  }

  async function togglePublish() {
    const next = !isPublished
    const ok = await save({ publish: next })
    if (ok) {
      setIsPublished(next)
      router.refresh()
    }
  }

  function edit<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v)
      setDirty(true)
      setSaved(false)
    }
  }

  return (
    <div className="mt-6 space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">Your storefront</CardTitle>
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-bold uppercase ${
                  isPublished ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {isPublished ? 'Published' : 'Draft'}
              </span>
              <button
                type="button"
                onClick={togglePublish}
                disabled={saving || dirty}
                title={dirty ? 'Save your changes before publishing' : undefined}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {isPublished ? 'Unpublish' : 'Publish'}
              </button>
              {handle && (
                <a
                  // The main domain rewrites every /coach/* path but the
                  // portal to /404, so the preview has to be absolute.
                  href={coachSiteHref(`/meet-your-coach/${handle}`)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sm font-medium text-plum-600 hover:underline"
                >
                  Preview <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Display name</span>
              <input
                className={FIELD}
                maxLength={120}
                value={displayName}
                onChange={(e) => edit(setDisplayName)(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Title</span>
              <input
                className={FIELD}
                maxLength={160}
                value={title}
                onChange={(e) => edit(setTitle)(e.target.value)}
              />
            </label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">About</span>
            <textarea
              className={FIELD}
              rows={5}
              maxLength={4000}
              value={about}
              onChange={(e) => edit(setAbout)(e.target.value)}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <ImageField
              label="Photo"
              value={avatar}
              busy={uploading === 'avatar'}
              onFile={(file) => void upload('avatar', file)}
              onClear={() => edit(setAvatar)('')}
            />
            <ImageField
              label="Cover image"
              value={coverImage}
              busy={uploading === 'cover'}
              onFile={(file) => void upload('cover', file)}
              onClear={() => edit(setCoverImage)('')}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Location</span>
              <input
                className={FIELD}
                maxLength={160}
                value={location}
                onChange={(e) => edit(setLocation)(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">
                Starting rate per hour
              </span>
              <input
                type="text"
                inputMode="decimal"
                className={FIELD}
                maxLength={11}
                placeholder="120.00"
                value={startingRate}
                onChange={(e) => edit(setStartingRate)(e.target.value)}
              />
              <span className="mt-1 block text-xs text-slate-500">
                Leave this blank and your storefront says &ldquo;Enquire&rdquo; instead.
              </span>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Theme</span>
              <select
                className={FIELD}
                value={theme}
                onChange={(e) => edit(setTheme)(e.target.value as CoachStorefrontTheme)}
              >
                {STOREFRONT_THEMES.map((t) => (
                  <option key={t} value={t}>
                    {t.charAt(0) + t.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">
                Languages (comma-separated)
              </span>
              <input
                className={FIELD}
                value={languages}
                onChange={(e) => edit(setLanguages)(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">
                Specialties (comma-separated)
              </span>
              <input
                className={FIELD}
                value={specialties}
                onChange={(e) => edit(setSpecialties)(e.target.value)}
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={acceptingClients}
              onChange={(e) => edit(setAcceptingClients)(e.target.checked)}
            />
            I am accepting new clients
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sections</CardTitle>
          <p className="text-sm text-slate-500">
            Choose the order your storefront is shown in and which sections appear. Your banner
            and details are always shown.
          </p>
        </CardHeader>
        <CardContent>
          <SectionList sections={sections} onChange={edit(setSections)} />
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={saveStorefront}
          disabled={saving}
          className="rounded-xl bg-plum-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save storefront'}
        </button>
        {dirty && !saving && (
          <span className="text-sm text-amber-700">Unsaved changes -- save before publishing</span>
        )}
        {error && (
          <span className="text-sm text-rose-700">
            {error}
          </span>
        )}
        {saved && !dirty && <span className="text-sm text-green-700">Saved</span>}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Session cards</CardTitle>
        </CardHeader>
        <CardContent>
          <SessionCardList initial={initialServices} />
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * A storefront image: a preview, an upload button (JPEG, PNG or WebP, up to
 * 10 MB) and a remove button. No free-text URL box -- a link to another site
 * would be blocked by the browser, so the image is uploaded instead.
 */
function ImageField({
  label,
  value,
  busy,
  onFile,
  onClear,
}: {
  label: string
  value: string
  busy: boolean
  onFile: (file: File | undefined) => void
  onClear: () => void
}) {
  return (
    <div className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      <div className="flex items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="h-14 w-14 rounded-lg border border-slate-200 object-cover" />
        ) : (
          <div className="h-14 w-14 rounded-lg border border-dashed border-slate-300" aria-hidden="true" />
        )}
        <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50">
          {busy ? 'Uploading...' : value ? 'Replace' : 'Upload'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              onFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        {value && !busy ? (
          <button type="button" onClick={onClear} className="text-slate-500 underline">
            Remove
          </button>
        ) : null}
      </div>
    </div>
  )
}
