'use client'

import { useState } from 'react'
import { Plus, Trash2, Award, BadgeCheck, FileText, UploadCloud, X } from 'lucide-react'
import { mediaUrl } from '@/components/course-builder/builder-api'

export interface CredentialRow {
  id: string
  kind: 'CERTIFICATION' | 'AWARD'
  title: string
  issuer: string | null
  issuedOn: string | null
  expiresOn: string | null
  referenceId: string | null
  description: string | null
  verified: boolean
  isPublished: boolean
  mediaObjectId: string | null
}

const blankForm = {
  kind: 'CERTIFICATION' as 'CERTIFICATION' | 'AWARD',
  title: '',
  issuer: '',
  issuedOn: '',
  expiresOn: '',
  referenceId: '',
  description: '',
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body?.error ?? 'Something went wrong.')
  }
  return res.json() as Promise<T>
}

/** Presign, PUT, complete — returns the MediaObject id. */
async function uploadProof(file: File, profileId: string): Promise<string> {
  const start = await api<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>(
    '/api/media/uploads',
    {
      method: 'POST',
      body: JSON.stringify({
        purpose: 'coach-credential-file',
        scopeId: profileId,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        originalName: file.name,
      }),
    }
  )
  const put = await fetch(start.uploadUrl, { method: 'PUT', headers: start.headers, body: file })
  if (!put.ok) throw new Error('Upload failed.')
  await api(`/api/media/uploads/${start.mediaId}/complete`, { method: 'POST' })
  return start.mediaId
}

export function CoachCredentials({
  initial,
  profileId,
}: {
  initial: CredentialRow[]
  profileId: string
}) {
  const [rows, setRows] = useState(initial)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(blankForm)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!form.title.trim()) {
      setError('A title is required.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { credential } = await api<{ credential: CredentialRow }>('/api/coach/credentials', {
        method: 'POST',
        body: JSON.stringify({
          kind: form.kind,
          title: form.title.trim(),
          issuer: form.issuer || null,
          issuedOn: form.issuedOn || null,
          expiresOn: form.expiresOn || null,
          referenceId: form.referenceId || null,
          description: form.description || null,
        }),
      })
      let created = credential
      if (file) {
        const mediaObjectId = await uploadProof(file, profileId)
        await api(`/api/coach/credentials/${credential.id}/proof`, {
          method: 'POST',
          body: JSON.stringify({ mediaObjectId }),
        })
        created = { ...credential, mediaObjectId }
      }
      setRows([...rows, created])
      setForm(blankForm)
      setFile(null)
      setAdding(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    if (!confirm('Delete this credential?')) return
    const res = await fetch(`/api/coach/credentials/${id}`, { method: 'DELETE' })
    if (res.ok) setRows(rows.filter((r) => r.id !== id))
  }

  const inputCls =
    'w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none'

  return (
    <div className="space-y-4">
      {rows.length === 0 && !adding && (
        <p className="text-sm text-slate-500">
          Add the certifications and awards you hold. They appear on your public profile, marked as
          self-reported until a MyVow admin verifies them.
        </p>
      )}

      {rows.length > 0 && (
        <div className="divide-y divide-slate-100">
          {rows.map((r) => (
            <div key={r.id} className="flex items-start gap-3 py-3">
              <div className="mt-0.5 text-plum-500">
                {r.kind === 'AWARD' ? <Award className="w-5 h-5" /> : <BadgeCheck className="w-5 h-5" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-slate-900">{r.title}</span>
                  {r.verified ? (
                    <span className="text-[11px] font-bold uppercase text-green-700 bg-green-50 px-2 py-0.5 rounded">
                      Verified
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold uppercase text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                      Self-reported
                    </span>
                  )}
                  {!r.isPublished && (
                    <span className="text-[11px] font-bold uppercase text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                      Hidden
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {[r.issuer, r.issuedOn ? new Date(r.issuedOn).getFullYear() : null].filter(Boolean).join(' · ')}
                </p>
                {r.mediaObjectId && (
                  <a
                    href={mediaUrl(r.mediaObjectId)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-plum-700 hover:text-plum-900 mt-1"
                  >
                    <FileText className="w-3.5 h-3.5" /> View proof
                  </a>
                )}
              </div>
              <button
                onClick={() => remove(r.id)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100"
                aria-label="Delete"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {adding ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex gap-2">
            {(['CERTIFICATION', 'AWARD'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setForm((f) => ({ ...f, kind: k }))}
                className={`rounded-full px-3 py-1.5 text-sm ${form.kind === k ? 'bg-plum-600 text-white' : 'bg-slate-100 text-slate-600'}`}
              >
                {k === 'CERTIFICATION' ? 'Certification' : 'Award'}
              </button>
            ))}
          </div>
          <input aria-label="Credential title" className={inputCls} placeholder="Title *" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          <input aria-label="Issuer" className={inputCls} placeholder="Issuer (e.g. Gottman Institute)" value={form.issuer} onChange={(e) => setForm((f) => ({ ...f, issuer: e.target.value }))} />
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">Issued on</span>
              <input type="date" className={inputCls} value={form.issuedOn} onChange={(e) => setForm((f) => ({ ...f, issuedOn: e.target.value }))} />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">Expires on</span>
              <input type="date" className={inputCls} value={form.expiresOn} onChange={(e) => setForm((f) => ({ ...f, expiresOn: e.target.value }))} />
            </label>
          </div>
          <input aria-label="Reference or licence number" className={inputCls} placeholder="Reference / licence number (optional)" value={form.referenceId} onChange={(e) => setForm((f) => ({ ...f, referenceId: e.target.value }))} />
          <textarea aria-label="Description" className={`${inputCls} min-h-[60px]`} placeholder="Description (optional)" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          <div>
            <label className="inline-flex items-center gap-2 text-sm text-plum-700 cursor-pointer">
              <UploadCloud className="w-4 h-4" />
              <span>{file ? file.name : 'Attach proof (image or PDF)'}</span>
              <input type="file" className="hidden" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {file && (
              <button onClick={() => setFile(null)} className="ml-2 text-slate-500 hover:text-rose-500" aria-label="Remove file">
                <X className="w-3.5 h-3.5 inline" />
              </button>
            )}
          </div>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <div className="flex items-center gap-2">
            <button onClick={submit} disabled={busy} className="rounded-xl bg-plum-600 px-4 py-2 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50">
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button onClick={() => { setAdding(false); setForm(blankForm); setFile(null); setError(null) }} className="rounded-xl px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-plum-700"
        >
          <Plus className="w-4 h-4" /> Add certification or award
        </button>
      )}
    </div>
  )
}
