'use client'

/**
 * Renders a chat attachment (image / video / audio) served through the
 * authorised media route. Voice messages arrive as kind VOICE or AUDIO.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { ChatMessageKind } from './useChat'

export function MessageMedia({ mediaId, kind }: { mediaId: string; kind: Exclude<ChatMessageKind, 'TEXT'> }) {
  const src = `/api/media/objects/${mediaId}`
  if (kind === 'IMAGE') {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="Attachment shared in this conversation" className="rounded-lg max-h-64 max-w-full object-cover" />
  }
  if (kind === 'VIDEO') {
    return <video src={src} controls preload="metadata" className="rounded-lg max-h-64 max-w-full" />
  }
  return <audio src={src} controls preload="metadata" className="max-w-full" aria-label="Voice message" />
}
