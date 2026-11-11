import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Calendar, Heart, BookOpen, Users, ArrowRight, Play, ChevronRight, Sparkles, HeartHandshake, ShoppingBag } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { chatrestoreSiteHref, coachSiteHref } from '@/lib/site-urls'
import { MembershipPricing } from '@/components/marketing/MembershipPricing'
import { UpcomingEvents } from '@/components/marketing/UpcomingEvents'
import { LatestPosts } from '@/components/marketing/LatestPosts'
import { FamilyCollage } from '@/components/marketing/FamilyCollage'
import { HomeTestimonials } from '@/components/marketing/HomeTestimonials'
import { AnchorLink } from '@/components/ui/anchor-link'
import { LogoMark } from '@/components/brand/Logo'
import { headers } from 'next/headers'
import { JsonLd } from '@/components/seo/JsonLd'
import { jsonLdGraph, organizationJsonLd, pageMetadata, webSiteJsonLd } from '@/lib/seo'

/**
 * The homepage had no metadata of its own, so it inherited the (main) layout's
 * title and description -- the same pair every other page under that layout
 * inherited. It also had no canonical, which matters here because the site is
 * reachable on `myvow.online` and `www.myvow.online` and the homepage is the
 * one URL every external link points at.
 *
 * The description below leads with what someone in trouble would actually type
 * into a search box, rather than with the organisation's name.
 */
export const metadata = pageMetadata({
  title: 'MyVow — Christian Marriage Restoration, Counseling and Community',
  description:
    'Rebuild your marriage on God’s Word with scripture-anchored guidance, Christ-centered counseling, courses and a praying community. Start free with MyVow.',
  path: '/',
  // Led by the one measured keyword the get-found checklist asks for:
  // "christian marriage counseling", 9,900 US searches a month at difficulty 5
  // (DataForSEO, 9 Nov 2026). See docs/to-do-next/myvow-keywords-and-questions.md.
  keywords: [
    'christian marriage counseling',
    'christian marriage restoration',
    'christian marriage counseling online',
    'prayer for marriage restoration',
    'faith based marriage counseling',
    'how to save my marriage',
    'marriage restoration ministry',
  ],
})

export default async function Home() {
  // The CSP carries no 'unsafe-inline' for scripts, so JSON-LD needs the nonce
  // the middleware put on the request.
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <>
      {/*
        The Organization and WebSite nodes for the whole site, defined here
        because the homepage is the one page that is about the site itself.

        This also repairs a reference that was already being made: every blog
        article's JSON-LD names `${siteOrigin}/#organization` as its publisher
        (see lib/blog-seo.ts), but no page defined that node, so the @id
        resolved to nothing. A dangling @id tells a consumer no more than an
        absent one -- the articles claimed a publisher that did not exist.
      */}
      <JsonLd data={jsonLdGraph(organizationJsonLd(), webSiteJsonLd())} nonce={nonce} />

      {/* Hero Section - Eye-Catching Full Screen */}
      <section className="relative min-h-screen flex items-center justify-center overflow-hidden">
        {/* Animated Background */}
        <div className="absolute inset-0 bg-gradient-to-br from-rose-50 via-white to-blue-50" />
        <div className="absolute inset-0 pattern-dots" />
        
        {/* Floating decorative elements */}
        <div className="absolute top-20 left-10 w-72 h-72 bg-rose-400/20 rounded-full blur-3xl float-animation" />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-blue-400/20 rounded-full blur-3xl float-animation" style={{ animationDelay: '-3s' }} />
        <div className="absolute top-1/2 left-1/3 w-64 h-64 bg-mv-rose/10 rounded-full blur-2xl" />
        
        <div className="container relative z-10 px-4 py-20">
          <div className="max-w-5xl mx-auto text-center">
            {/* Logo Badge */}
            <div className="inline-flex items-center gap-3 px-6 py-3 rounded-full bg-white/80 backdrop-blur-sm shadow-lg mb-8 border border-rose-200">
              <LogoMark className="w-10 h-10" />
              <span className="text-plum-900 font-semibold">Restoring Homes Through Faith</span>
              <Heart className="w-4 h-4 text-red-500 animate-pulse" />
            </div>
            
            <h1 className="font-serif text-5xl md:text-7xl lg:text-8xl font-bold text-gray-900 mb-8 leading-tight">
              Rebuild your home on{' '}
              <span className="gradient-text">the WORD</span>
            </h1>
            
            <p className="text-xl md:text-2xl text-gray-600 mb-12 max-w-3xl mx-auto leading-relaxed">
              We restore broken homes through the transformative power of <span className="font-semibold text-plum-800">God&rsquo;s Word</span>, 
              faith-based principles, and Christ-centered marriage counseling.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-4 justify-center mb-12">
              <Button asChild size="lg" className="btn-gradient text-lg px-8 py-6 rounded-xl group">
                <AnchorLink targetId="events">
                  Join Our Next Workshop
                  <ArrowRight className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </AnchorLink>
              </Button>
              <Button asChild variant="outline" size="lg" className="text-lg px-8 py-6 rounded-xl border-2 hover:bg-rose-50">
                <Link href="/about">
                  <Play className="mr-2 w-5 h-5" />
                  Watch Our Story
                </Link>
              </Button>
            </div>
            
            {/* Stats */}
            <div className="flex flex-wrap justify-center gap-8 md:gap-16">
              {[
                { value: '2,500+', label: 'Combined Couples Counseled from our network' },
                { value: '15+', label: 'Years of Ministry' },
                { value: '95%', label: 'Success Rate' },
              ].map((stat, i) => (
                <div key={i} className="text-center">
                  <div className="text-3xl md:text-4xl font-bold gradient-text">{stat.value}</div>
                  <div className="text-gray-500 text-sm mt-1 max-w-[12rem] mx-auto text-balance">{stat.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        
        {/* Scroll indicator */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 animate-bounce">
          <div className="w-8 h-12 rounded-full border-2 border-rose-400 flex items-start justify-center p-2">
            <div className="w-1.5 h-3 bg-rose-400 rounded-full animate-pulse" />
          </div>
        </div>
      </section>

      {/* Mission Cards - Redesigned */}
      <section className="py-24 bg-white relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-rose-300 via-mv-rose to-rose-300" />
        
        <div className="container px-4">
          <div className="text-center mb-16">
            <span className="inline-block px-4 py-1 bg-rose-100 text-plum-900 rounded-full text-sm font-semibold mb-4">Our Programs</span>
            <h2 className="font-serif text-4xl md:text-5xl font-bold mb-4">How We Serve</h2>
            <p className="text-gray-600 max-w-2xl mx-auto text-lg">
              Comprehensive faith-based programs designed to strengthen marriages and restore families.
            </p>
          </div>
          
          {/* Five programs on a three-column grid: Marriage & Family Restoration
              leads as a full-bleed photo card spanning two columns, and the
              remaining four fill the rows beneath it.

              Swatches are spelled out in full -- Tailwind cannot generate
              class names built by interpolation. */}
          <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {/* Featured: the merged Marriage Principles + Family Restoration card. */}
            <Card className="group relative overflow-hidden border-0 shadow-xl hover:shadow-2xl transition-all duration-300 card-hover md:col-span-2 min-h-[420px]">
              <Image
                src="/family/khan.jpg"
                alt="A couple and their children together outdoors"
                fill
                sizes="(min-width: 1024px) 66vw, 100vw"
                className="object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-tr from-plum-950/90 via-plum-900/70 to-plum-800/30" />
              <CardContent className="relative z-10 flex h-full flex-col justify-end p-8 md:p-12 text-white">
                <div className="w-24 h-24 mb-6 rounded-3xl bg-white/15 backdrop-blur-sm ring-1 ring-white/25 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                  <HeartHandshake className="w-12 h-12 text-rose-200" />
                </div>
                <span className="inline-flex self-start items-center rounded-full bg-rose-400/25 px-3 py-1 text-xs font-semibold text-rose-100 mb-4">
                  Our Flagship Programme
                </span>
                <h3 className="font-serif text-3xl md:text-4xl font-bold mb-4">
                  Marriage Principles &amp; Family Restoration
                </h3>
                <p className="text-white/85 text-lg leading-relaxed max-w-2xl mb-6">
                  Biblical foundations for lasting unions through scripture-based teaching, joined to
                  the healing of broken relationships through faith and professional counselling.
                </p>
                <Link
                  href="/programs"
                  className="inline-flex items-center font-semibold text-rose-200 group-hover:gap-2 transition-all"
                >
                  Learn More <ChevronRight className="w-5 h-5 ml-1" />
                </Link>
              </CardContent>
            </Card>

            {[
              {
                icon: Calendar,
                title: 'Workshops & Events',
                desc: 'Interactive learning experiences and couples retreats that bring you face to face with people walking the same road.',
                href: '/events',
                tile: 'from-leaf-100 to-leaf-200',
                icon_color: 'text-leaf-700',
                wash: 'from-leaf-50',
              },
              {
                icon: Users,
                title: 'Experienced Counselling Coaches',
                desc: 'Find experienced coaches who help you navigate your pain and find lasting solutions.',
                href: coachSiteHref('/meet-your-coach'),
                tile: 'from-plum-100 to-plum-200',
                icon_color: 'text-plum-700',
                wash: 'from-plum-50',
              },
              {
                icon: Sparkles,
                title: 'ChatRestore',
                desc: 'A scripture-anchored AI companion available to you around the clock, and never more than a step from a real counsellor.',
                href: '/chatrestore',
                tile: 'from-rose-200 to-plum-200',
                icon_color: 'text-plum-700',
                wash: 'from-rose-50',
              },
              {
                icon: ShoppingBag,
                title: 'Shop',
                desc: 'Courses, books and materials developed by experts to empower you to win.',
                href: '/shop',
                tile: 'from-rose-100 to-rose-200',
                icon_color: 'text-rose-600',
                wash: 'from-rose-50',
              },
            ].map((item, i) => (
              <Card
                key={i}
                className="group relative overflow-hidden border-0 shadow-xl hover:shadow-2xl transition-all duration-300 card-hover min-h-[360px]"
              >
                <div className={`absolute inset-0 bg-gradient-to-b ${item.wash} to-white`} />
                <CardContent className="relative z-10 flex h-full flex-col p-8 md:p-10">
                  <div
                    className={`w-24 h-24 mb-7 rounded-3xl bg-gradient-to-br ${item.tile} flex items-center justify-center shadow-lg group-hover:scale-110 group-hover:-rotate-3 transition-transform`}
                  >
                    <item.icon className={`w-12 h-12 ${item.icon_color}`} />
                  </div>
                  <h3 className="font-semibold text-2xl mb-3 group-hover:text-plum-800 transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-gray-600 text-lg leading-relaxed mb-6 flex-1">{item.desc}</p>
                  <Link
                    href={item.href}
                    className="inline-flex items-center text-plum-800 font-semibold group-hover:gap-2 transition-all"
                  >
                    Learn More <ChevronRight className="w-5 h-5 ml-1" />
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Impact Section - New */}
      <section className="py-24 bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white relative overflow-hidden">
        <div className="absolute inset-0 opacity-20">
          <div className="absolute top-20 left-20 w-96 h-96 bg-rose-400 rounded-full blur-[100px]" />
          <div className="absolute bottom-20 right-20 w-96 h-96 bg-blue-500 rounded-full blur-[100px]" />
        </div>
        
        <div className="container px-4 relative z-10">
          <div className="grid lg:grid-cols-2 gap-16 items-center">
            <div>
              <span className="inline-block px-4 py-1 bg-rose-400/20 text-rose-400 rounded-full text-sm font-semibold mb-6">Our Impact</span>
              <h2 className="font-serif text-4xl md:text-5xl font-bold mb-6">
                Transforming Lives, <span className="gradient-text-gold">Restoring Families</span>
              </h2>
              <p className="text-gray-300 text-lg leading-relaxed mb-8">
                For over 15 years, MyVow has been at the forefront of marriage restoration ministry. 
                Our Christ-centered approach has helped thousands of couples find healing and hope.
              </p>
              
              <div className="grid grid-cols-2 gap-6 mb-8">
                {[
                  { value: '98%', label: 'Program Completion Rate' },
                  { value: '2500+', label: 'Marriages Restored' },
                  { value: '50+', label: 'Trained Counselors' },
                  { value: '5', label: 'Countries Reached' },
                ].map((s, i) => (
                  <div key={i} className="bg-white/5 backdrop-blur-sm rounded-xl p-4 border border-white/10">
                    <div className="text-3xl font-bold gradient-text-gold">{s.value}</div>
                    <div className="text-gray-400 text-sm">{s.label}</div>
                  </div>
                ))}
              </div>
              
              <Button asChild size="lg" className="btn-gradient rounded-xl">
                <Link href="/about">Discover Our Story</Link>
              </Button>
            </div>
            
            <div className="relative">
              <FamilyCollage />
            </div>
          </div>
        </div>
      </section>

      {/* Testimonies: one row of approved testimonials, hidden while there are none */}
      <HomeTestimonials />

      {/* Featured Products Preview */}
      <section className="py-24 bg-gradient-to-b from-gray-50 to-white">
        <div className="container px-4">
          <div className="text-center mb-16">
            <span className="inline-block px-4 py-1 bg-mv-mist text-mv-plum rounded-full text-sm font-semibold mb-4">Ministry Resources</span>
            <h2 className="font-serif text-4xl md:text-5xl font-bold mb-4">Resources for Your Journey</h2>
            <p className="text-gray-600 max-w-2xl mx-auto text-lg">
              Faith-based books, courses, and materials to strengthen your marriage and home.
            </p>
          </div>
          
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
            {[
              { name: 'Marriage Restoration Guide', price: '$24.99', badge: 'Bestseller' },
              { name: 'Faith & Family Devotional', price: '$19.99', badge: 'New' },
              { name: 'Couples Workshop Bundle', price: '$49.99', badge: 'Popular' },
              { name: 'Healing Hearts Journal', price: '$14.99', badge: null },
            ].map((product, i) => (
              <Card key={i} className="overflow-hidden group card-hover border-0 shadow-lg">
                <div className="aspect-square bg-gradient-to-br from-rose-100 to-blue-100 relative overflow-hidden">
                  <div className="absolute inset-0 flex items-center justify-center">
                    <BookOpen className="w-20 h-20 text-plum-800/50" />
                  </div>
                  {product.badge && (
                    <span className="absolute top-4 left-4 px-3 py-1 bg-rose-400 text-white text-xs font-bold rounded-full">
                      {product.badge}
                    </span>
                  )}
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                    <Button variant="secondary" className="opacity-0 group-hover:opacity-100 transition-opacity">
                      Quick View
                    </Button>
                  </div>
                </div>
                <CardContent className="p-5">
                  <h4 className="font-semibold text-lg mb-2 group-hover:text-plum-800 transition-colors">{product.name}</h4>
                  <p className="text-plum-800 font-bold text-xl">{product.price}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          
          <div className="text-center mt-12">
            <Button asChild variant="outline" size="lg" className="rounded-xl border-2">
              <Link href="/shop">
                View All Resources
                <ArrowRight className="ml-2 w-5 h-5" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Upcoming events */}
      <UpcomingEvents />

      {/* From the blog */}
      <LatestPosts />

      {/* Membership */}
      <MembershipPricing />

      {/* CTA Section */}
      <section className="py-24 mv-gradient-hero relative overflow-hidden">
        <div className="absolute inset-0 pattern-dots opacity-20" />
        
        <div className="container px-4 relative z-10 text-center">
          <div className="max-w-3xl mx-auto">
            <h2 className="font-serif text-4xl md:text-5xl font-bold text-white mb-6">
              Ready to Transform Your Marriage?
            </h2>
            <p className="text-white/90 text-xl mb-10">
              Take the first step towards a stronger, faith-filled relationship. 
              Join our community of couples committed to building lasting homes.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button asChild size="lg" className="bg-white text-plum-800 hover:bg-gray-100 text-lg px-8 py-6 rounded-xl shadow-xl">
                <Link href="/contact">Get in Touch</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-2 border-white text-white hover:bg-white/10 text-lg px-8 py-6 rounded-xl">
                <Link href={chatrestoreSiteHref('/app')}>Meet ChatRestore</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}