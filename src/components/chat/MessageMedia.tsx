'use client'

/**
 * Renders a chat attachment (image / video / audio) served through the
 * authorised media route. Voice messages arrive as kind VOICE or AUDIO.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { ChatMessageKind } from './useChat'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'

export function MessageMedia({ mediaId, kind }: { mediaId: string; kind: Exclude<ChatMessageKind, 'TEXT'> }) {
  const src = `/api/media/objects/${mediaId}`
  if (kind === 'IMAGE') {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="Attachment shared in this conversation" className="rounded-lg max-h-64 max-w-full object-cover" />
  }
  if (kind === 'VIDEO') {
    return <CaptionedVideo mediaId={mediaId} aria-label="Video attachment" controls preload="metadata" className="rounded-lg max-h-64 max-w-full" />
  }
  // A voice note between two members; there is no caption format for audio.
  // eslint-disable-next-line jsx-a11y/media-has-caption
  return <audio src={src} controls preload="metadata" className="max-w-full" aria-label="Voice message" />
}
