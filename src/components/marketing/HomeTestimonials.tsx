import Link from 'next/link'
import { Quote } from 'lucide-react'
import { prisma } from '@/lib/prisma'

/**
 * One row of real testimonies for the homepage.
 *
 * Reads only APPROVED testimonials -- the same moderated wall members see in
 * their dashboards -- newest first, and shows at most one row of three. When
 * none are approved yet the section renders nothing: an invented quote is a
 * deceptive endorsement, and an empty "testimonials" heading helps nobody.
 */
const ROW_SIZE = 3
const EXCERPT_CHARS = 220

function excerpt(body: string): string {
  const text = body.trim().replace(/\s+/g, ' ')
  if (text.length <= EXCERPT_CHARS) return text
  const cut = text.slice(0, EXCERPT_CHARS)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : EXCERPT_CHARS)}...`
}

export async function HomeTestimonials() {
  let testimonials: { id: string; authorDisplayName: string; title: string | null; body: string }[] = []
  try {
    testimonials = await prisma.testimonial.findMany({
      where: { status: 'APPROVED' },
      orderBy: { approvedAt: 'desc' },
      take: ROW_SIZE,
      select: { id: true, authorDisplayName: true, title: true, body: true },
    })
  } catch {
    // The homepage must render without a database; no row is shown then.
    return null
  }

  if (testimonials.length === 0) return null

  return (
    <section id="testimonials" className="py-20 bg-white border-t border-mv-plum/10">
      <div className="container px-4">
        <div className="text-center mb-12">
          <span className="inline-block px-4 py-1 bg-rose-100 text-plum-900 rounded-full text-sm font-semibold mb-4">
            Testimonies
          </span>
          <h2 className="font-serif text-3xl md:text-4xl font-bold">In their own words</h2>
        </div>

        {/* A single row: three across on desktop, swiped sideways on a phone. */}
        <div
          className="flex md:grid md:grid-cols-3 gap-6 overflow-x-auto md:overflow-visible snap-x snap-mandatory pb-2"
          data-testid="testimonial-row"
        >
          {testimonials.map((t) => (
            <figure
              key={t.id}
              className="min-w-[80%] sm:min-w-[60%] md:min-w-0 snap-start rounded-2xl border border-mv-plum/10 bg-mv-mist-soft p-6 flex flex-col"
            >
              <Quote className="w-6 h-6 text-mv-rose-ink mb-3" aria-hidden />
              {t.title ? <p className="font-semibold text-mv-plum mb-2">{t.title}</p> : null}
              <blockquote className="text-gray-700 text-sm leading-relaxed flex-1">
                {excerpt(t.body)}
              </blockquote>
              <figcaption className="text-plum-800 text-xs mt-4 font-semibold">
                - {t.authorDisplayName}
              </figcaption>
            </figure>
          ))}
        </div>

        <p className="text-center mt-8 text-sm">
          <Link href="/client/dashboard/testimonials" className="text-plum-800 font-semibold hover:underline">
            Read more testimonies or share yours
          </Link>
        </p>
      </div>
    </section>
  )
}
