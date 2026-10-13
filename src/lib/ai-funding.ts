/**
 * Investor-facing figures for ChatRestore.
 *
 * Rendered by the full prospectus at /chatrestore-funding on the main site and by
 * the overview at chatrestore.<host>/funding. Shared so the two cannot disagree
 * about the board, the risks, or the market numbers.
 */
import { ShieldCheck, Sparkles, TrendingUp } from 'lucide-react'

export const RISKS = [
  {
    icon: ShieldCheck,
    title: 'AI quality and safety',
    body: 'Safety workflows exist in the product, but domain evaluation, independent review, and red-team testing remain important pre-scale work.',
  },
  {
    icon: Sparkles,
    title: 'User adoption and retention',
    body: 'Paid conversion and repeat use have not been established here. The round funds a focused launch and measurement of real cohorts.',
  },
  {
    icon: TrendingUp,
    title: 'Cost to serve',
    body: 'Inference expense varies with usage and model choice. Actual cost per active user and gross margin must be measured as use grows.',
  },
]

