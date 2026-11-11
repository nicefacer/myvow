import type { Metadata } from 'next'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { AnchorLink } from '@/components/ui/anchor-link'
import { BriefingRequestForm } from '@/components/church/BriefingRequestForm'
import { CHURCH_TIERS } from '@/lib/pricing'
import { COMPANY, companyUrl } from '@/lib/company'
import { MIN_COHORT_SIZE } from '@/lib/analytics/suppression'
import { ENGAGEMENT_WINDOW_DAYS } from '@/lib/church/analytics'
import { Shield, Clock, Users, LineChart, Lock, Heart, Smartphone, Search, Info } from 'lucide-react'

/**
 * The public page for churches.
 *
 * Every claim on this page must be one the platform can stand behind today;
 * a false claim on a marketing page is a deceptive-practice exposure, not a
 * copy nit. The first draft said the platform was "HIPAA-compliant", that
 * MyVow was a Delaware Public Benefit Corporation, sold flat prices that
 * contradicted src/lib/pricing.ts, promised that "any indicator" of danger
 * froze the chat, quoted an unsourced statistic, and had a form that sent
 * nothing anywhere. __tests__/church-page.test.tsx keeps each of those from
 * coming back. Where a sentence below states a fact, the module it depends on
 * is named beside it so the two can be kept in step.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/church') },
  title: 'MyVow for Churches',
  description:
    'A scripture-grounded AI companion, a marketplace of Christian counselors and aggregate-only church insights. In development; request a briefing.',
}

/** The id of the form section. Every call to action on the page points here. */
const FORM_ID = 'request-briefing'

export default function ChurchB2BPage() {
  return (
    <div className="min-h-screen bg-white">
      {/* SECTION 1: Above-the-Fold Hero View */}
      <section className="relative pt-32 pb-20 lg:pt-40 lg:pb-28 overflow-hidden bg-gradient-to-br from-rose-50 via-white to-blue-50">
        <div className="absolute inset-0 pattern-dots opacity-50" />
        <div className="container relative z-10 px-4 mx-auto text-center max-w-4xl">
          <span className="inline-block py-1 px-3 rounded-full bg-blue-100 text-blue-900 text-sm font-semibold mb-6">
            For Churches &amp; Ministries
          </span>
          <h1 className="text-4xl md:text-5xl lg:text-6xl font-serif font-bold text-gray-900 mb-6 leading-tight">
            Lighten the Pastoral Counseling Burden. Give Your Congregation Scripture-Grounded Support at Any Hour.
          </h1>
          <p className="text-lg md:text-xl text-gray-600 mb-10 max-w-3xl mx-auto">
            An AI companion whose Bible quotations are checked before anyone sees them, a marketplace of
            Christian counselors and therapists, and a church dashboard that shows totals, never individuals.
          </p>
          <div className="flex flex-col items-center gap-4">
            <Button asChild size="lg" className="text-lg px-8 py-6 rounded-xl btn-gradient whitespace-normal h-auto">
              <AnchorLink targetId={FORM_ID}>Request a Briefing for Your Church</AnchorLink>
            </Button>
            {/* Churches are set up by MyVow staff after a briefing; billing then runs through Stripe. */}
            <p className="text-sm text-gray-500 flex items-center gap-2">
              <Info className="w-4 h-4 text-blue-600 shrink-0" />
              MyVow is in development and not yet open to churches. Requesting a briefing costs nothing.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 2: The Pastor's Administrative Bottleneck (The Problem) */}
      <section className="py-20 bg-white">
        <div className="container px-4 mx-auto max-w-5xl">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-serif font-bold text-gray-900 mb-4">
              Your Staff is Deeply Dedicated. But They Can&apos;t Be Available Around the Clock Alone.
            </h2>
            {/* Attributed to what pastors report, not to a specific study we
                have not verified. Kept because the owner asked for it. */}
            <p className="text-gray-600 max-w-2xl mx-auto">
              Pastors routinely tell us they spend 15-20% of their working week on counseling, on top of everything else the role asks of them.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-8">
            <div className="p-6 bg-gray-50 rounded-2xl border border-gray-100">
              <Clock className="w-10 h-10 text-rose-500 mb-4" />
              <h3 className="text-xl font-semibold mb-3">The 2 AM Crisis Reality</h3>
              <p className="text-gray-600">
                Marital stress, isolation, and mental health struggles don&apos;t wait for office hours. Congregants need scripturally grounded support when things are hardest, not only when the church office is open.
              </p>
            </div>
            <div className="p-6 bg-gray-50 rounded-2xl border border-gray-100">
              <Users className="w-10 h-10 text-rose-500 mb-4" />
              <h3 className="text-xl font-semibold mb-3">Pastoral Overwhelm</h3>
              <p className="text-gray-600">
                Counseling needs arrive on top of preaching, visiting, teaching and administration. When every conversation lands on the same few people, something else gives way.
              </p>
            </div>
            <div className="p-6 bg-gray-50 rounded-2xl border border-gray-100">
              <Search className="w-10 h-10 text-rose-500 mb-4" />
              <h3 className="text-xl font-semibold mb-3">The Referral Disconnect</h3>
              <p className="text-gray-600">
                When complex emotional trauma, addiction, or a deep marital impasse comes up, pastors often struggle to find a licensed Christian professional whose credentials and theological approach they can check before making a referral.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: How the System Empowers Your Church (The Solution) */}
      <section className="py-20 bg-gray-50">
        <div className="container px-4 mx-auto max-w-6xl">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-serif font-bold text-gray-900 mb-4">
              A Continuous Care System for Your People.
            </h2>
          </div>
          <div className="grid md:grid-cols-2 gap-8">
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <Smartphone className="w-10 h-10 text-blue-600 mb-2" />
                <CardTitle className="text-2xl">A Scripture-Grounded AI Companion</CardTitle>
              </CardHeader>
              {/* src/lib/scripture/turn.ts, src/lib/sermons/search.ts, src/lib/sermons/grounding.ts */}
              <CardContent className="text-gray-600 space-y-3">
                <p>
                  ChatRestore is a chat companion members can open on a phone or computer. It guides them through scripture-grounded reflection on their marriage and family. Every Bible verse it quotes is checked word for word against the World English Bible first, and a verse that cannot be verified is removed rather than shown.
                </p>
                <p>
                  If your church uploads its sermons, the companion can quote your own pastor&apos;s teaching to your members, attributed by sermon and preacher. Your sermons are searched only for your own congregation, and the verses in them go through the same check.
                </p>
                <p>It does not replace your pastoral team or a licensed counselor.</p>
              </CardContent>
            </Card>
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <Shield className="w-10 h-10 text-blue-600 mb-2" />
                <CardTitle className="text-2xl">Automated Safety Guardrails</CardTitle>
              </CardHeader>
              {/* src/lib/safety.ts, src/lib/safety/matcher.ts, src/lib/crisis-lock.ts, src/lib/closed-conversation.ts */}
              <CardContent className="text-gray-600 space-y-3">
                <p>
                  When a message clearly describes self-harm or physical danger, the conversation is locked and the member is shown an emergency screen with 911, the 988 Suicide &amp; Crisis Lifeline and the National Domestic Violence Hotline. Less clear messages get a second assessment, and concerning conversations can be referred to a person for review.
                </p>
                <p>
                  No filter catches every case. Because a screen can miss, ChatRestore is not an emergency service, we tell members so on every conversation, and the crisis numbers are always one tap away rather than shown only when the filter fires.
                </p>
              </CardContent>
            </Card>
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <Heart className="w-10 h-10 text-blue-600 mb-2" />
                <CardTitle className="text-2xl">Christian Counselor Marketplace</CardTitle>
              </CardHeader>
              {/* src/lib/coach-marketplace.ts, prisma ClinicalExtension, src/lib/baa.ts */}
              <CardContent className="text-gray-600">
                When a need goes beyond what the companion should handle, members can look for Christian marriage therapists and pastoral coaches in the MyVow marketplace. Therapists apply with their state license, National Provider Identifier and malpractice cover, and describe their theological framework, before they are reviewed for listing. Clinical sessions are refused unless the therapist has a signed business associate agreement on file.
              </CardContent>
            </Card>
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <LineChart className="w-10 h-10 text-blue-600 mb-2" />
                <CardTitle className="text-2xl">Aggregate Congregation Insights</CardTitle>
              </CardHeader>
              {/* src/lib/church/analytics.ts, src/lib/analytics/suppression.ts */}
              <CardContent className="text-gray-600">
                Your church dashboard shows totals only: how many members are active, how many used a preparation or learning course in the last {ENGAGEMENT_WINDOW_DAYS} days, and how many of your sermons are indexed. A figure that could describe fewer than {MIN_COHORT_SIZE} people is withheld. A church never sees any member&apos;s counseling, AI conversations, journals, crisis alerts or escalations, individually or as a count.
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* SECTION 4: Confidentiality (The Security Commitments) */}
      <section className="py-20 bg-plum-900 text-white">
        <div className="container px-4 mx-auto max-w-4xl text-center">
          <Lock className="w-16 h-16 mx-auto text-plum-300 mb-6" />
          <h2 className="text-3xl md:text-4xl font-serif font-bold mb-8">
            Built for Trust. We Do Not Sell Your Congregants&apos; Data.
          </h2>
          <div className="space-y-6 text-lg text-plum-100 max-w-3xl mx-auto text-left">
            {/* src/app/(main)/privacy/page.tsx */}
            <p>
              We do not sell members&apos; personal data, we do not run advertising trackers in the MyVow app, and we do not build advertising profiles from anyone&apos;s conversations. Our{' '}
              <Link href="/privacy" className="underline text-white">privacy policy</Link> sets this out.
            </p>
            {/* src/lib/encryption.ts, docs/superpowers/specs/2026-09-03-envelope-encryption-design.md */}
            <p>
              Sensitive records, including identity details, AI conversations and safety events, are encrypted with AES-256-GCM using envelope encryption: a data key encrypts the records, and a separate master key encrypts that data key. Clinical records are keyed to a pseudonymous identifier rather than to a member&apos;s account.
            </p>
            {/* src/lib/npp-text.ts, src/lib/disclosure-text.ts, src/lib/baa-text.ts */}
            <p>
              HIPAA applies to one part of MyVow: sessions with licensed clinical therapists booked through the marketplace, covered by our{' '}
              <Link href="/npp" className="underline text-white">Notice of Privacy Practices</Link> and by business associate agreements. ChatRestore, pastoral coaching, courses and community are spiritual and educational support, not healthcare, and HIPAA does not cover them.
            </p>
            <p>
              That is not the same as unprotected. Those conversations are covered by our privacy policy, by the encryption above, and by the pseudonym that keeps a member&apos;s identity apart from what they discuss; a church only ever sees totals, never a person. One limit is worth stating plainly: clergy and pastoral coaches are mandated reporters for abuse in many states, so a pastoral conversation is not automatically confidential. The disclosures members accept before using ChatRestore or a pastoral coach say all of this in plain words.
            </p>
            {/* src/lib/company.ts */}
            <p>
              MyVow is operated by {COMPANY.legalName}, a {COMPANY.entityType}. A public benefit corporation is required by its charter to weigh its stated mission alongside profit; that is a commitment in law, not a slogan.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 5: Tiered Church Pricing Grid */}
      {/*
        Rendered from CHURCH_TIERS in src/lib/pricing.ts -- the church plans (a
        congregation's access to ChatRestore), NOT the per-seat ENTERPRISE_TIERS
        for practitioners. The badge on the highlighted plan is rendered as text
        as well as colour, so a screen reader reaches it. The tiers' price and
        size come from the one constant; nothing is a literal here.
      */}
      <section className="py-20 bg-white">
        <div className="container px-4 mx-auto max-w-6xl">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-serif font-bold text-gray-900 mb-4">
              Published Plans for Churches and Ministries.
            </h2>
            {/* src/lib/church/subscription.ts: Stripe checkout from the church dashboard. */}
            <p className="text-gray-600 max-w-2xl mx-auto">
              List prices, per congregation, per month. Once your church is set up on MyVow, an administrator subscribes to Community or Impact by card from the church dashboard, through Stripe, and can cancel at any time. Enterprise is agreed with each network directly.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-8">
            {CHURCH_TIERS.map((tier) => (
              <Card
                key={tier.id}
                data-tier={tier.id}
                className={
                  tier.highlight
                    ? 'border-rose-200 shadow-md flex flex-col bg-rose-50/30'
                    : 'border-gray-200 flex flex-col'
                }
              >
                <CardHeader>
                  {tier.badge && (
                    <span
                      data-testid="tier-badge"
                      className="self-start rounded-full bg-rose-600 px-3 py-1 text-xs font-semibold text-white mb-2"
                    >
                      {tier.badge}
                    </span>
                  )}
                  <CardTitle className={tier.highlight ? 'text-2xl text-rose-900' : 'text-2xl'}>
                    {tier.name}
                  </CardTitle>
                  <CardDescription>{tier.blurb}</CardDescription>
                  <div className="mt-4">
                    <span className="text-4xl font-bold text-gray-900" data-testid="tier-price">
                      {tier.price}
                    </span>
                    {tier.cadence && <span className="text-gray-500">{tier.cadence}</span>}
                  </div>
                </CardHeader>
                <CardContent className="flex-1">
                  <p className="text-gray-600">{tier.size}</p>
                </CardContent>
                <CardFooter>
                  <Button asChild className={tier.highlight ? 'w-full btn-gradient' : 'w-full'} variant={tier.highlight ? 'default' : 'outline'}>
                    <AnchorLink targetId={FORM_ID}>Ask About {tier.name}</AnchorLink>
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 6: Bottom-of-Page Final Conversion Call-to-Action */}
      <section id={FORM_ID} className="py-24 bg-gradient-to-br from-blue-50 to-rose-50 scroll-mt-20">
        <div className="container px-4 mx-auto max-w-3xl text-center">
          <h2 className="text-4xl md:text-5xl font-serif font-bold text-gray-900 mb-6">
            Protect Your People. Support Your Pastoral Staff.
          </h2>
          <p className="text-xl text-gray-600 mb-10">
            MyVow is launching its MVP in 2026 and is not yet open to churches. Tell us about your church and we will arrange a briefing: what the platform does today, what is still in progress, and whether it fits your congregation.
          </p>

          <Card className="text-left border-0 shadow-lg">
            <CardContent className="pt-6">
              <BriefingRequestForm />
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  )
}
