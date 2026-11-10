import Link from 'next/link'
import { Check } from 'lucide-react'
import { MATRIMONY_TIERS } from '@/lib/pricing'

/**
 * Membership pricing table.
 *
 * Shared by the Matrimony+ coach landing page and the main homepage so the
 * tiers can never drift apart between the two.
 */

interface MembershipPricingProps {
  /** Small label above the heading. */
  eyebrow?: string
  heading?: string
  subheading?: string
  /** Anchor id, so in-page "#pricing" links keep working. */
  id?: string
  className?: string
}

export function MembershipPricing({
  eyebrow = 'Membership',
  heading = 'Invest in your covenant.',
  subheading = 'Accessible options designed to scale with your restoration journey.',
  id = 'pricing',
  className = 'mv-gradient-mist py-24 px-4 border-t border-mv-plum/10',
}: MembershipPricingProps) {
  return (
    <section id={id} className={className}>
      <div className="container mx-auto max-w-6xl">
        <div className="text-center mb-16 max-w-3xl mx-auto">
          <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
            {eyebrow}
          </span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-mv-plum mt-3 mb-4 leading-tight">
            {heading}
          </h2>
          <p className="text-mv-ink/70 text-lg">{subheading}</p>
        </div>

        <div className="grid gap-6 md:grid-cols-3 items-stretch">
          {MATRIMONY_TIERS.map((tier) => (
            <div
              key={tier.name}
              className={
                'rounded-3xl p-8 border transition-all flex flex-col ' +
                (tier.highlight
                  ? 'bg-mv-plum text-mv-mist border-mv-rose shadow-2xl scale-100 md:scale-[1.03] relative z-10'
                  : 'bg-white border-mv-plum/10 shadow-sm')
              }
            >
              <div
                className={
                  'text-xs uppercase tracking-wider font-semibold ' +
                  (tier.highlight ? 'text-mv-rose-soft' : 'text-mv-leaf')
                }
              >
                {tier.tag}
              </div>

              <h3
                className={
                  'font-serif text-3xl mt-3 ' +
                  (tier.highlight ? 'text-mv-mist' : 'text-mv-plum')
                }
              >
                {tier.name}
              </h3>

              <div className="mt-5 flex items-baseline gap-1 mb-8">
                <span
                  className={
                    'font-serif text-5xl font-bold ' +
                    (tier.highlight ? 'text-mv-rose-soft' : 'text-mv-plum')
                  }
                >
                  {tier.price}
                </span>
                <span
                  className={
                    'text-sm font-medium ' +
                    (tier.highlight ? 'text-mv-mist/80' : 'text-mv-ink/65')
                  }
                >
                  {tier.cadence}
                </span>
              </div>

              <ul className="space-y-4 mb-8 flex-1">
                {tier.features.map((feature) => (
                  <li key={feature} className="flex gap-3 items-start">
                    <Check
                      className={
                        'w-5 h-5 flex-shrink-0 mt-0.5 ' +
                        (tier.highlight ? 'text-mv-rose-soft' : 'text-mv-leaf')
                      }
                    />
                    <span className={tier.highlight ? 'text-mv-mist/90' : 'text-mv-ink/85'}>
                      {feature}
                    </span>
                  </li>
                ))}
              </ul>

              <Link href={`/register?plan=${tier.name.toLowerCase().replace(/\s+/g, '-')}`}>
                <button
                  className={`w-full py-4 px-6 rounded-xl font-bold transition-colors min-h-[48px] ${
                    tier.highlight
                      ? 'bg-mv-rose hover:bg-mv-rose-soft text-plum-950'
                      : 'bg-mv-plum hover:bg-mv-plum-soft text-mv-mist'
                  }`}
                >
                  Select {tier.name}
                </button>
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
