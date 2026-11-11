import { Quote, Star } from 'lucide-react'

/**
 * Homepage testimonial wall: two rows drifting in opposite directions.
 *
 * The marquee is pure CSS (see globals.css) — each row renders its cards
 * twice so the track can loop on itself, and hover or keyboard focus pauses
 * it so a card can actually be read.
 *
 * PLACEHOLDER COPY. These six stories are written to the shape of the real
 * thing, not drawn from it. Swap each one for a quote we hold written consent
 * for, with the name and location the couple agreed to, before launch.
 */

type Testimonial = {
  quote: string
  name: string
  location: string
  program: string
  highlight: string
  accent: string
}

const TESTIMONIALS: Testimonial[] = [
  {
    quote:
      'We had already seen a lawyer. What changed us was being handed scripture and a counsellor in the same week — someone who prayed with us on Tuesday and still asked the hard questions on Thursday. Eighteen months on we are renewing our vows.',
    name: 'Daniel & Ruth A.',
    location: 'Lagos, Nigeria',
    program: 'Family Restoration',
    highlight: 'Renewed their vows after 18 months',
    accent: 'from-rose-200 to-plum-200',
  },
  {
    quote:
      'I came in angry and certain I was the one being wronged. The Marriage Principles teaching did not take sides — it took me to the Word. I stopped keeping score. My wife noticed before I said a word about it.',
    name: 'Samuel O.',
    location: 'Houston, Texas',
    program: 'Marriage Principles',
    highlight: 'Twelve-week teaching track',
    accent: 'from-plum-100 to-plum-200',
  },
  {
    quote:
      'Three in the morning is when the thoughts come. ChatRestore was there at three in the morning, and it never once told me what I wanted to hear — it pointed me back to Christ and, when it mattered, to a real counsellor.',
    name: 'Grace M.',
    location: 'Nairobi, Kenya',
    program: 'ChatRestore',
    highlight: 'Bridged into live counselling',
    accent: 'from-rose-100 to-rose-200',
  },
  {
    quote:
      'Our coach had walked the same road twenty years before us. She did not flinch at anything we told her. Having someone experienced, vetted and genuinely prayerful made the difference between advice and actual help.',
    name: 'Peter & Hannah K.',
    location: 'Manchester, United Kingdom',
    program: 'Counselling Coaches',
    highlight: 'Matched with a vetted coach',
    accent: 'from-leaf-100 to-leaf-200',
  },
  {
    quote:
      'We went to the couples retreat expecting a lecture and found a room full of people telling the truth. We drove home with a plan, a small group, and the first honest conversation we had managed in two years.',
    name: 'Joseph & Amara E.',
    location: 'Toronto, Canada',
    program: 'Workshops & Events',
    highlight: 'Weekend couples retreat',
    accent: 'from-leaf-100 to-forest-200',
  },
  {
    quote:
      'The devotional got us reading together for ten minutes a night. That is all it was — ten minutes. A year later our children pray with us at the table and our home does not sound like it used to.',
    name: 'Michael & Esther B.',
    location: 'Johannesburg, South Africa',
    program: 'Ministry Resources',
    highlight: 'Ten minutes a night for a year',
    accent: 'from-rose-100 to-plum-100',
  },
]

function initials(name: string) {
  // "Daniel & Ruth A." -> "DR"; "Grace M." -> "GM".
  const words = name.replace(/&/g, ' ').split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase()
}

function TestimonialCard({ t }: { t: Testimonial }) {
  return (
    <figure className="mr-6 w-[320px] sm:w-[400px] shrink-0 rounded-2xl bg-white p-7 shadow-lg border border-gray-100 flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((i) => (
            <Star key={i} className="w-4 h-4 fill-rose-400 text-rose-400" />
          ))}
        </div>
        <Quote className="w-7 h-7 text-rose-200" />
      </div>

      <blockquote className="text-gray-700 leading-relaxed flex-1">
        &ldquo;{t.quote}&rdquo;
      </blockquote>

      <div className="mt-5 inline-flex self-start items-center rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-plum-800">
        {t.highlight}
      </div>

      <figcaption className="mt-5 pt-5 border-t border-gray-100 flex items-center gap-3">
        <div
          className={`w-11 h-11 shrink-0 rounded-full bg-gradient-to-br ${t.accent} flex items-center justify-center font-bold text-plum-800`}
          aria-hidden
        >
          {initials(t.name)}
        </div>
        <div className="min-w-0">
          <div className="font-semibold text-gray-900 truncate">{t.name}</div>
          <div className="text-sm text-gray-500 truncate">
            {t.location} · {t.program}
          </div>
        </div>
      </figcaption>
    </figure>
  )
}

function MarqueeRow({
  items,
  reverse = false,
  seconds,
}: {
  items: Testimonial[]
  reverse?: boolean
  seconds: number
}) {
  return (
    <div className="marquee-viewport py-3">
      <div
        className={`marquee-track ${reverse ? 'marquee-track-reverse' : ''}`}
        style={{ animationDuration: `${seconds}s` }}
      >
        {/* Rendered twice: the second pass is what the loop wraps onto. */}
        {[0, 1].map((pass) =>
          items.map((t) => (
            <TestimonialCard key={`${pass}-${t.name}`} t={t} />
          )),
        )}
      </div>
    </div>
  )
}

export function Testimonials() {
  return (
    <section className="py-24 bg-gradient-to-b from-white via-rose-50/40 to-white overflow-hidden">
      <div className="container px-4">
        <div className="text-center mb-12">
          <span className="inline-block px-4 py-1 bg-rose-100 text-plum-900 rounded-full text-sm font-semibold mb-4">
            Stories of Restoration
          </span>
          <h2 className="font-serif text-4xl md:text-5xl font-bold mb-4">Homes Rebuilt on the Word</h2>
          <p className="text-gray-600 max-w-2xl mx-auto text-lg">
            Real couples, real crises, real restoration. These are the people our network walks with
            every week.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <MarqueeRow items={TESTIMONIALS.slice(0, 3)} seconds={64} />
        <MarqueeRow items={TESTIMONIALS.slice(3)} seconds={76} reverse />
      </div>
    </section>
  )
}
