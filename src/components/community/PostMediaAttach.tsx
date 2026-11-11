'use client'

import { useRef, useState } from 'react'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'
import { CaptionUploader } from '@/components/media/CaptionUploader'

export type AttachedMedia = { id: string; kind: 'IMAGE' | 'VIDEO' }

const MAX_ATTACHMENTS = 10

/**
 * The presigned-upload dance for a community post's photo/video: POST
 * /api/media/uploads (purpose community-image|community-video, scopeId =
 * roomId) -> PUT the bytes straight to storage -> POST .../complete. Only
 * the resulting mediaIds are handed back to the caller via `onChange`; the
 * post itself is created separately (createCovenantCommunityPost re-verifies
 * every id server-side via assertCommunityMedia).
 */
export function PostMediaAttach({
  roomId,
  media,
  onChange,
}: {
  roomId: string
  media: AttachedMedia[]
  onChange: (media: AttachedMedia[]) => void
}) {
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  async function uploadOne(file: File): Promise<AttachedMedia> {
    const isVideo = file.type.startsWith('video/')
    const purpose = isVideo ? 'community-video' : 'community-image'

    const startRes = await fetch('/api/media/uploads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        purpose,
        scopeId: roomId,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        originalName: file.name,
      }),
    })
    if (!startRes.ok) {
      const body = await startRes.json().catch(() => ({}))
      throw new Error(body?.error || 'Could not start upload.')
    }
    const { mediaId, uploadUrl, headers } = await startRes.json()

    const putRes = await fetch(uploadUrl, { method: 'PUT', headers, body: file })
    if (!putRes.ok) throw new Error('Upload failed.')

    const completeRes = await fetch(`/api/media/uploads/${mediaId}/complete`, { method: 'POST' })
    if (!completeRes.ok) {
      const body = await completeRes.json().catch(() => ({}))
      throw new Error(body?.error || 'Could not finish upload.')
    }

    return { id: mediaId, kind: isVideo ? 'VIDEO' : 'IMAGE' }
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    setError(null)
    const room = MAX_ATTACHMENTS - media.length
    const picked = Array.from(files).slice(0, Math.max(room, 0))
    if (picked.length === 0) {
      setError(`You can attach up to ${MAX_ATTACHMENTS} files.`)
      return
    }
    setUploading(true)
    try {
      const uploaded: AttachedMedia[] = []
      for (const file of picked) {
        uploaded.push(await uploadOne(file))
      }
      onChange([...media, ...uploaded])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function remove(id: string) {
    onChange(media.filter((m) => m.id !== id))
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-mv-plum cursor-pointer hover:text-mv-rose-ink transition-colors">
          <ImagePlus className="w-4 h-4" />
          Attach photo/video
          <input
            ref={inputRef}
            type="file"
            accept="image/*,video/*"
            multiple
            className="hidden"
            disabled={uploading || media.length >= MAX_ATTACHMENTS}
            onChange={(e) => handleFiles(e.target.files)}
          />
        </label>
        {uploading && <Loader2 className="w-4 h-4 animate-spin text-mv-ink/65" />}
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {media.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {media.map((m) => (
            <div key={m.id} className="relative w-20 h-20 rounded-lg overflow-hidden border border-mv-plum/10 bg-mv-mist-soft">
              {m.kind === 'IMAGE' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/media/objects/${m.id}`} alt="" className="w-full h-full object-cover" />
              ) : (
                // A muted thumbnail of the attachment being composed; captions are added below.
                // eslint-disable-next-line jsx-a11y/media-has-caption
                <video src={`/api/media/objects/${m.id}`} muted aria-hidden="true" tabIndex={-1} className="w-full h-full object-cover" />
              )}
              <button
                type="button"
                onClick={() => remove(m.id)}
                aria-label="Remove attachment"
                className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      {media
        .filter((m) => m.kind !== 'IMAGE')
        .map((m, i) => (
          <div key={`cap-${m.id}`} className="rounded-lg border border-mv-plum/10 bg-white p-2">
            <p className="text-xs font-medium text-mv-ink/70">Video {i + 1}</p>
            <CaptionUploader mediaId={m.id} />
          </div>
        ))}
    </div>
  )
}

/** Read-only grid for rendering a post's already-attached media in the feed. */
export function PostMediaGrid({ media }: { media: AttachedMedia[] }) {
  if (media.length === 0) return null
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {media.map((m) => (
        <div key={m.id} className="w-28 h-28 rounded-xl overflow-hidden border border-mv-plum/10 bg-mv-mist-soft">
          {m.kind === 'IMAGE' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/media/objects/${m.id}`} alt="" className="w-full h-full object-cover" />
          ) : (
            <CaptionedVideo mediaId={m.id} controls aria-label="Video attachment" className="w-full h-full object-cover" />
          )}
        </div>
      ))}
    </div>
  )
}
