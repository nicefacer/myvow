import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

/**
 * Conduct and money are two tracks that never touch (amendment M3), and this
 * is the test that keeps them apart as the code grows.
 *
 * The rule, in the owner's decision: a report about how somebody behaved
 * cannot change a refund, a payout, or who wins a dispute -- and a dispute is
 * decided on the evidence of the work and nothing else. The reasoning is the
 * part worth keeping in mind while reading this file: if conduct could void a
 * refund, an accusation becomes a bargaining chip in every disagreement. A
 * seller losing a claim gains a reason to report the buyer; a buyer who wants
 * free work gains a reason to provoke a reply they can report. The tricks this
 * programme exists to block would be the ones it manufactured.
 *
 * Comments are not a boundary. This reads the files.
 */

const MONEY_DIRS = ['src/lib/money', 'src/lib/escrow', 'src/lib/disputes', 'src/lib/addons']

/** Anything that would mean a money path can see a conduct record. */
const FORBIDDEN = [
  /from\s+['"]@\/lib\/moderation\//,
  /import\(\s*['"]@\/lib\/moderation\//,
  /prisma\.conductReport/,
  /prisma\.conductAction/,
  /\bConductActionKind\b/,
  /\bactiveConductActions\b/,
]

function filesUnder(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...filesUnder(full))
    else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) out.push(full)
  }
  return out
}

describe('the money system cannot see the conduct track', () => {
  it('has the money directories it thinks it has', () => {
    // A rename that quietly emptied this list would make every case below
    // pass while checking nothing.
    for (const dir of MONEY_DIRS) {
      expect(filesUnder(dir).length).toBeGreaterThan(0)
    }
  })

  it('never imports the moderation library or reads a conduct record', () => {
    const offences: string[] = []
    for (const dir of MONEY_DIRS) {
      for (const file of filesUnder(dir)) {
        const source = readFileSync(file, 'utf8')
        for (const pattern of FORBIDDEN) {
          if (pattern.test(source)) offences.push(`${file} matches ${pattern}`)
        }
      }
    }
    expect(offences).toEqual([])
  })

  /**
   * The other direction matters less -- moderation reading a refund would be
   * ugly rather than dangerous -- but a moderator deciding somebody's conduct
   * while looking at what they are owed is exactly the conflation the owner
   * ruled out, so it is pinned too.
   */
  it('and the conduct library does not reach into the money system', () => {
    const source = readFileSync('src/lib/moderation/conduct.ts', 'utf8')
    for (const pattern of [
      /from\s+['"]@\/lib\/money\//,
      /from\s+['"]@\/lib\/escrow\//,
      /from\s+['"]@\/lib\/disputes\//,
      /prisma\.refundRequest/,
      /prisma\.disputeClaim/,
      /prisma\.shopSellerLedgerEntry/,
      /prisma\.escrowTransaction/,
    ]) {
      expect(source).not.toMatch(pattern)
    }
  })

  it('offers no money consequence in its own vocabulary', () => {
    const source = readFileSync('src/lib/moderation/conduct.ts', 'utf8')
    // The three consequences section 5a names, and no fourth.
    expect(source).toContain("'WARNING' | 'RESTRICTION' | 'REMOVAL'")
    for (const forbidden of [/\bforfeit/i, /\bfine\b/i, /withhold.*payout/i]) {
      // Allowed in prose that says these do NOT happen, so the check is on
      // code: strip comments first.
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      expect(code).not.toMatch(forbidden)
    }
  })
})
