import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Heart, BookOpen, Users, Lightbulb, ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { listPublishedPrograms } from '@/lib/listings/directory'
import { ProgramDirectory } from '@/components/listings/ProgramDirectory'
import { pageMetadata } from '@/lib/seo'

export const metadata = pageMetadata({
  title: 'Marriage Restoration Programs — Counseling, Courses and Groups',
  description:
    'Christ-centered programs for couples in crisis: marriage counseling, restoration courses, mentoring and small groups, plus programs led by others in the MyVow community.',
  path: '/programs',
  keywords: [
    'marriage restoration program',
    'christian marriage course',
    'marriage counseling program',
    'couples small group',
    'marriage mentoring',
  ],
})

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

// Live member and coach listings appear here, so this page is rendered per
// request rather than built once.
export const dynamic = 'force-dynamic'

export default async function ProgramsPage() {
  const community = await listPublishedPrograms()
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

      {/* Slice 25c: programs coaches and members run, approved by an admin. */}
      <section id="community-programs" className="py-16 bg-rose-50/40">
        <div className="container px-4 max-w-5xl mx-auto">
          <h2 className="font-serif text-3xl font-bold mb-2">Programs from our community</h2>
          <p className="text-gray-600 mb-8">
            Run by MyVow coaches and members, and reviewed by our team before they are listed.
          </p>
          <ProgramDirectory programs={community} emptyText="No community programs are listed yet. Check back soon." />
        </div>
      </section>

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
            <Button asChild size="lg" variant="outline" className="bg-transparent border-white/50 text-white hover:bg-white/10 hover:text-white">
              <Link href="/contact">Contact Us</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  )
}
