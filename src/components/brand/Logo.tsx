import Image from 'next/image'
import { cn } from '@/lib/utils'

/**
 * MyVow brand mark — the gold "M" monogram in a gold-and-purple ring
 * (public/logo.png, source public/myvow logo.png).
 *
 * The source art is a photorealistic 3D render, so it is served as an
 * optimised raster rather than a vector: next/image emits WebP/AVIF at the
 * exact density each device needs, which is what actually makes it render well
 * on mobile. The whole icon set under public/icons is regenerated from the same
 * source (see scripts note below), so header, favicon, PWA and og:image all
 * share one mark.
 *
 * public/myvow-logo.svg is a scalable SVG that embeds the same raster, for
 * places that want a single resolution-independent asset.
 */
const MARK_SRC = '/icons/logo-512.png'

interface LogoMarkProps {
  className?: string
  /**
   * Intrinsic pixel width requested from the image optimiser. Set it to the
   * largest size this mark is displayed at; next/image handles 2x itself.
   */
  size?: number
  /** Kept for call-site compatibility; the mark carries its own background. */
  tone?: 'plum' | 'light'
  title?: string
  /** Only the header mark is above the fold; the rest can load lazily. */
  priority?: boolean
}

export function LogoMark({
  className,
  size = 96,
  title = 'MyVow',
  priority = false,
}: LogoMarkProps) {
  return (
    <Image
      src={MARK_SRC}
      alt={title}
      width={size}
      height={size}
      priority={priority}
      className={cn('shrink-0 rounded-[22%] object-contain', className)}
    />
  )
}

interface LogoProps {
  className?: string
  markClassName?: string
  /** 'plum' for light surfaces, 'light' for dark ones. */
  tone?: 'plum' | 'light'
  /** Small line under the wordmark, e.g. a tagline. */
  tagline?: string
  showWordmark?: boolean
}

/** Mark plus wordmark, as used in the header, footer and auth pages. */
export function Logo({
  className,
  markClassName,
  tone = 'plum',
  tagline,
  showWordmark = true,
}: LogoProps) {
  const onDark = tone === 'light'

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark tone={tone} className={cn('w-10 h-10', markClassName)} />
      {showWordmark && (
        <span className="leading-none">
          <span
            className={cn(
              'block font-serif text-xl md:text-2xl font-bold tracking-tight',
              onDark ? 'text-white' : 'text-mv-plum'
            )}
          >
            My<span className={onDark ? 'text-mv-rose' : 'text-mv-rose-ink'}>Vow</span>
          </span>
          {tagline && (
            <span
              className={cn(
                'block text-[10px] mt-0.5',
                onDark ? 'text-white/70' : 'text-mv-ink/65'
              )}
            >
              {tagline}
            </span>
          )}
        </span>
      )}
    </span>
  )
}
