import { cn } from '@/lib/utils'

/**
 * MyVow brand mark — a wedding ring set inside a rounded rectangle.
 *
 * Rendered inline (rather than as an <img>) so it inherits the brand palette
 * and stays crisp at any size. `tone` picks the treatment for the surface it
 * sits on: the plum rectangle on light backgrounds, an outlined version on
 * dark ones.
 */

interface LogoMarkProps {
  className?: string
  tone?: 'plum' | 'light'
  title?: string
}

export function LogoMark({ className, tone = 'plum', title = 'MyVow' }: LogoMarkProps) {
  const onDark = tone === 'light'

  return (
    <svg
      viewBox="0 0 64 64"
      className={cn('shrink-0', className)}
      role="img"
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      <title>{title}</title>

      {/* Rectangle */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill={onDark ? 'rgba(255,255,255,0.08)' : '#660033'}
      />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="14.25"
        fill="none"
        stroke="#E673AC"
        strokeOpacity={onDark ? 0.55 : 0.35}
        strokeWidth="1.5"
      />

      {/* Ring band */}
      <circle cx="32" cy="39" r="13" fill="none" stroke="#E673AC" strokeWidth="4.5" />
      <circle
        cx="32"
        cy="39"
        r="13"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.28"
        strokeWidth="1.1"
      />

      {/* Prongs */}
      <path
        d="M27.6 27.4 L31.1 22.4 M36.4 27.4 L32.9 22.4"
        stroke="#E673AC"
        strokeWidth="2.1"
        strokeLinecap="round"
      />

      {/* Solitaire diamond */}
      <path d="M32 10.5 L38.6 17.2 L32 25.2 L25.4 17.2 Z" fill="#F6C2DC" />
      <path d="M32 10.5 L38.6 17.2 L32 17.2 Z" fill="#ffffff" fillOpacity="0.75" />
      <path d="M25.4 17.2 L38.6 17.2 L32 25.2 Z" fill="#E673AC" fillOpacity="0.55" />
    </svg>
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
            My<span className="text-mv-rose">Vow</span>
          </span>
          {tagline && (
            <span
              className={cn(
                'block text-[10px] mt-0.5',
                onDark ? 'text-white/50' : 'text-mv-ink/45'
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
