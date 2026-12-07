'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import {
  PERMISSION_COPY,
  type GrantPermissions,
  NO_PERMISSIONS,
} from '@/lib/knowledge/permission-grant'

export interface CategoryOption {
  slug: string
  label: string
  children: { slug: string; label: string }[]
}

type Status =
  | { kind: 'idle' }
  | { kind: 'loadingTerms' }
  | { kind: 'review'; termsText: string; termsHash: string; attributionText: string }
  | { kind: 'sending' }
  | { kind: 'done' }
  | { kind: 'error'; message: string }

const RESOURCE_TYPES = [
  ['SERMON', 'Sermon'],
  ['SERMON_SERIES', 'Sermon series'],
  ['LECTURE', 'Lecture'],
  ['CLASS_CURRICULUM', 'Class material'],
  ['ARTICLE', 'Article'],
  ['PERIODICAL_ISSUE', 'Periodical issue'],
  ['BOOK_EXCERPT', 'Book extract'],
  ['COMMENTARY', 'Commentary'],
  ['BULLETIN', 'Bulletin'],
  ['DEVOTIONAL', 'Devotional'],
  ['INTERVIEW', 'Interview'],
  ['OTHER', 'Something else'],
] as const

const LICENSES = [
  ['PERMISSION_GRANTED', 'We keep our copyright and grant MyVow permission'],
  ['PUBLIC_DOMAIN', 'It is in the public domain'],
  ['CC_BY', 'Creative Commons Attribution (CC BY)'],
  ['CC_BY_SA', 'Creative Commons Attribution-ShareAlike'],
  ['CC_BY_NC', 'Creative Commons Attribution-NonCommercial'],
  ['CC_BY_NC_SA', 'Creative Commons Attribution-NonCommercial-ShareAlike'],
  ['CUSTOM', 'Other terms, described below'],
] as const

const BASES = [
  ['OWN_WORK', 'It is our own work'],
  ['WORK_FOR_HIRE', 'Someone we employed or commissioned produced it for us'],
  ['WRITTEN_PERMISSION', 'We have the rights holder&apos;s written permission'],
  ['ESTATE_PERMISSION', "We have the author's estate or family's permission"],
  ['PUBLIC_DOMAIN', 'It is out of copyright'],
  ['OPEN_LICENSE', 'It was published under an open licence'],
] as const

const AUTHOR_ROLES = [
  ['PREACHER', 'Preacher'],
  ['WRITER', 'Writer'],
  ['TEACHER', 'Teacher'],
  ['EDITOR', 'Editor'],
  ['TRANSLATOR', 'Translator'],
  ['COMPILER', 'Compiler'],
  ['SPEAKER', 'Speaker'],
] as const

interface AuthorRow {
  displayName: string
  role: string
  deathYear: string
  isDeceased: boolean
}

/**
 * Contributing one item.
 *
 * Two steps on purpose. The form collects what the material is, who wrote it
 * and what may be done with it; then the server builds the permission wording
 * from its own view of those facts and the contributor reads the exact
 * sentences they are agreeing to -- including the ones that say what is NOT
 * permitted -- before anything is uploaded.
 *
 * A one-step version would have to show the wording before the facts that go
 * into it are known, which means showing a template. A template is not what
 * anyone agreed to, and the stored record would say it was.
 */
export function ContributeForm({
  contributorId,
  canGrant,
  categories,
  onDone,
}: {
  contributorId: string
  canGrant: boolean
  categories: CategoryOption[]
  onDone: () => void
}) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [resourceType, setResourceType] = useState<string>('SERMON')
  const [issuedOn, setIssuedOn] = useState('')
  const [eventName, setEventName] = useState('')
  const [citation, setCitation] = useState('')
  const [licenseKind, setLicenseKind] = useState<string>('PERMISSION_GRANTED')
  const [rightsBasis, setRightsBasis] = useState<string>('OWN_WORK')
  const [licenseNote, setLicenseNote] = useState('')
  const [permissions, setPermissions] = useState<GrantPermissions>({ ...NO_PERMISSIONS })
  const [authors, setAuthors] = useState<AuthorRow[]>([
    { displayName: '', role: 'PREACHER', deathYear: '', isDeceased: false },
  ])
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [grantedByName, setGrantedByName] = useState('')
  const [grantedByTitle, setGrantedByTitle] = useState('')
  const [attributionText, setAttributionText] = useState('')
  const [embargoUntil, setEmbargoUntil] = useState('')

  const authorNames = authors.map((a) => a.displayName.trim()).filter(Boolean)

  function toggle(key: keyof GrantPermissions) {
    setPermissions((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      // Quotation without indexing is incoherent -- the database refuses it --
      // so ticking it turns indexing on rather than leaving the contributor to
      // discover the refusal after they have filled the rest in.
      if (key === 'allowQuotation' && next.allowQuotation) next.allowIndexing = true
      if (key === 'allowIndexing' && !next.allowIndexing) next.allowQuotation = false
      return next
    })
  }

  async function requestTerms() {
    setStatus({ kind: 'loadingTerms' })
    try {
      const res = await fetch(`/api/knowledge/contributors/${contributorId}/resources/terms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          authorNames,
          licenseKind,
          rightsBasis,
          permissions,
          attributionText: attributionText || undefined,
          issuedOn: issuedOn || undefined,
        }),
      })
      const payload = (await res.json().catch(() => null)) as
        | { termsText?: string; termsHash?: string; attributionText?: string; error?: string }
        | null
      if (!res.ok || !payload?.termsText || !payload.termsHash) {
        setStatus({ kind: 'error', message: payload?.error ?? 'The permission wording could not be prepared.' })
        return
      }
      setStatus({
        kind: 'review',
        termsText: payload.termsText,
        termsHash: payload.termsHash,
        attributionText: payload.attributionText ?? '',
      })
    } catch {
      setStatus({ kind: 'error', message: 'The permission wording could not be prepared.' })
    }
  }

  async function submit(termsText: string, termsHash: string) {
    setStatus({ kind: 'sending' })
    const form = new FormData()
    form.set('title', title)
    if (summary) form.set('summary', summary)
    form.set('resourceType', resourceType)
    if (issuedOn) form.set('issuedOn', issuedOn)
    if (eventName) form.set('eventName', eventName)
    if (citation) form.set('citation', citation)
    form.set('licenseKind', licenseKind)
    form.set('rightsBasis', rightsBasis)
    if (licenseNote) form.set('licenseNote', licenseNote)
    for (const [key, value] of Object.entries(permissions)) form.set(key, String(value))
    form.set(
      'authors',
      JSON.stringify(
        authors
          .filter((a) => a.displayName.trim())
          .map((a) => ({
            displayName: a.displayName.trim(),
            role: a.role,
            deathYear: a.deathYear ? Number(a.deathYear) : undefined,
            isDeceased: a.isDeceased,
          }))
      )
    )
    for (const slug of picked) form.append('categories', slug)
    if (attributionText) form.set('attributionText', attributionText)
    if (embargoUntil) form.set('embargoUntil', embargoUntil)
    form.set('grantedByName', grantedByName)
    if (grantedByTitle) form.set('grantedByTitle', grantedByTitle)
    form.set('termsText', termsText)
    form.set('termsHash', termsHash)
    form.set('acknowledged', 'true')
    if (file) form.set('file', file)
    else form.set('text', text)

    try {
      const res = await fetch(`/api/knowledge/contributors/${contributorId}/resources`, {
        method: 'POST',
        body: form,
      })
      const payload = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        setStatus({ kind: 'error', message: payload?.error ?? 'The upload failed. Please try again.' })
        return
      }
      setStatus({ kind: 'done' })
      onDone()
    } catch {
      setStatus({ kind: 'error', message: 'The upload was not sent. Check your connection and try again.' })
    }
  }

  if (!canGrant) {
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        Your role on this account can upload once an owner has granted permissions, but granting
        them is an owner&apos;s act. Ask an owner of this account to add the material.
      </p>
    )
  }

  if (status.kind === 'done') {
    return (
      <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-4">
        <p className="flex items-center gap-2 font-semibold text-green-900">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          Saved as a draft
        </p>
        <p className="mt-1 text-sm text-green-900">
          Nothing has been processed yet. Check the details, then submit it for review.
        </p>
        <Button className="mt-3" variant="outline" onClick={() => setStatus({ kind: 'idle' })}>
          Add another
        </Button>
      </div>
    )
  }

  if (status.kind === 'review') {
    const { termsText, termsHash } = status
    return (
      <div className="space-y-4">
        <h3 className="font-serif text-xl text-slate-900">Read what you are granting</h3>
        <p className="text-sm text-slate-700">
          This is the exact wording that will be stored with your name against it. Nothing has been
          uploaded yet.
        </p>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-800">
          {termsText}
        </pre>
        <div className="space-y-2">
          <Label htmlFor="grantedByName">Your name</Label>
          <Input
            id="grantedByName"
            value={grantedByName}
            onChange={(e) => setGrantedByName(e.target.value)}
            maxLength={200}
            required
          />
          <p className="text-xs text-slate-600">
            Recorded with the grant. &quot;Admin&quot; is not a record of anyone.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="grantedByTitle">Your role (optional)</Label>
          <Input
            id="grantedByTitle"
            value={grantedByTitle}
            onChange={(e) => setGrantedByTitle(e.target.value)}
            maxLength={200}
            placeholder="e.g. Elder, Archivist, Preaching minister"
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => submit(termsText, termsHash)}
            disabled={!grantedByName.trim()}
            className="btn-gradient"
          >
            I grant these permissions
          </Button>
          <Button variant="outline" onClick={() => setStatus({ kind: 'idle' })}>
            Back
          </Button>
        </div>
      </div>
    )
  }

  const ready = title.trim() && authorNames.length > 0 && (text.trim() || file)

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="title">Title</Label>
        <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="resourceType">What kind of material?</Label>
          <select
            id="resourceType"
            value={resourceType}
            onChange={(e) => setResourceType(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {RESOURCE_TYPES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="issuedOn">When was it preached or published?</Label>
          <Input id="issuedOn" type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
          <p className="text-xs text-slate-600">Not the date you are uploading it.</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="eventName">Event or series (optional)</Label>
          <Input
            id="eventName"
            value={eventName}
            onChange={(e) => setEventName(e.target.value)}
            maxLength={200}
            placeholder="e.g. Spiritual Sword Lectureship 1994"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="citation">Citation detail (optional)</Label>
          <Input
            id="citation"
            value={citation}
            onChange={(e) => setCitation(e.target.value)}
            maxLength={300}
            placeholder="e.g. Vol. 71 No. 4, page 12"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="summary">Description (optional)</Label>
        <Textarea id="summary" value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} maxLength={2000} />
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-900">Who wrote or preached it?</legend>
        <p className="text-sm text-slate-600">
          The author, not the contributor. If your library is contributing a sermon from 1953, the
          preacher is the author and your library is credited as the source.
        </p>
        {authors.map((author, i) => (
          <div key={i} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <Label htmlFor={`author-${i}`}>Name</Label>
              <Input
                id={`author-${i}`}
                value={author.displayName}
                onChange={(e) =>
                  setAuthors((prev) =>
                    prev.map((a, j) => (i === j ? { ...a, displayName: e.target.value } : a))
                  )
                }
                maxLength={200}
              />
            </div>
            <div>
              <Label htmlFor={`role-${i}`}>Their part</Label>
              <select
                id={`role-${i}`}
                value={author.role}
                onChange={(e) =>
                  setAuthors((prev) => prev.map((a, j) => (i === j ? { ...a, role: e.target.value } : a)))
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {AUTHOR_ROLES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor={`death-${i}`}>Year of death</Label>
              <Input
                id={`death-${i}`}
                value={author.deathYear}
                onChange={(e) =>
                  setAuthors((prev) =>
                    prev.map((a, j) => (i === j ? { ...a, deathYear: e.target.value } : a))
                  )
                }
                inputMode="numeric"
                maxLength={4}
                placeholder="if known"
              />
            </div>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setAuthors((prev) => [...prev, { displayName: '', role: 'PREACHER', deathYear: '', isDeceased: false }])
          }
        >
          Add another person
        </Button>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-900">The material</legend>
        <p className="text-sm text-slate-600">
          Upload a recording, a PDF, a Word (.docx) file or plain text, or paste the text.
        </p>
        <Input
          type="file"
          accept="audio/*,.txt,.md,.pdf,.docx,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <p className="text-xs text-slate-600">
          A scan or a photograph of a page has no text in it for us to read. If that is what you
          have, we will tell you and ask for the text instead -- we cannot read images yet.
        </p>
        <Label htmlFor="text" className="mt-3 block">
          Or paste the text
        </Label>
        <Textarea id="text" value={text} onChange={(e) => setText(e.target.value)} rows={6} disabled={Boolean(file)} />
      </fieldset>

      {categories.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-slate-900">File it under</legend>
          <p className="text-sm text-slate-600">
            Pick the subjects somebody looking for this would search for.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {categories.map((parent) => (
              <div key={parent.slug}>
                <p className="text-sm font-medium text-slate-900">{parent.label}</p>
                <ul className="mt-1 space-y-1">
                  {[{ slug: parent.slug, label: `${parent.label} (general)` }, ...parent.children].map(
                    (option) => (
                      <li key={option.slug}>
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            checked={picked.includes(option.slug)}
                            onChange={() =>
                              setPicked((prev) =>
                                prev.includes(option.slug)
                                  ? prev.filter((s) => s !== option.slug)
                                  : [...prev, option.slug]
                              )
                            }
                          />
                          {option.label}
                        </label>
                      </li>
                    )
                  )}
                </ul>
              </div>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className="space-y-3 rounded-lg border border-plum-200 bg-plum-50 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-900">Permissions</legend>
        <p className="text-sm text-slate-700">
          Every one of these is off until you turn it on. A grant that permits nothing means nobody
          can read the material, so allow at least the first.
        </p>
        <div className="space-y-3">
          {(Object.keys(PERMISSION_COPY) as (keyof GrantPermissions)[]).map((key) => (
            <label key={key} className="flex gap-3">
              <input
                type="checkbox"
                checked={permissions[key]}
                onChange={() => toggle(key)}
                className="mt-1 h-4 w-4"
              />
              <span>
                <span className="block text-sm font-medium text-slate-900">
                  {PERMISSION_COPY[key].label}
                </span>
                <span
                  className={
                    key === 'allowModelTraining'
                      ? 'block text-xs font-medium text-amber-900'
                      : 'block text-xs text-slate-600'
                  }
                >
                  {PERMISSION_COPY[key].detail}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="licenseKind">Licence</Label>
          <select
            id="licenseKind"
            value={licenseKind}
            onChange={(e) => setLicenseKind(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {LICENSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="rightsBasis">How are you entitled to grant it?</Label>
          <select
            id="rightsBasis"
            value={rightsBasis}
            onChange={(e) => setRightsBasis(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {BASES.map(([value, label]) => (
              <option key={value} value={value}>
                {label.replace('&apos;', "'")}
              </option>
            ))}
          </select>
        </div>
      </div>

      {licenseKind === 'CUSTOM' && (
        <div className="space-y-2">
          <Label htmlFor="licenseNote">Describe the terms</Label>
          <Textarea
            id="licenseNote"
            value={licenseNote}
            onChange={(e) => setLicenseNote(e.target.value)}
            rows={3}
            maxLength={1000}
          />
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="attributionText">Credit line (optional)</Label>
          <Input
            id="attributionText"
            value={attributionText}
            onChange={(e) => setAttributionText(e.target.value)}
            maxLength={300}
            placeholder="Left blank, we suggest one from the author and your name"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="embargoUntil">Hold it until (optional)</Label>
          <Input
            id="embargoUntil"
            type="date"
            value={embargoUntil}
            onChange={(e) => setEmbargoUntil(e.target.value)}
          />
          <p className="text-xs text-slate-600">Nothing is retrievable before this date.</p>
        </div>
      </div>

      {status.kind === 'error' && (
        <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{status.message}</p>
        </div>
      )}

      <Button
        onClick={requestTerms}
        disabled={!ready || status.kind === 'loadingTerms' || status.kind === 'sending'}
        size="lg"
        className="btn-gradient"
      >
        {status.kind === 'loadingTerms' ? 'Preparing...' : 'Read the permission wording'}
      </Button>
    </div>
  )
}
