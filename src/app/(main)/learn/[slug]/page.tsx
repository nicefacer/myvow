import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { CheckCircle2, Clock, GraduationCap, Layers } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { publicCourseBySlug } from '@/lib/course-builder/learning'
import { formatMinutes } from '@/lib/course-builder/structure'
import { formatCurrency } from '@/lib/utils'
import { EnrollButton } from '@/components/learn/EnrollButton'
import { coachSiteHref } from '@/lib/site-urls'
import { headers } from 'next/headers'
import { companyUrl } from '@/lib/company'
import { JsonLd } from '@/components/seo/JsonLd'
import { breadcrumbJsonLd, jsonLdGraph, organizationRef, pageMetadata } from '@/lib/seo'

export const dynamic = 'force-dynamic'

/**
 * This used to return a title and nothing else, so every course page shipped
 * without a meta description (search engines then invent one from the body,
 * usually badly), without a canonical, and without a share card. A course
 * landing page is exactly the sort of long-tail page that should rank, so it
 * now carries the full set, built from the course itself.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const course = await publicCourseBySlug(slug)

  if (!course) {
    return { title: 'Course not found · MyVow', robots: { index: false, follow: true } }
  }

  const description = (course.subtitle ?? course.description ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)

  return pageMetadata({
    title: `${course.title} — MyVow course`,
    description,
    path: `/learn/${course.slug}`,
    keywords: course.category ? [course.category] : undefined,
  })
}

/** A course's public page: what it teaches, its outline, the coach, and enrolment. */
export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const course = await publicCourseBySlug(slug)
  if (!course) notFound()

  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  const enrolled = userId
    ? (await prisma.coachCourseEnrollment.count({ where: { courseId: course.id, userId, status: 'ACTIVE' } })) > 0
    : false

  const nonce = (await headers()).get('x-nonce') ?? undefined
  const url = companyUrl(`/learn/${course.slug}`)

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      {/*
        Course structured data. `provider` points at the Organization node the
        homepage defines, and `instructor` names the coach -- which is what
        lets a search engine attribute the course to a person rather than to a
        page. `offers` is emitted for a free course too: schema.org treats a
        zero price as a fact worth stating, and "free" is the thing a searcher
        is looking for.
      */}
      <JsonLd
        nonce={nonce}
        data={jsonLdGraph(
          {
            '@type': 'Course',
            '@id': `${url}#course`,
            name: course.title,
            description: course.subtitle ?? course.description,
            url,
            courseCode: course.slug,
            about: course.category || undefined,
            inLanguage: 'en',
            provider: organizationRef(),
            instructor: {
              '@type': 'Person',
              name: course.coach.displayName,
              jobTitle: course.coach.title ?? undefined,
            },
            teaches: course.learningOutcomes.length > 0 ? course.learningOutcomes : undefined,
            timeRequired:
              course.estimatedMinutes > 0 ? `PT${course.estimatedMinutes}M` : undefined,
            offers: {
              '@type': 'Offer',
              url,
              price: (course.priceCents / 100).toFixed(2),
              priceCurrency: course.currency || 'USD',
              availability: 'https://schema.org/InStock',
              category: course.priceCents === 0 ? 'Free' : undefined,
            },
            hasCourseInstance: {
              '@type': 'CourseInstance',
              // Self-paced: the learner starts when they enrol, so there is no
              // schedule to declare and courseMode says why.
              courseMode: 'online',
              courseWorkload:
                course.estimatedMinutes > 0 ? `PT${course.estimatedMinutes}M` : undefined,
            },
          },
          breadcrumbJsonLd([
            { name: 'Courses', path: '/learn' },
            { name: course.title, path: `/learn/${course.slug}` },
          ]),
        )}
      />
      <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="space-y-8">
          <div>
            {course.category && <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">{course.category}</p>}
            <h1 className="mt-2 font-serif text-3xl font-bold text-mv-plum sm:text-4xl">{course.title}</h1>
            {course.subtitle && <p className="mt-3 text-lg text-slate-600">{course.subtitle}</p>}
            <p className="mt-4 text-sm text-slate-500">
              By{' '}
              {course.coach.handle ? (
                <a href={coachSiteHref(`/meet-your-coach/${course.coach.handle}`)} className="font-semibold text-mv-plum hover:underline">
                  {course.coach.displayName}
                </a>
              ) : (
                <span className="font-semibold">{course.coach.displayName}</span>
              )}
              {course.coach.title ? `, ${course.coach.title}` : ''}
              {course.audience ? ` - written for ${course.audience}` : ''}
            </p>
          </div>

          <p className="whitespace-pre-wrap leading-relaxed text-slate-700">{course.description}</p>

          {course.learningOutcomes.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="font-bold text-slate-900">What you will learn</h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {course.learningOutcomes.map((o, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mv-leaf" /> {o}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="font-bold text-slate-900">Course outline</h2>
            <ol className="mt-4 space-y-3">
              {course.outline.map((s, i) => (
                <li key={i} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="font-semibold text-slate-900">
                    <span className="text-slate-500">{i + 1}.</span> {s.title}
                  </p>
                  <ul className="mt-2 space-y-1 pl-5 text-sm text-slate-600 list-disc">
                    {s.lessons.map((l, j) => (
                      <li key={j}>{l}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="aspect-video bg-mv-mist-soft flex items-center justify-center">
              {course.thumbnailMediaId ? (
                // eslint-disable-next-line @next/next/no-img-element -- access-checked redirect route
                <img src={`/api/media/objects/${course.thumbnailMediaId}`} alt="" className="h-full w-full object-cover" />
              ) : (
                <GraduationCap className="h-12 w-12 text-mv-plum/30" />
              )}
            </div>
            <div className="space-y-4 p-5">
              <p className="text-3xl font-bold text-slate-900">{course.priceCents === 0 ? 'Free' : formatCurrency(course.priceCents / 100, course.currency)}</p>
              {enrolled ? (
                <Link href={`/client/dashboard/courses/${course.id}`} className="inline-flex w-full items-center justify-center rounded-xl bg-mv-leaf px-5 py-3 text-base font-semibold text-white">
                  Continue learning
                </Link>
              ) : (
                <EnrollButton courseId={course.id} slug={course.slug} label={course.priceCents === 0 ? 'Enrol for free' : 'Enrol now'} />
              )}
              <ul className="space-y-2 text-sm text-slate-600">
                <li className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-slate-500" /> {course.lessonCount} lessons, {course.activityCount} activities
                </li>
                <li className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-slate-500" /> {formatMinutes(course.estimatedMinutes)} at your own pace
                </li>
              </ul>
              {course.priceCents > 0 && (
                <p className="text-xs text-slate-500">Your card statement shows &ldquo;MyVow learning&rdquo;, never the course title.</p>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
