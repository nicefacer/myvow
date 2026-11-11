import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Heart, BookOpen, Users, Target, Globe, Shield } from 'lucide-react'
import Link from 'next/link'
import { chatrestoreSiteHref } from '@/lib/site-urls'
import { pageMetadata } from '@/lib/seo'

export const metadata = pageMetadata({
  title: 'About MyVow — Our Mission, Vision and Leadership',
  description:
    'MyVow is a Delaware public benefit corporation restoring broken homes through God’s Word. Read our mission, our vision, the values we hold and who leads the work.',
  path: '/about',
  keywords: [
    'about myvow',
    'christian marriage ministry',
    'marriage restoration mission',
    'faith-based nonprofit',
  ],
})

const TEAM = [
  { name: 'Pastor & Mrs. Johnson', role: 'Founding Directors', desc: 'Over 25 years of marriage ministry experience.' },
  { name: 'Dr. Sarah Mbeki', role: 'Lead Counselor', desc: 'Licensed marriage and family therapist with a heart for restoration.' },
  { name: 'Deacon James Okafor', role: 'Programs Director', desc: 'Coordinates all ministry programs and community outreach.' },
]

const VALUES = [
  { icon: BookOpen, title: 'Biblical Foundation', desc: 'Every program and principle is rooted in the unchanging Word of God.' },
  { icon: Heart, title: 'Unconditional Love', desc: 'We welcome every family with the grace and love of Christ.' },
  { icon: Users, title: 'Community', desc: 'Healing happens in community — no family walks alone.' },
  { icon: Target, title: 'Restoration Focus', desc: 'Our mission is restoration and reconciliation, not judgment.' },
  { icon: Globe, title: 'Cultural Sensitivity', desc: 'We honor diverse backgrounds while upholding biblical truth.' },
  { icon: Shield, title: 'Confidentiality', desc: 'All counseling and personal information is held in strict confidence.' },
]

export default function AboutPage() {
  return (
    <>
      {/* Hero */}
      <section className="bg-gradient-to-br from-rose-50 to-blue-50 py-20">
        <div className="container px-4 text-center max-w-3xl mx-auto">
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-6">About MyVow</h1>
          <p className="text-lg text-gray-600 leading-relaxed">
            Restoring homes, one vow at a time exists to restore broken homes through the transformative power 
            of God&apos;s Word, Christ-centered counseling, and faith-based marriage principles.
          </p>
        </div>
      </section>

      {/* Mission & Vision */}
      <section className="py-20">
        <div className="container px-4">
          <div className="grid md:grid-cols-2 gap-12 max-w-5xl mx-auto">
            <Card className="border-rose-200">
              <CardContent className="p-8">
                <div className="w-12 h-12 rounded-xl bg-rose-100 flex items-center justify-center mb-4">
                  <Heart className="w-6 h-6 text-plum-800" />
                </div>
                <h2 className="text-2xl font-bold mb-4">Our Mission</h2>
                <p className="text-gray-600 leading-relaxed">
                  To equip couples and families with biblical principles for building God-honoring homes, 
                  restoring broken marriages, and raising the next generation in faith.
                </p>
              </CardContent>
            </Card>
            <Card className="border-blue-200">
              <CardContent className="p-8">
                <div className="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center mb-4">
                  <Target className="w-6 h-6 text-blue-600" />
                </div>
                <h2 className="text-2xl font-bold mb-4">Our Vision</h2>
                <p className="text-gray-600 leading-relaxed">
                  A world where every home reflects the glory of God — where marriages thrive, families 
                  flourish, and communities are transformed by the love of Christ.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Core Values */}
      <section className="py-20 bg-gray-50">
        <div className="container px-4">
          <h2 className="text-3xl font-bold text-center mb-12">Our Core Values</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {VALUES.map((v) => (
              <Card key={v.title}>
                <CardContent className="p-6">
                  <v.icon className="w-8 h-8 text-plum-800 mb-3" />
                  <h3 className="font-semibold text-lg mb-2">{v.title}</h3>
                  <p className="text-sm text-gray-600">{v.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Team */}
      <section className="py-20">
        <div className="container px-4">
          <h2 className="text-3xl font-bold text-center mb-12">Our Leadership</h2>
          <div className="grid md:grid-cols-3 gap-8 max-w-4xl mx-auto">
            {TEAM.map((member) => (
              <Card key={member.name} className="text-center">
                <CardContent className="p-6">
                  <div className="w-20 h-20 rounded-full bg-rose-100 flex items-center justify-center mx-auto mb-4 text-2xl font-bold text-plum-900">
                    {member.name.split(' ').map(n => n[0]).join('')}
                  </div>
                  <h3 className="font-semibold text-lg">{member.name}</h3>
                  <p className="text-sm text-plum-800 mb-2">{member.role}</p>
                  <p className="text-sm text-gray-600">{member.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 bg-plum-800 text-white text-center">
        <div className="container px-4 max-w-2xl mx-auto">
          <h2 className="text-3xl font-bold mb-4">Join Our Mission</h2>
          <p className="text-rose-100 mb-8">
            Whether through volunteering, coaching, or attending our programs — you can make a difference in families today.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Button asChild size="lg" variant="secondary"><Link href="/ambassador">Become an Ambassador</Link></Button>
            <Button asChild size="lg" className="bg-white text-plum-900 hover:bg-rose-50"><Link href={chatrestoreSiteHref('/app')}>Try ChatRestore</Link></Button>
          </div>
        </div>
      </section>
    </>
  )
}
