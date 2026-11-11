'use client'

import * as React from 'react'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function videoSrc(mediaId: string): string {
  return `/api/media/objects/${encodeURIComponent(mediaId)}`
}

export function captionsSrc(mediaId: string): string {
  return `/api/media/objects/${mediaId}/captions`
}

/**
 * Captions probed once per video per page view: a HEAD to the captions route
 * says whether a track exists, so a video without captions gets no empty
 * "English" option in the player.
 */
const probeCache = new Map<string, Promise<boolean>>()

function hasCaptions(mediaId: string): Promise<boolean> {
  let p = probeCache.get(mediaId)
  if (!p) {
    p = fetch(captionsSrc(mediaId), { method: 'HEAD', credentials: 'same-origin' })
      .then((r) => r.ok)
      .catch(() => false)
    probeCache.set(mediaId, p)
  }
  return p
}

/** Forget a cached probe after captions are added or removed. */
export function invalidateCaptions(mediaId: string) {
  probeCache.delete(mediaId)
}

type Props = Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src' | 'children'> & {
  /** The video's MediaObject id. */
  mediaId: string
  /** Shown in the player's captions menu. */
  captionsLabel?: string
  captionsLang?: string
  /** Bump to re-probe after the captions change. */
  captionsVersion?: number
}

/**
 * A <video> for an uploaded file, with its caption track when it has one
 * (WCAG 1.2.2). Every member-uploaded video in the app renders through this.
 */
export const CaptionedVideo = React.forwardRef<HTMLVideoElement, Props>(function CaptionedVideo(
  { mediaId, captionsLabel = 'Captions', captionsLang = 'en', captionsVersion = 0, ...video },
  ref,
) {
  const [captioned, setCaptioned] = React.useState(false)
  // Only real media ids can have captions; anything else is never probed.
  const valid = UUID_RE.test(mediaId)

  React.useEffect(() => {
    if (!valid) return
    let live = true
    if (captionsVersion) invalidateCaptions(mediaId)
    hasCaptions(mediaId).then((ok) => {
      if (live) setCaptioned(ok)
    })
    return () => {
      live = false
    }
  }, [mediaId, valid, captionsVersion])

  if (!mediaId) return null
  return (
    // The track is added once the probe confirms the video has captions.
    // eslint-disable-next-line jsx-a11y/media-has-caption
    <video ref={ref} src={videoSrc(mediaId)} {...video}>
      {captioned && (
        <track
          // A changed version forces the browser to fetch the new file.
          key={`${mediaId}-${captionsVersion}`}
          kind="captions"
          src={`${captionsSrc(mediaId)}${captionsVersion ? `?v=${captionsVersion}` : ''}`}
          srcLang={captionsLang}
          label={captionsLabel}
          default
        />
      )}
    </video>
  )
})
