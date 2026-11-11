import Image from 'next/image'

/**
 * Cross-fading photo collage for the homepage impact section.
 *
 * Pure CSS: every frame runs the same `family-fade` keyframes on a shared 24s
 * cycle, staggered by a quarter of it, so the stack rotates without any client
 * JavaScript. `prefers-reduced-motion` pins it to the first frame — see
 * globals.css.
 */

const FRAMES = [
  { src: '/family/angeli.jpg', alt: 'A family sharing a picnic and a board game in the park' },
  { src: '/family/gladys.jpg', alt: 'Parents and their children laughing together at home' },
  { src: '/family/khan.jpg', alt: 'A couple and their children close together outdoors' },
  { src: '/family/mercy.jpg', alt: 'A restored family spending an afternoon together' },
]

/** One full rotation, in seconds. Must match the `family-fade` keyframes. */
const CYCLE_SECONDS = 24

export function FamilyCollage() {
  return (
    <div className="relative aspect-square rounded-3xl overflow-hidden shadow-2xl glow-plum">
      {FRAMES.map((frame, i) => (
        <div
          key={frame.src}
          className="family-frame absolute inset-0 opacity-0"
          style={{
            animation: `family-fade ${CYCLE_SECONDS}s ease-in-out infinite`,
            animationDelay: `${(i * CYCLE_SECONDS) / FRAMES.length}s`,
          }}
        >
          <Image
            src={frame.src}
            alt={frame.alt}
            fill
            sizes="(min-width: 1024px) 560px, 100vw"
            className="object-cover"
            priority={i === 0}
          />
        </div>
      ))}

      {/* Keeps the white floating quote card readable where it overlaps. */}
      <div className="absolute inset-0 bg-gradient-to-t from-plum-950/60 via-transparent to-plum-950/10" />

      <div className="absolute bottom-5 left-5 right-5 flex items-center gap-2">
        {FRAMES.map((frame, i) => (
          <span
            key={frame.src}
            aria-hidden
            className="family-frame h-1 flex-1 rounded-full bg-white/80 opacity-0"
            style={{
              animation: `family-dot ${CYCLE_SECONDS}s ease-in-out infinite`,
              animationDelay: `${(i * CYCLE_SECONDS) / FRAMES.length}s`,
            }}
          />
        ))}
      </div>
    </div>
  )
}
