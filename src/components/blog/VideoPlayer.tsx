'use client'

import { useState } from 'react'
import { Play } from 'lucide-react'
import { videoEmbedUrl } from '@/lib/security/frame-sources'

/**
 * A MyVow video, watched on MyVow.
 *
 * Two decisions worth keeping:
 *
 * 1. CLICK TO PLAY. The page renders our own poster and no frame at all. The
 *    player is only mounted when the reader presses play, so a reader who
 *    scrolls past a video -- or who only reads the notes under it -- makes no
 *    request to the video host, and the host sets nothing in their browser.
 *    It is also materially faster: an embedded player is roughly a megabyte of
 *    third-party script before anybody has asked to watch anything.
 *
 * 2. THE EMBED STAYS IN THE PAGE. The privacy-variant player is used, with
 *    end-screen suggestions limited and host branding suppressed, so the
 *    video runs from beginning to end inside this article. (The player keeps
 *    its own small "watch on" link in the corner -- that is the host's chrome
 *    and cannot be removed from an embed by anyone. It is a link out, not a
 *    requirement to go there.)
 *
 * An unusable id renders the poster with no play control rather than an empty
 * frame, because video ids will eventually come from a row an editor typed.
 */
export function VideoPlayer({
  youtubeId,
  title,
  poster,
}: {
  youtubeId: string
  title: string
  poster?: string | null
}) {
  const [playing, setPlaying] = useState(false)
  const src = videoEmbedUrl(youtubeId)

  return (
    <figure className="not-prose my-0">
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-mv-plum shadow-lg">
        {playing && src ? (
          <iframe
            src={src}
            title={title}
            className="absolute inset-0 h-full w-full border-0"
            // `allow` is scoped to what a player needs; no camera, no microphone,
            // no geolocation, and no payment.
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : (
          <>
            {poster ? (
              // A plain img, not next/image: the poster comes from the same
              // image sources the blog roll uses and needs no optimiser.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover" />
            ) : null}
            <div className="absolute inset-0 bg-gradient-to-t from-mv-plum/85 via-mv-plum/40 to-mv-plum/20" />
            {src ? (
              <button
                type="button"
                onClick={() => setPlaying(true)}
                aria-label={`Play video: ${title}`}
                className="group absolute inset-0 flex flex-col items-center justify-center gap-4 text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-mv-rose/70"
              >
                <span className="flex h-20 w-20 items-center justify-center rounded-full bg-mv-rose/95 shadow-xl transition-transform duration-200 group-hover:scale-110">
                  <Play className="ml-1 h-9 w-9 text-mv-plum" fill="currentColor" />
                </span>
                <span className="max-w-xl px-6 text-center text-sm font-semibold uppercase tracking-[0.18em] text-white/90">
                  Watch on MyVow
                </span>
              </button>
            ) : (
              <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-white/80">
                This video is unavailable.
              </p>
            )}
          </>
        )}
      </div>
      <figcaption className="mt-3 text-xs text-mv-ink/55">
        {playing
          ? 'Playing on MyVow. Use the full-screen control at the bottom right for a bigger picture.'
          : 'Plays on this page. Nothing loads from the video host until you press play.'}
      </figcaption>
    </figure>
  )
}
