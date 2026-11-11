import Link from 'next/link'
import { Check, Sparkles } from 'lucide-react'
import { Logo } from '@/components/brand/Logo'

export interface AuthBenefit {
  title: string
  body: string
}

/**
 * One background per portal, so each login page is recognisable at a glance.
 * Every tone is built from the four brand colours, deepened where needed so
 * white type clears AA.
 */
export type AuthTone = 'purple' | 'plum' | 'leaf' | 'forest' | 'rose' | 'ink'

const TONE_GRADIENT: Record<AuthTone, string> = {
  purple: 'mv-gradient-purple',
  plum: 'mv-gradient-hero',
  leaf: 'mv-gradient-leaf',
  forest: 'mv-gradient-forest',
  rose: 'mv-gradient-rose',
  ink: 'mv-gradient-ink',
}

/** Accent used for the icon, chip border and check marks on each tone. */
const TONE_ACCENT: Record<AuthTone, string> = {
  purple: 'text-mv-rose',
  plum: 'text-mv-rose',
  leaf: 'text-leaf-200',
  forest: 'text-leaf-300',
  rose: 'text-rose-100',
  ink: 'text-mv-rose',
}

const TONE_CHIP: Record<AuthTone, string> = {
  purple: 'bg-mv-rose/20',
  plum: 'bg-mv-rose/20',
  leaf: 'bg-white/20',
  forest: 'bg-white/20',
  rose: 'bg-white/25',
  ink: 'bg-mv-rose/20',
}

interface AuthShellProps {
  children: React.ReactNode
  /** Portal name shown above the benefits, e.g. "Coach Portal". */
  portal: string
  /** One-line promise for this audience. */
  headline: string
  /** Three to five reasons this portal is worth signing in to. */
  benefits: AuthBenefit[]
  /** Scripture or pull-quote anchoring the page. */
  quote?: { text: string; source: string }
  /** Background treatment; defaults to the plum brand tone. */
  tone?: AuthTone
}

/**
 * Two-column authentication layout.
 *
 * Left: what this portal gives you (collapses away on small screens).
 * Right: the form itself.
 */
export function AuthShell({
  children,
  portal,
  headline,
  benefits,
  quote,
  tone = 'plum',
}: AuthShellProps) {
  const gradient = TONE_GRADIENT[tone]
  const accent = TONE_ACCENT[tone]
  const chip = TONE_CHIP[tone]

  return (
    <div className="min-h-screen bg-white flex">
      {/* ---------------- Left: the pitch ---------------- */}
      <aside className={`hidden lg:flex lg:w-[46%] xl:w-1/2 relative ${gradient} text-mv-mist`}>
        <div className="absolute inset-0 pattern-dots opacity-[0.06]" />
        <div className="absolute -top-32 -left-32 w-[380px] h-[380px] rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -bottom-40 -right-24 w-[420px] h-[420px] rounded-full bg-white/[0.07] blur-3xl" />

        <div className="relative z-10 flex flex-col justify-between p-10 xl:p-14 w-full">
          <Link href="/" className="w-fit">
            <Logo tone="light" tagline="Restoring homes, one vow at a time" />
          </Link>

          <div className="py-10">
            <span className="inline-flex items-center gap-2 rounded-full bg-mv-mist/10 backdrop-blur px-3.5 py-1.5 text-xs border border-mv-mist/15 mb-6">
              <Sparkles className={`w-3 h-3 ${accent}`} />
              {portal}
            </span>

            <h2 className="font-serif text-3xl xl:text-4xl font-semibold leading-tight mb-8 max-w-md">
              {headline}
            </h2>

            <ul className="space-y-5 max-w-md">
              {benefits.map((benefit) => (
                <li key={benefit.title} className="flex gap-3.5">
                  <span
                    className={`mt-0.5 w-6 h-6 shrink-0 rounded-lg ${chip} flex items-center justify-center`}
                  >
                    <Check className={`w-3.5 h-3.5 ${accent}`} />
                  </span>
                  <div>
                    <p className="font-semibold text-mv-mist text-sm">{benefit.title}</p>
                    <p className="text-sm text-mv-mist/65 leading-relaxed mt-0.5">{benefit.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {quote ? (
            <blockquote className="max-w-md">
              <p className="font-serif text-lg italic leading-relaxed text-mv-mist/85">
                &ldquo;{quote.text}&rdquo;
              </p>
              <footer className="text-mv-mist/70 text-sm mt-2">— {quote.source}</footer>
            </blockquote>
          ) : (
            <span />
          )}
        </div>
      </aside>

      {/* ---------------- Right: the form ---------------- */}
      <div className="flex-1 flex flex-col bg-white">
        <div className="lg:hidden px-6 pt-8">
          <Link href="/" className="inline-flex items-center gap-3">
            <Logo />
            <span className="text-[11px] uppercase tracking-[0.2em] text-mv-ink/65">
              {portal}
            </span>
          </Link>
        </div>

        <div className="flex-1 flex items-center justify-center px-6 py-10 sm:px-12 lg:px-16 xl:px-24">
          {children}
        </div>

        <footer className="px-6 pb-8 sm:px-12 lg:px-16 xl:px-24">
          <p className="text-xs text-mv-ink/65">
            <Link href="/privacy" className="hover:text-mv-plum transition">
              Privacy Policy
            </Link>
            <span className="mx-2">·</span>
            <Link href="/terms" className="hover:text-mv-plum transition">
              Terms &amp; Conditions
            </Link>
            <span className="mx-2">·</span>
            <Link href="/refund" className="hover:text-mv-plum transition">
              Refund Policy
            </Link>
          </p>
        </footer>
      </div>
    </div>
  )
}
