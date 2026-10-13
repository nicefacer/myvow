import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Heart, BookOpen, Users, Lightbulb, ArrowRight, Globe, Zap } from 'lucide-react'
import Link from 'next/link'
import { prisma } from '@/lib/prisma'

const PROGRAMS = [
  {
    icon: Heart,
    title: 'Marriage Restoration',
    category: 'Core Program',
    description: 'Intensive faith-based counseling and workshops for couples seeking to rebuild their marriage on a biblical foundation.',
    features: ['One-on-one counseling sessions', 'Weekend retreat intensives', '12-week marriage rebuild course', 'Mentor couple matching'],
    color: 'amber',
  },
  {
    icon: Users,
    title: 'Family Healing',
    category: 'Core Program',
    description: 'Comprehensive family therapy and support groups that address the whole family unit — parents and children together.',
    features: ['Family counseling sessions', 'Children support groups', 'Parenting workshops', 'Blended family support'],
    color: 'blue',
  },
  {
    icon: BookOpen,
    title: 'Pre-Marriage Foundation',
    category: 'Prevention',
    description: 'Equipping engaged couples with biblical principles and practical tools before they say "I do."',
    features: ['8-session preparation course', 'Compatibility assessments', 'Financial planning workshops', 'Communication skills training'],
    color: 'green',
  },
  {
    icon: Lightbulb,
    title: 'Youth & Young Adults',
    category: 'Next Generation',
    description: 'Teaching the next generation about healthy relationships, identity in Christ, and God\'s design for family.',
    features: ['Youth mentorship program', 'Dating & relationships seminar', 'Identity workshops', 'College-age small groups'],
    color: 'purple',
  },
]

const COLORS: Record<string, { bg: string; text: string; badge: string }> = {
  amber: { bg: 'bg-rose-100', text: 'text-plum-800', badge: 'bg-rose-50 text-plum-900' },
  blue: { bg: 'bg-blue-100', text: 'text-blue-600', badge: 'bg-blue-50 text-blue-700' },
  green: { bg: 'bg-green-100', text: 'text-green-600', badge: 'bg-green-50 text-green-700' },
  purple: { bg: 'bg-purple-100', text: 'text-purple-600', badge: 'bg-purple-50 text-purple-700' },
  rose: { bg: 'bg-rose-100', text: 'text-rose-600', badge: 'bg-rose-50 text-rose-700' },
}

/**
 * The member-submitted program directory.
 *
 * `ProgramListing` and the NGO's own `Program` model are deliberately
 * different things -- see the comment on ProgramListing in schema.prisma. The
 * four curated programs above are the NGO's own work and stay hard-coded as
 * marketing copy; this section is the directory members and coaches submit
 * into, which until Slice 23 this page did not read at all. /api/programs has
 * been serving exactly this and nothing rendered it, so an approved listing
 * went live into a page that could not show it.
 *
 * Never throws: the curated programs above must render even if this query
 * fails. A marketing page that 500s because a directory was unavailable is a
 * worse outcome than one missing a section.
 */
async function communityPrograms() {
  try {
    return await prisma.programListing.findMany({
      where: { status: 'PUBLISHED' },
      // Boosted first, matching /api/programs so the two orderings agree.
      orderBy: [{ boostedUntil: 'desc' }, { createdAt: 'desc' }],
      take: 24,
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        website: true,
        contactInfo: true,
        isFree: true,
        priceCents: true,
        currency: true,
        boostedUntil: true,
      },
    })
  } catch (err) {
    console.error('[programs] community directory unavailable', err)
    return []
  }
}

/** A live boost, not a past one. See lib/coach-directory rankByBoost. */
function boostIsLive(until: Date | null): boolean {
  return until !== null && until.getTime() > Date.now()
}

export const dynamic = 'force-dynamic'

export default async function ProgramsPage() {
  const community = await communityPrograms()

  return (
    <>
      <section className="bg-gradient-to-br from-rose-50 to-blue-50 py-20">
        <div className="container px-4 text-center max-w-3xl mx-auto">
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-6">Our Programs</h1>
          <p className="text-lg text-gray-600">
            Each program is designed to meet families where they are and walk with them toward restoration, healing, and growth.
          </p>
        </div>
      </section>

      <section className="py-20">
        <div className="container px-4">
          <div className="space-y-12 max-w-4xl mx-auto">
            {PROGRAMS.map((program) => {
              const c = COLORS[program.color]
              return (
                <Card key={program.title} className="overflow-hidden">
                  <CardContent className="p-0">
                    <div className="md:flex">
                      <div className={`${c.bg} p-8 md:w-64 flex flex-col items-center justify-center text-center`}>
                        <program.icon className={`w-12 h-12 ${c.text} mb-3`} />
                        <Badge className={c.badge} variant="outline">{program.category}</Badge>
                      </div>
                      <div className="p-8 flex-1">
                        <h2 className="text-2xl font-bold mb-3">{program.title}</h2>
                        <p className="text-gray-600 mb-4">{program.description}</p>
                        <ul className="grid sm:grid-cols-2 gap-2 mb-6">
                          {program.features.map((f) => (
                            <li key={f} className="flex items-center gap-2 text-sm text-gray-600">
                              <ArrowRight className={`w-3 h-3 ${c.text}`} />{f}
                            </li>
                          ))}
                        </ul>
                        <Button asChild variant="outline" size="sm">
                          <Link href="/events">View Upcoming Sessions</Link>
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      </section>

      {community.length > 0 && (
        <section className="py-20 bg-gray-50">
          <div className="container px-4">
            <div className="max-w-4xl mx-auto">
              <div className="text-center mb-12">
                <h2 className="font-serif text-3xl font-bold mb-3">From our community</h2>
                <p className="text-gray-600">
                  Programs run by coaches and members of MyVow, each reviewed before it is listed.
                </p>
              </div>
              <div className="grid gap-6 sm:grid-cols-2">
                {community.map((program) => (
                  <Card key={program.id} className="overflow-hidden">
                    <CardContent className="p-6">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <h3 className="text-lg font-bold">{program.title}</h3>
                        {boostIsLive(program.boostedUntil) && (
                          <Badge variant="outline" className="bg-rose-50 text-rose-700 shrink-0">
                            <Zap className="w-3 h-3 mr-1" />Featured
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mb-3">
                        {program.category && (
                          <Badge variant="outline" className="bg-plum-50 text-plum-800">
                            {program.category}
                          </Badge>
                        )}
                        <Badge variant="outline" className="bg-gray-50 text-gray-600">
                          {program.isFree
                            ? 'Free'
                            : `${program.currency} ${(program.priceCents / 100).toFixed(2)}`}
                        </Badge>
                      </div>
                      <p className="text-gray-600 text-sm mb-4 line-clamp-4">
                        {program.description}
                      </p>
                      {/*
                        A submitter's website is external and user-supplied, so
                        it carries rel="nofollow noopener noreferrer" -- the
                        platform's link policy, and the reason it is not
                        rendered as a bare anchor.
                      */}
                      {program.website ? (
                        <a
                          href={program.website}
                          target="_blank"
                          rel="nofollow noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-sm font-medium text-plum-800 hover:text-plum-900"
                        >
                          <Globe className="w-3.5 h-3.5" />Visit
                        </a>
                      ) : program.contactInfo ? (
                        <p className="text-xs text-gray-500">{program.contactInfo}</p>
                      ) : null}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="py-20 bg-gray-900 text-white text-center">
        <div className="container px-4 max-w-2xl mx-auto">
          <h2 className="text-3xl font-bold mb-4">Need Help? Reach Out Today</h2>
          <p className="text-gray-400 mb-8">
            Every journey of restoration begins with a single step. We are here to walk with you.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Button asChild size="lg" className="bg-plum-800 hover:bg-plum-900">
              <Link href="/events">Register for a Workshop</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-gray-600 text-gray-300 hover:bg-gray-800">
              <Link href="/contact">Contact Us</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  )
}
