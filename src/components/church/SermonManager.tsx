'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  UploadCloud,
  FileAudio,
  FileText,
  CheckCircle2,
  AlertCircle,
  Clock,
  Trash2,
  RefreshCw,
  ShieldCheck,
  BookOpen,
} from 'lucide-react'
import type { SermonScriptureReport } from '@/lib/sermons/scripture-check'

export interface SermonRow {
  id: string
  title: string
  preacher: string | null
  preachedOn: string | null
  /**
   * What the pipeline did with it.
   *
   * DOCUMENT covers an extracted file -- a PDF, a Word document, a
   * presentation. This panel only UPLOADS audio and text, but it lists
   * everything the library holds, so the type has to admit a row this form
   * did not create. Narrowing it instead would mean a document uploaded
   * elsewhere was missing from the church's own list of what it holds, which
   * is the worst way to find out it exists.
   */
  sourceType: 'AUDIO' | 'TEXT' | 'DOCUMENT'
  status: 'PENDING' | 'READY' | 'FAILED'
  takedownAt: string | null
  createdAt: string
  lastError: string | null
  /** Null when the sermon has no indexed passages to report on. */
  scripture: SermonScriptureReport | null
}

const FINDING_LABELS: Record<SermonScriptureReport['findings'][number]['kind'], string> = {
  WORDING_MISMATCH: 'Wording does not match the World English Bible',
  NONEXISTENT_REFERENCE: 'This verse reference does not exist',
  UNRESOLVED_CITATION: 'Not a recognised Bible reference',
}

interface SermonManagerProps {
  churchId: string
  initialSermons?: SermonRow[]
}

export function SermonManager({ churchId, initialSermons = [] }: SermonManagerProps) {
  const [sermons, setSermons] = useState<SermonRow[]>(initialSermons)
  const [isLoading, setIsLoading] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  // Upload Form State
  const [title, setTitle] = useState('')
  const [preacher, setPreacher] = useState('')
  const [preachedOn, setPreachedOn] = useState('')
  const [sourceType, setSourceType] = useState<'AUDIO' | 'TEXT'>('TEXT')
  const [transcript, setTranscript] = useState('')
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [reviewOpen, setReviewOpen] = useState<string | null>(null)

  // Terms Attestation State
  const [terms, setTerms] = useState<{
    termsText: string
    termsHash: string
    termsVersion: number
  } | null>(null)

  const fetchSermons = useCallback(async () => {
    try {
      setIsLoading(true)
      const res = await fetch(`/api/church/${churchId}/sermons`)
      if (!res.ok) throw new Error('Failed to load sermons')
      const data = await res.json()
      setSermons(data.sermons || [])
    } catch (err) {
      console.error(err)
    } finally {
      setIsLoading(false)
    }
  }, [churchId])

  // Fetch terms on mount
  useEffect(() => {
    async function loadTerms() {
      try {
        const res = await fetch(`/api/church/${churchId}/sermons/terms`)
        if (res.ok) {
          const data = await res.json()
          setTerms(data)
        }
      } catch (err) {
        console.error('Failed to load sermon terms', err)
      }
    }
    void loadTerms()
    if (initialSermons.length === 0) {
      void fetchSermons()
    }
  }, [churchId, fetchSermons, initialSermons.length])

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)

    if (!terms) {
      setError('Rights confirmation terms are loading. Please try again.')
      return
    }
    if (!acknowledged) {
      setError('Please acknowledge the copyright and rights confirmation before uploading.')
      return
    }
    if (!title.trim()) {
      setError('Please provide a sermon title.')
      return
    }
    if (sourceType === 'TEXT' && !transcript.trim()) {
      setError('Please enter or paste the sermon transcript.')
      return
    }
    if (sourceType === 'AUDIO' && !audioFile) {
      setError('Please select an audio file to upload.')
      return
    }

    try {
      setIsSubmitting(true)
      const formData = new FormData()
      formData.set('title', title.trim())
      if (preacher.trim()) formData.set('preacher', preacher.trim())
      if (preachedOn) formData.set('preachedOn', preachedOn)
      formData.set('termsText', terms.termsText)
      formData.set('termsHash', terms.termsHash)
      formData.set('acknowledged', 'true')

      if (sourceType === 'AUDIO' && audioFile) {
        formData.set('audio', audioFile)
      } else {
        formData.set('transcript', transcript.trim())
      }

      const res = await fetch(`/api/church/${churchId}/sermons`, {
        method: 'POST',
        body: formData,
      })

      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json.error || 'Failed to upload sermon.')
      }

      setSuccess('Sermon submitted successfully and queued for indexing.')
      setTitle('')
      setPreacher('')
      setPreachedOn('')
      setTranscript('')
      setAudioFile(null)
      setAcknowledged(false)
      await fetchSermons()
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleTakedown(sermonId: string) {
    if (!confirm('Take down this sermon? This deletes its transcript, its search index and any stored recording.')) {
      return
    }

    try {
      const res = await fetch(`/api/church/${churchId}/sermons/${sermonId}/takedown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The route requires a requester. This is the church removing its own
        // sermon, not a rights-holder claim, so it records no strike.
        body: JSON.stringify({
          reason: 'Admin requested removal from dashboard',
          requester: 'Church administrator (dashboard)',
          isInfringementClaim: false,
        }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        throw new Error(json.error || 'Takedown failed.')
      }
      await fetchSermons()
    } catch (err: any) {
      alert(err.message || 'Takedown failed.')
    }
  }

  return (
    <div className="space-y-6">
      {/* Upload Sermon Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <UploadCloud className="h-5 w-5 text-emerald-700" />
                Church Sermon-to-Data Pipeline
              </CardTitle>
              <CardDescription className="text-xs">
                Upload your pastor&apos;s marriage sermons. They are indexed for your church only. When one of your members asks ChatRestore something a passage speaks to, it may quote or cite that passage, naming the sermon and preacher. Scripture in a sermon is checked against the World English Bible first, and any sentence we cannot verify is left out.
              </CardDescription>
            </div>
            <div
              className="flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-medium"
              title="Every search is filtered to your church, so your sermons are only used in answers to your own members."
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Searched for your members only
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {error && (
            <div className="mb-4 rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="mb-4 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700 border border-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
              <span>{success}</span>
            </div>
          )}

          <form onSubmit={handleUpload} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Sermon Title *</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Covenant Loyalty in Hard Seasons"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Preacher Name</span>
                <input
                  type="text"
                  value={preacher}
                  onChange={(e) => setPreacher(e.target.value)}
                  placeholder="e.g. Pastor David"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Preached Date</span>
                <input
                  type="date"
                  value={preachedOn}
                  onChange={(e) => setPreachedOn(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </label>
            </div>

            {/* Source Type Selector */}
            <div className="flex gap-4 pt-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="sourceType"
                  checked={sourceType === 'TEXT'}
                  onChange={() => setSourceType('TEXT')}
                  className="text-emerald-600"
                />
                <FileText className="h-4 w-4 text-slate-500" />
                Paste Transcript
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="sourceType"
                  checked={sourceType === 'AUDIO'}
                  onChange={() => setSourceType('AUDIO')}
                  className="text-emerald-600"
                />
                <FileAudio className="h-4 w-4 text-slate-500" />
                Upload Audio (.mp3, .m4a, .wav)
              </label>
            </div>

            {sourceType === 'TEXT' ? (
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Transcript Text *</span>
                <textarea
                  rows={5}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder="Paste past sermon transcript here. Our pipeline will clean, chunk, and embed this teaching..."
                  className="mt-1 w-full rounded-md border border-slate-300 p-3 text-xs focus:border-emerald-600 focus:outline-none font-mono"
                />
              </label>
            ) : (
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Audio File (Max 25MB) *</span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.m4a,.wav"
                  onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
                />
              </label>
            )}

            {/* Copyright & Rights Attestation */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-slate-700 leading-relaxed">
                  <strong>Rights &amp; Privacy Confirmation:</strong> I confirm our church holds the necessary rights to upload this sermon material. I understand it will be indexed for our church only and quoted only in answers to people with an active membership in our church.
                </span>
              </label>
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs px-4 py-2"
            >
              {isSubmitting ? 'Uploading & Queuing...' : 'Upload & Ingest Sermon'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Sermons Library Table Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Church Sermon Library</CardTitle>
              <CardDescription className="text-xs">
                Every sermon your church has uploaded, whether ChatRestore can draw on it, and whether its scripture checked out.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchSermons}
              disabled={isLoading}
              className="text-xs gap-1"
            >
              <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {sermons.some((s) => s.scripture?.status === 'NEEDS_REVIEW') && (
            <div className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 border border-amber-200">
              <p className="font-medium">Some sermons contain scripture we could not verify.</p>
              <p className="mt-1 leading-relaxed">
                We check every Bible quotation and reference against the World English Bible. Where one does not
                match, that sentence is left out when ChatRestore draws on the sermon; the rest of the sermon is still
                used. Your members are not told. To restore a sentence, take the sermon down and upload a corrected
                transcript.
              </p>
            </div>
          )}
          {sermons.length === 0 ? (
            <p className="text-xs text-slate-500 italic py-4 text-center">
              No sermons uploaded yet. Upload a sermon above to ground ChatRestore in your pastor&apos;s teachings.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-medium">
                    <th className="py-2.5 px-3">Title</th>
                    <th className="py-2.5 px-3">Preacher</th>
                    <th className="py-2.5 px-3">Format</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Scripture check</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sermons.map((sermon) => (
                    <React.Fragment key={sermon.id}>
                    <tr className="hover:bg-slate-50/75">
                      <td className="py-3 px-3 font-medium text-slate-900">{sermon.title}</td>
                      <td className="py-3 px-3 text-slate-600">{sermon.preacher || 'Not given'}</td>
                      <td className="py-3 px-3 text-slate-600 font-mono text-[11px]">{sermon.sourceType}</td>
                      <td className="py-3 px-3">
                        {sermon.takedownAt ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            Taken Down
                          </span>
                        ) : sermon.status === 'READY' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Indexed &amp; Active
                          </span>
                        ) : sermon.status === 'FAILED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700" title={sermon.lastError || ''}>
                            <AlertCircle className="h-3 w-3" /> Failed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                            <Clock className="h-3 w-3" /> Processing...
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {!sermon.scripture || sermon.takedownAt ? (
                          <span className="text-slate-500">Not indexed</span>
                        ) : sermon.scripture.status === 'NEEDS_REVIEW' ? (
                          <button
                            type="button"
                            onClick={() => setReviewOpen(reviewOpen === sermon.id ? null : sermon.id)}
                            aria-expanded={reviewOpen === sermon.id}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                          >
                            <BookOpen className="h-3 w-3" />
                            {sermon.scripture.totalFindings} to review
                          </button>
                        ) : sermon.scripture.status === 'PENDING' ? (
                          <span className="text-[11px] text-slate-500">Not checked yet</span>
                        ) : (
                          <span className="text-[11px] text-emerald-700">No problems found</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-500">
                        {new Date(sermon.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-3 text-right">
                        {!sermon.takedownAt && (
                          <button
                            onClick={() => handleTakedown(sermon.id)}
                            className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:text-red-800 transition"
                            title="Take down sermon"
                          >
                            <Trash2 className="h-3 w-3" /> Takedown
                          </button>
                        )}
                      </td>
                    </tr>
                    {reviewOpen === sermon.id && sermon.scripture?.status === 'NEEDS_REVIEW' && (
                      <tr className="bg-amber-50/40">
                        <td colSpan={7} className="px-3 pb-3 pt-1">
                          <ul className="space-y-2">
                            {sermon.scripture.findings.map((f) => (
                              <li key={`${f.kind}|${f.citation}|${f.excerpt}`} className="text-[11px] text-slate-700">
                                <span className="font-medium text-slate-900">{f.citation}</span>
                                {' - '}
                                {FINDING_LABELS[f.kind]}
                                <blockquote className="mt-0.5 border-l-2 border-amber-300 pl-2 text-slate-600">
                                  {f.excerpt}
                                </blockquote>
                              </li>
                            ))}
                          </ul>
                          {sermon.scripture.totalFindings > sermon.scripture.findings.length && (
                            <p className="mt-2 text-[11px] text-slate-500">
                              Showing {sermon.scripture.findings.length} of {sermon.scripture.totalFindings}.
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
