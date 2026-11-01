/**
 * Investor-facing figures for ChatRestore.
 *
 * Rendered by the full prospectus at /chatrestore-funding on the main site and by
 * the overview at chatrestore.<host>/funding. Shared so the two cannot disagree
 * about the board, the risks, or the market numbers.
 */
import { ShieldCheck, Sparkles, TrendingUp } from 'lucide-react'
import { PLAN_PRICE } from '@/lib/pricing'

export const MARKET_STATS = [
  { value: '40%', label: 'of US marriages end in divorce' },
  { value: '69%', label: 'of divorces initiated by women' },
  { value: '$15K+', label: 'median cost of a US divorce' },
  { value: '24M', label: 'women will face marital crisis' },
]

export const BOARD_SEATS = [
  { seat: 1, role: 'Founder', focus: 'Product strategy & vision', aligned: true },
  { seat: 2, role: 'Co-Founder', focus: 'Tech & engineering', aligned: true },
  { seat: 3, role: 'MyVow Entity', focus: 'Promotion & growth', aligned: true },
  { seat: 4, role: 'Supporter 1', focus: 'Capital safeguards', aligned: false },
  { seat: 5, role: 'Supporter 2', focus: 'Growth compliance', aligned: false },
]

export const RISKS = [
  {
    icon: ShieldCheck,
    title: 'App Store rejection',
    body: 'Positioned as a Spiritual Mentorship Companion — no clinical or medical terminology in metadata, marketing, or copy.',
  },
  {
    icon: Sparkles,
    title: 'AI hallucination',
    body: 'NVIDIA NeMo input/output rails intercept unsafe language. Abuse triggers immediately route to a static human lifeline screen.',
  },
  {
    icon: TrendingUp,
    title: 'Server cost blowout',
    body: `Serverless deployment pays per message. One paid subscriber (${PLAN_PRICE.STANDER}) funds infrastructure for ~100 free-tier users.`,
  },
]

