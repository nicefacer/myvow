'use client'

import * as React from 'react'
import { Loader2, Subtitles, Trash2 } from 'lucide-react'
import { captionsSrc, invalidateCaptions } from './CaptionedVideo'

const MAX_BYTES = 512 * 1024

/**
 * Add, replace or remove a video's captions (WebVTT or SRT). Shown to the
 * person who uploaded the video, or to a course's editors. The server parses
 * and cleans the file; its error message is shown as-is because it says which
 * line was wrong.
 */
export function CaptionUploader({
  mediaId,
  onChange,
  disabled,
  className,
}: {
  mediaId: string
  /** Called after captions are added or removed. */
  onChange?: (hasCaptions: boolean) => void
  disabled?: boolean
  className?: string
}) {
  const inputId = React.useId()
  const statusId = React.useId()
  const input = React.useRef<HTMLInputElement>(null)
  const [has, setHas] = React.useState<boolean | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  React.useEffect(() => {
    let live = true
    fetch(captionsSrc(mediaId), { method: 'HEAD', credentials: 'same-origin' })
      .then((r) => live && setHas(r.ok))
      .catch(() => live && setHas(false))
    return () => {
      live = false
    }
  }, [mediaId])

  async function upload(file: File) {
    setMessage(null)
    if (file.size > MAX_BYTES) {
      setMessage({ tone: 'error', text: 'That caption file is too large (maximum 512 KB).' })
      return
    }
    setBusy(true)
    try {
      const res = await fetch(captionsSrc(mediaId), {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: await file.text(),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMessage({ tone: 'error', text: payload?.error ?? 'The captions could not be saved. Please try again.' })
        return
      }
      invalidateCaptions(mediaId)
      setHas(true)
      setMessage({ tone: 'ok', text: `Captions added (${payload.cues} lines).` })
      onChange?.(true)
    } catch {
      setMessage({ tone: 'error', text: 'The captions could not be saved. Please try again.' })
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    setMessage(null)
    setBusy(true)
    try {
      const res = await fetch(captionsSrc(mediaId), { method: 'DELETE', credentials: 'same-origin' })
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}))
        setMessage({ tone: 'error', text: payload?.error ?? 'The captions could not be removed.' })
        return
      }
      invalidateCaptions(mediaId)
      setHas(false)
      setMessage({ tone: 'ok', text: 'Captions removed.' })
      onChange?.(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor={inputId}
          className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum focus-within:ring-2 focus-within:ring-mv-plum ${
            busy || disabled ? 'pointer-events-none opacity-60' : ''
          }`}
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Subtitles className="w-4 h-4" aria-hidden="true" />}
          {has ? 'Replace captions' : 'Add captions'}
          <input
            id={inputId}
            ref={input}
            type="file"
            accept=".vtt,.srt,text/vtt,application/x-subrip"
            className="sr-only"
            disabled={busy || disabled}
            aria-describedby={statusId}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void upload(f)
            }}
          />
        </label>
        {has && (
          <button
            type="button"
            onClick={() => void remove()}
            disabled={busy || disabled}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:text-red-700 disabled:opacity-60"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove captions
          </button>
        )}
      </div>
      <p id={statusId} className="mt-1 text-xs text-slate-500">
        {has === null ? 'Checking captions…' : has ? 'This video has captions.' : 'No captions yet. Upload a WebVTT (.vtt) or SubRip (.srt) file so people who are deaf or hard of hearing can follow along.'}
      </p>
      <p role="status" aria-live="polite" className={`text-xs ${message?.tone === 'error' ? 'text-red-700' : 'text-emerald-700'}`}>
        {message?.text}
      </p>
    </div>
  )
}
