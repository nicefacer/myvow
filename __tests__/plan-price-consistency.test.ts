/**
 * One price per plan, everywhere a member can see it.
 *
 * Covenant Stander and Miracle Mirror are one subscription (src/lib/plans.ts
 * gates on a single tier; POST /api/stripe/checkout sells it). They were once
 * shown at $9.99, $19 and $19.99 on different pages. Every display now reads
 * PLAN_PRICE in src/lib/pricing.ts; these tests keep it that way.
 */
import fs from 'fs'
import path from 'path'
import { MATRIMONY_TIERS, MYVOW_AI_TIERS, PLAN_PRICE, PLAN_PRICE_MONTHLY } from '@/lib/pricing'

const ROOT = path.resolve(__dirname, '..')

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : []
  })
}

describe('plan prices', () => {
  it('shows the same Stander and Miracle price in both tier lists', () => {
    for (const list of [MATRIMONY_TIERS, MYVOW_AI_TIERS]) {
      expect(list.find((t) => t.id === 'STANDER')!.price).toBe(PLAN_PRICE.STANDER)
      expect(list.find((t) => t.id === 'MIRACLE')!.price).toBe(PLAN_PRICE.MIRACLE)
    }
  })

  it('derives the compact monthly labels from the same prices', () => {
    expect(PLAN_PRICE_MONTHLY.STANDER).toBe(`${PLAN_PRICE.STANDER}/mo`)
    expect(PLAN_PRICE_MONTHLY.MIRACLE).toBe(`${PLAN_PRICE.MIRACLE}/mo`)
  })

  it('never hard-codes a plan price next to a plan name outside pricing.ts', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(path.join(ROOT, 'src'))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/')
      if (rel === 'src/lib/pricing.ts') continue
      const text = fs.readFileSync(file, 'utf8')
      // A plan name followed within one line by a literal dollar amount.
      if (/(Covenant Stander|Miracle Mirror)[^\n]{0,80}'\$\d/.test(text)) offenders.push(rel)
      if (/\$(9|19|29|49)(\.99)?\/mo/.test(text)) offenders.push(rel)
      if (/'\$(9|29)\.99'/.test(text)) offenders.push(rel)
    }
    expect(offenders).toEqual([])
  })
})
