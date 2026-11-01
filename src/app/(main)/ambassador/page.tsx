'use client'

import { useState } from 'react'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { CheckCircle, Globe, Gift, Laptop, TrendingUp, HeartHandshake, ShieldCheck } from 'lucide-react'
import Link from 'next/link'

/**
 * What an Ambassador gets. Only the affiliate programme exists today
 * (src/lib/referrals.ts); the rest are planned and say so, so nobody applies
 * expecting a laptop or reimbursement that has no budget behind it yet.
 */
const BENEFITS = [
  {
    icon: TrendingUp,
    title: 'Affiliate Program Access',
    body: 'Receive a unique Ambassador Affiliate Number. Earn commissions and benefits when you refer couples to our premium courses, retreats, and the Coach platform.',
    available: true,
  },
  {
    icon: Gift,
    title: 'Ambassador Welcome Kit',
    body: 'A welcome kit with a study Bible, MyVow materials and branded items for Ambassadors who represent the ministry in their city.',
    available: false,
  },
  {
    icon: ShieldCheck,
    title: 'Event Support',
    body: 'Financial support for approved workshops, seminars and community events you organise to promote marriage restoration.',
    available: false,
  },
  {
    icon: Laptop,
    title: 'Tech & Marketing Support',
    body: 'Professional marketing materials for your presentations, with equipment such as a laptop or iPad planned for qualifying top-tier Ambassadors.',
    available: false,
  },
]

const SKILLS = ['Counseling', 'Public Speaking', 'Event Organizing', 'Social Media', 'Marketing', 'Ministry Leadership', 'Networking']

export default function AmbassadorPage() {
  const { data: session } = useSession()
  const [formData, setFormData] = useState({
    skills: [] as string[],
    motivation: '',
    experience: '',
  })
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(false)

  function toggleSkill(skill: string) {
    setFormData(prev => ({
      ...prev,
      skills: prev.skills.includes(skill) ? prev.skills.filter(s => s !== skill) : [...prev.skills, skill],
    }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      // API call to save ambassador application
      const res = await fetch('/api/volunteers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, role: 'AMBASSADOR' }),
      })
      if (res.ok) setSubmitted(true)
    } catch {}
    setLoading(false)
  }

  if (submitted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <Card className="max-w-lg w-full text-center border-t-4 border-t-green-600 shadow-xl">
          <CardContent className="pt-10 pb-8 space-y-4">
            <CheckCircle className="h-16 w-16 text-green-500 mx-auto" />
            <h1 className="text-3xl font-bold font-serif text-gray-900">Application Received</h1>
            <p className="text-gray-600">
              Thank you for applying to become a MyVow Ambassador! Our leadership team is reviewing your application. We will contact you soon to schedule your onboarding interview.
            </p>
            <Link href="/"><Button className="bg-green-700 hover:bg-green-800">Return Home</Button></Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Hero Section */}
      <section className="bg-gradient-to-br from-green-900 via-green-800 to-green-700 text-white py-24 relative overflow-hidden">
        <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1511895426328-dc8714191300?q=80&w=2070')] opacity-10 bg-cover bg-center" />
        <div className="container mx-auto px-4 text-center relative z-10">
          <Globe className="h-14 w-14 mx-auto mb-6 text-green-300" />
          <h1 className="text-5xl md:text-6xl font-bold font-serif mb-6 drop-shadow-md">
            Become a MyVow Ambassador
          </h1>
          <p className="text-xl text-green-100 max-w-3xl mx-auto mb-10 leading-relaxed">
            Join an exclusive network of passionate leaders driving the Christian marriage restoration movement globally. Advocate for healthy marriages, represent MyVow in your city, and grow with the benefits we are building for our Ambassadors.
          </p>
          {!session && (
            <Link href="/auth/a/login?callbackUrl=/ambassador">
              <Button size="lg" className="bg-white text-green-900 hover:bg-green-50 font-bold text-lg px-8 py-6 rounded-full shadow-xl transition-transform hover:scale-105">
                Apply to be an Ambassador
              </Button>
            </Link>
          )}
        </div>
      </section>

      {/* Premium Benefits Section */}
      <section className="py-20 bg-white">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold font-serif text-gray-900 mb-4">Ambassador Benefits</h2>
            <p className="text-gray-600 max-w-2xl mx-auto">
              Affiliate access is available to every approved Ambassador today. The kit, event support and
              equipment below are planned and will roll out in phases as the ministry grows; current
              Ambassadors hear first when each one opens and who qualifies.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {BENEFITS.map((benefit, i) => (
              <Card
                key={benefit.title}
                className={`border-none shadow-lg hover:shadow-xl transition-shadow bg-gradient-to-b from-white to-green-50/50${
                  i === BENEFITS.length - 1 && BENEFITS.length % 3 === 1 ? ' md:col-start-2' : ''
                }`}
              >
                <CardContent className="pt-8 text-center">
                  <div className="h-16 w-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
                    <benefit.icon className="h-8 w-8 text-green-700" />
                  </div>
                  <span
                    className={`inline-block mb-3 rounded-full px-3 py-1 text-xs font-semibold ${
                      benefit.available
                        ? 'bg-green-700 text-white'
                        : 'border border-amber-300 bg-amber-50 text-amber-800'
                    }`}
                  >
                    {benefit.available ? 'Available now' : 'Coming in a future phase'}
                  </span>
                  <h3 className="text-xl font-bold mb-3 text-gray-900">{benefit.title}</h3>
                  <p className="text-gray-600">{benefit.body}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Application Form */}
      {session && (
        <section className="py-20 bg-gray-50">
          <div className="container mx-auto px-4 max-w-3xl">
            <div className="text-center mb-10">
              <HeartHandshake className="h-12 w-12 text-green-600 mx-auto mb-4" />
              <h2 className="text-3xl font-bold font-serif">Apply for the Ambassador Program</h2>
              <p className="text-gray-600 mt-2">Tell us why you are the perfect fit to represent MyVow globally.</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-8">
              <Card className="shadow-md border-t-4 border-t-green-600">
                <CardHeader>
                  <CardTitle className="text-xl">Your Core Strengths</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-3">
                    {SKILLS.map(skill => (
                      <Badge
                        key={skill}
                        variant={formData.skills.includes(skill) ? 'default' : 'outline'}
                        className={`cursor-pointer text-sm py-2 px-4 rounded-full transition-colors ${formData.skills.includes(skill) ? 'bg-green-700 hover:bg-green-800' : 'hover:bg-green-50'}`}
                        onClick={() => toggleSkill(skill)}
                      >
                        {skill}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-md">
                <CardHeader>
                  <CardTitle className="text-xl">Application Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="motivation" className="text-base font-semibold text-gray-700">Why do you want to be a MyVow Ambassador?</Label>
                    <Textarea 
                      id="motivation" 
                      placeholder="Share your heart and vision for marriage restoration..." 
                      className="min-h-[120px]"
                      value={formData.motivation} 
                      onChange={e => setFormData(prev => ({ ...prev, motivation: e.target.value }))} 
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="experience" className="text-base font-semibold text-gray-700">Relevant Experience</Label>
                    <Textarea 
                      id="experience" 
                      placeholder="Tell us about your background in ministry, leadership, or community organization..." 
                      className="min-h-[120px]"
                      value={formData.experience} 
                      onChange={e => setFormData(prev => ({ ...prev, experience: e.target.value }))} 
                      required
                    />
                  </div>
                </CardContent>
              </Card>

              <Button type="submit" className="w-full bg-green-700 hover:bg-green-800 text-lg py-6 shadow-lg transition-transform hover:-translate-y-1" disabled={loading}>
                {loading ? 'Submitting Application...' : 'Submit Ambassador Application'}
              </Button>
            </form>
          </div>
        </section>
      )}
    </div>
  )
}
