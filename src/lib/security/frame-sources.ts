/**
 * Where the browser is allowed to open an <iframe> -- the CSP `frame-src`
 * list -- and the one embed URL this app builds.
 *
 * One source of truth for both sides, the same arrangement as
 * src/lib/security/image-sources.ts: src/middleware.ts builds `frame-src`
 * from frameSrcHostList(), and the blog video player builds its src with
 * videoEmbedUrl(). An embed pointed at any other host would be written into
 * the page and then silently blocked by the policy.
 *
 * Why there is a frame-src at all: the policy's `default-src 'self'` would
 * otherwise block every frame, and the MyVow video library plays on MyVow
 * pages. The embed is deliberately narrow:
 *
 * - The privacy variant of the player (`youtube-nocookie.com`) is used, which
 *   does not write its usual tracking cookies before playback.
 * - The frame is only inserted into the page when the reader presses play
 *   (see src/components/blog/VideoPlayer.tsx), so a reader who scrolls past a
 *   video never makes a request to the video host at all.
 * - `www.youtube.com` is listed as well because the privacy player serves a
 *   few videos by redirecting to the standard host; without it those videos
 *   show an empty frame and a console CSP violation rather than a player.
 * - Neither origin is allowed for anything other than frames. Thumbnails come
 *   from MyVow's own image sources, so the blog roll makes no request to a
 *   video host.
 *
 * Edge-safe (imported by the middleware): no Node APIs, no Prisma, no React.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this
 * repository.
 */

/** The privacy-variant player origin. Embeds are built against this one. */
export const VIDEO_EMBED_ORIGIN = 'https://www.youtube-nocookie.com'

/** The standard player origin. Present only because the privacy one redirects to it. */
export const VIDEO_FALLBACK_ORIGIN = 'https://www.youtube.com'

/** The origins in `frame-src`, after 'self'. */
export function frameSrcHostList(): string[] {
  return [VIDEO_EMBED_ORIGIN, VIDEO_FALLBACK_ORIGIN]
}

/** An 11-character video id. The only shape that is ever put in an embed URL. */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

/**
 * The embed URL for one video, or null if the id is not a video id.
 *
 * Returning null rather than throwing matters: ids will eventually come from
 * a database row an editor typed, and a bad row should cost that one player
 * rather than the whole article page.
 *
 * The parameters, and why each is there:
 * - `autoplay=1`   the reader has already pressed play on our own poster.
 * - `rel=0`        end-of-video suggestions stay within the same channel
 *                  instead of offering the whole site.
 * - `modestbranding=1` suppresses the host logo in the control bar.
 * - `playsinline=1` plays inside the page on iOS rather than taking over the
 *                  screen, which is the whole point of watching it here.
 * - `iv_load_policy=3` no annotation overlays.
 */
export function videoEmbedUrl(videoId: string): string | null {
  if (!VIDEO_ID.test(videoId)) return null
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    iv_load_policy: '3',
  })
  return `${VIDEO_EMBED_ORIGIN}/embed/${videoId}?${params.toString()}`
}

/** The canonical watch URL, for structured data that asks for one. */
export function videoWatchUrl(videoId: string): string | null {
  if (!VIDEO_ID.test(videoId)) return null
  return `${VIDEO_FALLBACK_ORIGIN}/watch?v=${videoId}`
}
