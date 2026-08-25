import Link from 'next/link'
import { Shield, MessageCircle, Map, Users, ChevronRight, HeartHandshake, Check } from 'lucide-react'

const pricingTiers = [
  {
    name: 'Basic',
    price: 'Free',
    cadence: '',
    tag: 'Community',
    features: [
      'Access to The Village (Forums)',
      'Anonymous Question Box',
      'Daily Check-ins & Mood Tracker',
      'Limited AI Crisis Triage',
    ],
    highlight: false,
  },
  {
    name: 'Covenant Stander',
    price: '$9.99',
    cadence: '/month',
    tag: 'Most Chosen',
    features: [
      'Everything in Basic',
      'Full Access to The Learning Path',
      'Unlimited MyVow AI Chat',
      'Gamified Quizzes & Homework',
    ],
    highlight: true,
  },
  {
    name: 'Miracle Mirror',
    price: '$29.99',
    cadence: '/month',
    tag: 'Deepest Care',
    features: [
      'Everything in Covenant Stander',
      'Custom AI Prayer & Fasting Plans',
      'Couples-Linked Account Progress',
      'Priority Support & Access to Retreats',
    ],
    highlight: false,
  },
]

export default function CoachLandingPage() {
  return (
    <div className="bg-mv-mist-soft text-mv-ink min-h-screen">
      {/* Hero Section */}
      <section className="relative overflow-hidden mv-gradient-hero text-mv-mist py-24 px-4">
        <div className="absolute inset-0 pattern-dots opacity-[0.06]" />
        <div className="absolute -top-40 -left-40 w-[420px] h-[420px] rounded-full bg-mv-rose/20 blur-3xl" />
        <div className="absolute -bottom-40 -right-40 w-[520px] h-[520px] rounded-full bg-mv-blush/10 blur-3xl" />
        
        <div className="container mx-auto max-w-5xl text-center relative z-10 pt-10">
          <span className="inline-flex items-center gap-2 rounded-full bg-mv-mist/10 backdrop-blur px-4 py-1.5 text-xs sm:text-sm text-mv-mist/90 border border-mv-mist/15 mb-6">
            <span className="w-1.5 h-1.5 rounded-full bg-mv-rose animate-pulse" />
            Introducing Matrimony+
          </span>
          <h1 className="text-5xl md:text-7xl font-serif font-semibold mb-6 tracking-tight leading-[1.1]">
            Rebuild. Restore. <br className="hidden sm:block" />
            <span className="text-mv-rose italic">Reconnect.</span>
          </h1>
          <p className="text-xl text-mv-mist/80 mb-10 max-w-2xl mx-auto font-light leading-relaxed">
            A scripture-trained AI companion and guided ecosystem built for <strong className="text-mv-mist">Christian marriages</strong> in crisis or seeking growth.
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-4">
            <Link href="/register">
              <button className="bg-mv-rose hover:bg-mv-rose-soft text-plum-950 font-bold py-4 px-8 rounded-xl shadow-lg transition-all min-h-[48px] flex items-center justify-center gap-2 w-full sm:w-auto">
                Start Your Journey <ChevronRight className="w-5 h-5" />
              </button>
            </Link>
            <Link href="#pricing">
              <button className="bg-transparent hover:bg-mv-mist/10 border border-mv-mist/30 text-mv-mist font-semibold py-4 px-8 rounded-xl backdrop-blur transition-all min-h-[48px] w-full sm:w-auto">
                View Plans
              </button>
            </Link>
          </div>
          
          <p className="font-serif italic border-l-4 border-mv-rose/60 pl-6 text-mv-mist/90 max-w-xl mx-auto text-lg sm:text-xl mt-16 text-left">
            "And though a man might prevail against one who is alone, two will withstand him—a threefold cord is not quickly broken."
            <br />
            <span className="not-italic text-sm font-sans font-semibold uppercase tracking-[0.2em] text-mv-rose mt-4 inline-block">Ecclesiastes 4:12</span>
          </p>
        </div>
      </section>

      {/* Trust Banner */}
      <section className="bg-mv-plum-soft border-b border-mv-plum/20 py-8 px-4 text-mv-mist">
        <div className="container mx-auto flex flex-wrap justify-center gap-8 md:gap-16 items-center font-medium text-sm">
          <div className="flex items-center gap-2"><Shield className="w-5 h-5 text-mv-rose" /> Passkey Secured</div>
          <div className="flex items-center gap-2"><HeartHandshake className="w-5 h-5 text-mv-rose" /> Scripture Anchored</div>
          <div className="flex items-center gap-2"><Users className="w-5 h-5 text-mv-rose" /> Private Community</div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="py-24 px-4 bg-white">
        <div className="container mx-auto max-w-6xl">
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">The 4 Pillars</span>
            <h2 className="text-3xl md:text-5xl font-serif font-bold text-mv-plum mt-3 mb-4 leading-tight">An ecosystem designed for restoration.</h2>
            <p className="text-mv-ink/70 text-lg">Guiding you from crisis to deep, biblical connection.</p>
          </div>

          <div className="grid md:grid-cols-2 gap-8 lg:gap-12">
            {/* Pillar 1 */}
            <div className="bg-mv-mist-soft rounded-3xl p-8 border border-mv-plum/10 shadow-sm">
              <div className="w-14 h-14 bg-mv-rose/15 text-mv-rose rounded-2xl flex items-center justify-center mb-6">
                <MessageCircle className="w-7 h-7" />
              </div>
              <h3 className="text-2xl font-serif font-bold text-mv-plum mb-3">MyVow AI Coach</h3>
              <p className="text-mv-ink/75 leading-relaxed">
                Meet <span className="font-semibold text-mv-plum">MyVow AI</span>, your 24/7 companion powered by our own scripture-trained model. Available for instant Q&A, crisis triage, de-escalation exercises, and personalized prayer plans.
              </p>
            </div>

            {/* Pillar 2 */}
            <div className="bg-mv-mist-soft rounded-3xl p-8 border border-mv-plum/10 shadow-sm">
              <div className="w-14 h-14 bg-mv-rose/15 text-mv-rose rounded-2xl flex items-center justify-center mb-6">
                <Map className="w-7 h-7" />
              </div>
              <h3 className="text-2xl font-serif font-bold text-mv-plum mb-3">The Learning Path</h3>
              <p className="text-mv-ink/75 leading-relaxed">
                Turn relationship building into a daily habit. Complete bite-sized video lessons, interactive quizzes, and daily check-ins. Earn XP, build streaks, and unlock achievements together.
              </p>
            </div>

            {/* Pillar 3 */}
            <div className="bg-mv-mist-soft rounded-3xl p-8 border border-mv-plum/10 shadow-sm">
              <div className="w-14 h-14 bg-mv-rose/15 text-mv-rose rounded-2xl flex items-center justify-center mb-6">
                <Users className="w-7 h-7" />
              </div>
              <h3 className="text-2xl font-serif font-bold text-mv-plum mb-3">The Village Community</h3>
              <p className="text-mv-ink/75 leading-relaxed">
                You are not alone. Join professionally moderated, topic-focused support groups, accountability pods, and utilize our Anonymous Question Box to seek wisdom from the community safely.
              </p>
            </div>

            {/* Pillar 4 */}
            <div className="bg-mv-mist-soft rounded-3xl p-8 border border-mv-plum/10 shadow-sm">
              <div className="w-14 h-14 bg-mv-rose/15 text-mv-rose rounded-2xl flex items-center justify-center mb-6">
                <HeartHandshake className="w-7 h-7" />
              </div>
              <h3 className="text-2xl font-serif font-bold text-mv-plum mb-3">The Professional Bridge</h3>
              <p className="text-mv-ink/75 leading-relaxed">
                Seamlessly connect with vetted Christian therapists, counselors, and intensive marriage retreats when you need human support. Access weekly live Q&A webinars and workshops.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing Table Section */}
      <section id="pricing" className="mv-gradient-mist py-24 px-4">
        <div className="container mx-auto max-w-6xl">
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Membership</span>
            <h2 className="text-3xl md:text-5xl font-serif font-bold text-mv-plum mt-3 mb-4 leading-tight">Invest in your covenant.</h2>
            <p className="text-mv-ink/70 text-lg">Accessible options designed to scale with your restoration journey.</p>
          </div>

          <div className="grid gap-6 md:grid-cols-3 items-stretch">
            {pricingTiers.map((t) => (
              <div
                key={t.name}
                className={
                  'rounded-3xl p-8 border transition-all flex flex-col ' +
                  (t.highlight
                    ? 'bg-mv-plum text-mv-mist border-mv-rose shadow-2xl scale-100 md:scale-[1.03] relative z-10'
                    : 'bg-white border-mv-plum/10 shadow-sm')
                }
              >
                <div className={'text-xs uppercase tracking-wider font-semibold ' + (t.highlight ? 'text-mv-rose' : 'text-mv-leaf')}>
                  {t.tag}
                </div>
                <h3 className={'font-serif text-3xl mt-3 ' + (t.highlight ? 'text-mv-mist' : 'text-mv-plum')}>
                  {t.name}
                </h3>
                <div className="mt-5 flex items-baseline gap-1 mb-8">
                  <span className={'font-serif text-5xl font-bold ' + (t.highlight ? 'text-mv-rose' : 'text-mv-plum')}>
                    {t.price}
                  </span>
                  <span className={'text-sm font-medium ' + (t.highlight ? 'text-mv-mist/70' : 'text-mv-ink/60')}>{t.cadence}</span>
                </div>
                <ul className="space-y-4 mb-8 flex-1">
                  {t.features.map((f) => (
                    <li key={f} className="flex gap-3 items-start">
                      <Check className={'w-5 h-5 flex-shrink-0 mt-0.5 ' + (t.highlight ? 'text-mv-rose' : 'text-mv-leaf')} />
                      <span className={t.highlight ? 'text-mv-mist/90' : 'text-mv-ink/85'}>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link href={`/register?plan=${t.name.toLowerCase().replace(' ', '-')}`}>
                  <button className={`w-full py-4 px-6 rounded-xl font-bold transition-colors ${
                    t.highlight 
                      ? 'bg-mv-rose hover:bg-mv-rose-soft text-plum-950'
                      : 'bg-mv-plum hover:bg-mv-plum-soft text-mv-mist'
                  }`}>
                    Select {t.name}
                  </button>
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

    </div>
  )
}
