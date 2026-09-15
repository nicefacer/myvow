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
} from 'lucide-react'

export interface SermonRow {
  id: string
  title: string
  preacher: string | null
  preachedOn: string | null
  sourceType: 'AUDIO' | 'TEXT'
  status: 'PENDING' | 'READY' | 'FAILED'
  takedownAt: string | null
  createdAt: string
  lastError: string | null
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
    if (!confirm('Are you sure you want to take down this sermon? It will delete all embeddings and transcripts.')) {
      return
    }

    try {
      const res = await fetch(`/api/church/${churchId}/sermons/${sermonId}/takedown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Admin requested removal from dashboard' }),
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
                Upload your pastor&apos;s marriage sermons. Our system automatically indexes them into an isolated vector sub-index, allowing the AI to quote your pastor&apos;s teachings directly to your congregation.
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-medium">
              <ShieldCheck className="h-3.5 w-3.5" /> Tenant Isolated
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
              <div>
                <label className="block text-xs font-medium text-slate-700">Sermon Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Covenant Loyalty in Hard Seasons"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Preacher Name</label>
                <input
                  type="text"
                  value={preacher}
                  onChange={(e) => setPreacher(e.target.value)}
                  placeholder="e.g. Pastor David"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Preached Date</label>
                <input
                  type="date"
                  value={preachedOn}
                  onChange={(e) => setPreachedOn(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </div>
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
              <div>
                <label className="block text-xs font-medium text-slate-700">Transcript Text *</label>
                <textarea
                  rows={5}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder="Paste past sermon transcript here. Our pipeline will clean, chunk, and embed this teaching..."
                  className="mt-1 w-full rounded-md border border-slate-300 p-3 text-xs focus:border-emerald-600 focus:outline-none font-mono"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700">Audio File (Max 25MB) *</label>
                <input
                  type="file"
                  accept="audio/*,.mp3,.m4a,.wav"
                  onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
                />
              </div>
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
                  <strong>Rights &amp; Privacy Confirmation:</strong> I confirm our church holds the necessary rights to upload this sermon material. I understand it will be indexed into our church&apos;s isolated vector index and quoted only to our registered congregation members.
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
                Active indexed sermons available for congregational AI guidance.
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
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sermons.map((sermon) => (
                    <tr key={sermon.id} className="hover:bg-slate-50/75">
                      <td className="py-3 px-3 font-medium text-slate-900">{sermon.title}</td>
                      <td className="py-3 px-3 text-slate-600">{sermon.preacher || '—'}</td>
                      <td className="py-3 px-3 text-slate-600 font-mono text-[11px]">{sermon.sourceType}</td>
                      <td className="py-3 px-3">
                        {sermon.takedownAt ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                            Taken Down
                          </span>
                        ) : sermon.status === 'READY' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Indexed &amp; Active
                          </span>
                        ) : sermon.status === 'FAILED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700" title={sermon.lastError || ''}>
                            <AlertCircle className="h-3 w-3" /> Failed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                            <Clock className="h-3 w-3" /> Processing...
                          </span>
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
