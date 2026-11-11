/**
 * @jest-environment node
 */

/**
 * The rules behind the church dashboard, without a database.
 *
 * The integration suite proves the page renders the right numbers for a known
 * congregation. These pin the decisions underneath: when a figure is
 * withheld, which categories a church may never be shown, what billing facts
 * exist, and that the pre-suppression rollup table stays out of reach of any
 * church-facing code.
 */
import fs from 'fs'
import path from 'path'
import { suppressEngagement } from '@/lib/church/analytics'
import { churchBillingView, publishedPlanFor } from '@/lib/church/billing'
import { MIN_COHORT_SIZE } from '@/lib/analytics/suppression'

const ROOT = path.join(__dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

describe('suppressEngagement', () => {
  it('shows the count when both sides of the partition reach the floor', () => {
    expect(suppressEngagement({ activeMembers: 30, usingCourses: 13 })).toEqual({
      usingCourses: { value: 13, suppressed: false },
    })
  })

  it('withholds a small count rather than showing it', () => {
    expect(suppressEngagement({ activeMembers: 40, usingCourses: 3 })).toEqual({
      usingCourses: { value: null, suppressed: true },
    })
  })

  it('withholds a zero rather than reporting "nobody"', () => {
    expect(suppressEngagement({ activeMembers: 40, usingCourses: 0 }).usingCourses).toEqual({
      value: null,
      suppressed: true,
    })
  })

  it('withholds a large count when the complement is small (complementary suppression)', () => {
    // 12 using and 2 not: the church sees 14 members on its roster, so
    // showing 12 would tell it exactly two people are not using courses.
    expect(suppressEngagement({ activeMembers: 14, usingCourses: 12 }).usingCourses).toEqual({
      value: null,
      suppressed: true,
    })
  })

  it('treats the floor itself as visible, one below it as withheld', () => {
    const at = MIN_COHORT_SIZE
    expect(suppressEngagement({ activeMembers: at * 2, usingCourses: at }).usingCourses).toEqual({
      value: at,
      suppressed: false,
    })
    expect(
      suppressEngagement({ activeMembers: at * 2, usingCourses: at - 1 }).usingCourses.suppressed
    ).toBe(true)
    expect(
      suppressEngagement({ activeMembers: at * 2 - 1, usingCourses: at }).usingCourses.suppressed
    ).toBe(true)
  })
})

describe('what a church may never be shown', () => {
  const analytics = read('src/lib/church/analytics.ts')
  const code = analytics
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')

  it.each([
    'counselingSession',
    'counselingMessage',
    'pastoralExtension',
    'covenantCaseProfile',
    'safetyEvent',
    'humanReview',
    'aiConversation',
    'firewallEvent',
    'escrowTransaction',
    'marriageMilestone',
  ])('church analytics never queries %s', (model) => {
    expect(code).not.toMatch(new RegExp(`prisma\\.${model}\\b`))
  })

  it('never writes the restoration, conflict or escalation columns', () => {
    expect(code).not.toMatch(/marriageRestorationSessionsCount/)
    expect(code).not.toMatch(/conflictResolutionSessionsCount/)
    expect(code).not.toMatch(/escalationsToHumanCount/)
  })

  it('matches engagement on subjectId, never on a user id', () => {
    expect(code).toMatch(/subjectId: \{ in: ids \}/)
    expect(code).not.toMatch(/userId/)
  })

  it('counts only courses explicitly marked for church aggregates', () => {
    expect(code).toMatch(/shownInChurchAggregates: true/)
    expect(code).toMatch(/audience: 'CLIENT'/)
  })
})

describe('ChurchDashboardMetric stays out of church-facing code', () => {
  // Its counts are stored before suppression, so reading it anywhere a church
  // can see would bypass the floor. Only the rollup writer may touch it.
  it('is referenced by src/lib/church/analytics.ts alone', () => {
    const offenders = walk(path.join(ROOT, 'src'))
      .filter((f) => /churchDashboardMetric|dashboardMetrics/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(ROOT, f).split(path.sep).join('/'))
    expect(offenders).toEqual(['src/lib/church/analytics.ts'])
  })
})

describe('church billing', () => {
  it('reports a never-billed church as not connected, with its stored tier and seats', () => {
    expect(churchBillingView({ subscriptionTier: 'COMMUNITY', maxMemberLicenses: 50 })).toEqual({
      billingConnected: false,
      status: 'NONE',
      planOnRecord: 'COMMUNITY',
      memberLicences: 50,
      hasBillingAccount: false,
    })
  })

  it('reports an active or past-due Stripe subscription as connected', () => {
    const active = churchBillingView({
      subscriptionTier: 'IMPACT',
      maxMemberLicenses: 2000,
      billingStatus: 'ACTIVE',
      stripeCustomerId: 'cus_123',
    })
    expect(active).toMatchObject({ billingConnected: true, status: 'ACTIVE', hasBillingAccount: true })
    expect(
      churchBillingView({ subscriptionTier: 'IMPACT', maxMemberLicenses: 2000, billingStatus: 'PAST_DUE' })
        .billingConnected
    ).toBe(true)
    expect(
      churchBillingView({ subscriptionTier: 'IMPACT', maxMemberLicenses: 50, billingStatus: 'CANCELED' })
        .billingConnected
    ).toBe(false)
  })

  it('narrows an unknown stored status to NONE rather than showing it', () => {
    expect(
      churchBillingView({ subscriptionTier: 'COMMUNITY', maxMemberLicenses: 50, billingStatus: 'WEIRD' })
        .status
    ).toBe('NONE')
  })

  it('resolves a stored tier to its published church plan, and legacy values to null', () => {
    // The default is now COMMUNITY, a real church plan -- the mismatch the old
    // 'Standard' default created is gone.
    expect(publishedPlanFor('COMMUNITY')?.id).toBe('COMMUNITY')
    expect(publishedPlanFor('impact')?.id).toBe('IMPACT')
    expect(publishedPlanFor('Enterprise')?.id).toBe('ENTERPRISE')
    // A legacy 'Standard' row still names no published plan, visibly.
    expect(publishedPlanFor('Standard')).toBeNull()
    // The per-seat practitioner tiers are a different list; a church tier query
    // must not resolve to them.
    expect(publishedPlanFor('Team')).toBeNull()
  })

  it('Church holds only the Stripe ids and a status -- never a card, invoice or amount', () => {
    const schema = read('prisma/schema.prisma')
    const church = schema.slice(schema.indexOf('model Church {'))
    const body = church.slice(0, church.indexOf('\n}'))
    expect(body).toMatch(/stripeCustomerId/)
    expect(body).toMatch(/stripeSubscriptionId\s+String\? @unique/)
    expect(body).toMatch(/billingStatus/)
    expect(body).not.toMatch(/invoice|paymentMethod|card|amount/i)
  })

  it('holds billingStatus to the four known states in the database', () => {
    const sql = read('prisma/migrations/20261101120000_church_billing/migration.sql')
    expect(sql).toMatch(/CHECK \("billingStatus" IN \('NONE', 'ACTIVE', 'PAST_DUE', 'CANCELED'\)\)/)
  })
})

describe('the dashboard source', () => {
  const page = read('src/app/church/dashboard/page.tsx')

  it.each(['4242', '$199', '199.00', 'Oct 1', 'Next Billing Date', 'Manage Billing', 'ACTIVE</span>'])(
    'does not contain the invented billing value %s',
    (s) => {
      expect(page).not.toContain(s)
    }
  )

  it('has no invented multipliers', () => {
    expect(page).not.toMatch(/\*\s*0\.\d/)
    expect(page).not.toMatch(/Math\.floor/)
  })

  it('renders no button without a handler', () => {
    expect(page).not.toMatch(/<button/)
  })

  it('keeps the privacy promise', () => {
    expect(page).toContain('MyVow does not show you what your members do here.')
    expect(page).toContain('not something this page will ever tell you.')
  })
})

describe('plain ASCII', () => {
  it.each([
    'src/lib/church/analytics.ts',
    'src/lib/church/billing.ts',
    'src/lib/church/billing-plans.ts',
    'src/lib/church/subscription.ts',
    'src/components/church/ChurchBillingPanel.tsx',
    'src/app/church/dashboard/page.tsx',
    'prisma/migrations/20261101120000_church_billing/migration.sql',
    'src/app/api/cron/church-metrics/route.ts',
    'prisma/migrations/20260916120000_church_metrics_truthful_columns/migration.sql',
    '__tests__/church-analytics.test.ts',
    '__tests__/church-analytics.integration.test.ts',
  ])('%s has no character above U+007F', (rel) => {
    const nonAscii = Array.from(read(rel)).filter((c) => c.codePointAt(0)! > 0x7f)
    expect(nonAscii).toEqual([])
  })
})
