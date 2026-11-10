'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

type Paragraph = string | { html: string }
type Slide = {
  kind: 'intro' | 'doctrine'
  eyebrow?: string
  title: string
  paragraphs: Paragraph[]
}

// Content is verbatim from the doctrine document — do not add or remove.
// Bold is preserved via a small inline-HTML segment on the affected paragraphs.
const slides: Slide[] = [
  {
    kind: 'intro',
    eyebrow: 'Statement of Doctrine',
    title: 'Our Core Beliefs',
    paragraphs: [
      'These are the core beliefs that guide our faith, teaching, and ministry. While we hold firmly to these essential doctrines, we are willing to work with anyone who shares common ground with us and respects these foundational beliefs.',
    ],
  },
  {
    kind: 'doctrine',
    eyebrow: 'One · The Almighty God',
    title: 'The Almighty God',
    paragraphs: [
      'We believe that God has made Himself known to humanity in several ways (Hebrews 1:1-3).',
      { html: 'He has revealed Himself through <strong>creation</strong>, which testifies to His existence and power (Psalm 19; Romans 1:19–20). He has revealed Himself most fully through <strong>Jesus Christ</strong>, who came in the flesh (John 1:1, 14; Colossians 1:15; Hebrews 1:2–3). He has also revealed His will through <strong>the Scriptures</strong>.' },
      { html: 'We believe in one God who exists eternally in three distinct Persons: <strong>God the Father, God the Son, and God the Holy Spirit</strong>.' },
    ],
  },
  {
    kind: 'doctrine',
    eyebrow: 'Two · God the Father',
    title: 'God the Father',
    paragraphs: [
      'We believe that God the Father is the Creator of heaven and earth (Genesis 1:1) and the source of all things, including our relationship with Him through Jesus Christ (1 Corinthians 8:6).',
    ],
  },
  {
    kind: 'doctrine',
    eyebrow: 'Three · God the Son',
    title: 'God the Son — Jesus Christ',
    paragraphs: [
      'We believe that Jesus Christ is the eternal Son of God and the second Person of the Trinity (John 1:1–4, 14, 18).',
      'Jesus was conceived by the Holy Spirit (Matthew 1:18) and born of a virgin, Mary (Luke 1:26–27, 34). He is fully God and fully human (Hebrews 2:17; 1 John 5:20).',
      'Jesus lived a completely sinless life (2 Corinthians 5:21). Yet, He willingly suffered and died on the cross for our sins and was buried (John 19; 1 Peter 2:24; 3:18).',
      'On the third day, He physically rose from the dead (Mark 16:6). He then ascended into heaven (Luke 24:51; Acts 1:9) and is seated at the right hand of God the Father (Hebrews 10:12).',
      'We believe that Jesus Christ will physically return one day to judge the living and the dead (John 5:26–29; Acts 1:11).',
    ],
  },
  {
    kind: 'doctrine',
    eyebrow: 'Four · God the Holy Spirit',
    title: 'God the Holy Spirit',
    paragraphs: [
      'We believe that the Holy Spirit is the Helper sent by God to work in the lives of believers (John 15:26).',
      'The Holy Spirit gives new life to believers (John 6:63), brings us into fellowship with God (1 John 4:13), and dwells within us (1 Corinthians 3:16). He guides us into all truth (John 16:13), transforms us to become more like Christ (Galatians 5:22–25), and equips each believer with gifts and abilities for service and every good work (1 Corinthians 12:7–11; 2 Timothy 3:16–17).',
    ],
  },
  {
    kind: 'doctrine',
    eyebrow: 'Five · The Bible',
    title: 'The Bible',
    paragraphs: [
      'We believe that the Bible is the inspired, authoritative, and trustworthy Word of God. It is given to teach us, correct us, guide us, and train us to live righteous lives (2 Timothy 3:16).',
    ],
  },
  {
    kind: 'doctrine',
    eyebrow: 'Six · Mankind',
    title: 'Mankind',
    paragraphs: [
      { html: 'We believe that God created humanity—<strong>male and female—in His own image</strong> (Genesis 1:27).' },
      'Every human being therefore has inherent dignity, worth, and value before God. Humanity was created to reflect God’s character, live according to His ways, care for His creation, and fulfill the purpose He has given us in the world (Genesis 1:28).',
    ],
  },
]

export function StatementOfFaithSlides() {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const [index, setIndex] = useState(0)

  function goTo(next: number) {
    const el = scrollerRef.current
    if (!el) return
    const clamped = Math.max(0, Math.min(slides.length - 1, next))
    const child = el.children[clamped] as HTMLElement | undefined
    child?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' })
  }

  // Keyboard nav
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goTo(index + 1) }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp')   { e.preventDefault(); goTo(index - 1) }
      if (e.key === 'Home')                              { e.preventDefault(); goTo(0) }
      if (e.key === 'End')                               { e.preventDefault(); goTo(slides.length - 1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index])

  // Track active slide as the user swipes/scrolls
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let raf = 0
    function onScroll() {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        if (!el) return
        const width = el.clientWidth
        const next = Math.round(el.scrollLeft / width)
        setIndex((prev) => (prev !== next ? next : prev))
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <div className="relative w-full h-[100dvh] bg-mv-plum text-mv-mist overflow-hidden">
      {/* Scroller — one slide per viewport, snap to center. Vertical scroll allowed INSIDE each slide. */}
      <div
        ref={scrollerRef}
        className="flex h-full w-full overflow-x-auto overflow-y-hidden snap-x snap-mandatory scroll-smooth"
        style={{ scrollbarWidth: 'none' }}
        role="region"
        // Focusable so keyboard users can scroll it with the arrow keys.
        tabIndex={0}
        aria-roledescription="carousel"
        aria-label="Statement of Faith slides"
      >
        {slides.map((slide, i) => (
          <section
            key={i}
            className="relative flex-none w-full h-full snap-center snap-always flex items-center justify-center px-5 sm:px-10 md:px-16"
            aria-label={`${slide.title} — slide ${i + 1} of ${slides.length}`}
          >
            {/* Decorative background dots + gradient */}
            <div className="absolute inset-0 pattern-dots opacity-[0.05] pointer-events-none" />
            <div className="absolute -top-24 -right-24 w-[420px] h-[420px] rounded-full bg-mv-rose/15 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-24 -left-24 w-[520px] h-[520px] rounded-full bg-mv-blush/10 blur-3xl pointer-events-none" />

            {/* Card */}
            <div className="relative w-full max-w-3xl mx-auto max-h-full overflow-y-auto py-16 sm:py-20">
              <div className="text-xs sm:text-sm uppercase tracking-[0.25em] text-mv-rose-soft font-semibold mb-4">
                {slide.eyebrow}
              </div>
              <h2 className={
                (slide.kind === 'intro'
                  ? 'font-serif text-4xl sm:text-5xl md:text-6xl'
                  : 'font-serif text-3xl sm:text-4xl md:text-5xl'
                ) + ' text-mv-mist leading-tight mb-6 sm:mb-8'
              }>
                {slide.title}
              </h2>
              <div className="space-y-4 text-base sm:text-lg leading-relaxed text-mv-mist/85">
                {slide.paragraphs.map((p, pi) =>
                  typeof p === 'string' ? (
                    <p key={pi}>{p}</p>
                  ) : (
                    <p key={pi} dangerouslySetInnerHTML={{ __html: p.html }} />
                  )
                )}
              </div>
            </div>
          </section>
        ))}
      </div>

      {/* Slide counter (top-right) */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-10 rounded-full bg-mv-plum-soft/70 backdrop-blur border border-mv-mist/10 px-3 py-1.5 text-xs font-semibold text-mv-mist tracking-wider">
        {index + 1} / {slides.length}
      </div>

      {/* Prev / next buttons */}
      <button
        onClick={() => goTo(index - 1)}
        disabled={index === 0}
        aria-label="Previous slide"
        className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-10 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-mv-plum-soft/70 backdrop-blur border border-mv-mist/10 text-mv-rose-soft flex items-center justify-center hover:bg-mv-rose hover:text-mv-plum transition disabled:opacity-30 disabled:hover:bg-mv-plum-soft/70 disabled:hover:text-mv-rose"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        onClick={() => goTo(index + 1)}
        disabled={index === slides.length - 1}
        aria-label="Next slide"
        className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-10 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-mv-plum-soft/70 backdrop-blur border border-mv-mist/10 text-mv-rose-soft flex items-center justify-center hover:bg-mv-rose hover:text-mv-plum transition disabled:opacity-30 disabled:hover:bg-mv-plum-soft/70 disabled:hover:text-mv-rose"
      >
        <ChevronRight className="w-5 h-5" />
      </button>

      {/* Dot indicators */}
      <div className="absolute bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-10 flex items-center gap-0.5 rounded-full bg-mv-plum-soft/70 backdrop-blur border border-mv-mist/10 px-1.5 py-0.5">
        {slides.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => goTo(i)}
            aria-label={`Go to slide ${i + 1}`}
            aria-current={index === i ? 'true' : undefined}
            // The dot is small; the button around it is a 24px+ target (WCAG 2.5.8).
            className="group inline-flex h-7 min-w-[1.75rem] items-center justify-center rounded-full"
          >
            <span
              aria-hidden="true"
              className={
                'block transition-all rounded-full ' +
                (index === i ? 'bg-mv-rose w-6 h-2' : 'bg-mv-mist/40 group-hover:bg-mv-mist/70 w-2 h-2')
              }
            />
          </button>
        ))}
      </div>

      {/* Swipe hint (mobile, hides after first move) */}
      {index === 0 && (
        <div className="absolute bottom-16 sm:bottom-20 left-1/2 -translate-x-1/2 z-10 text-xs text-mv-mist/80 sm:hidden pointer-events-none motion-safe:animate-pulse">
          Swipe →
        </div>
      )}
    </div>
  )
}
