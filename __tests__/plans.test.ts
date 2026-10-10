import {
  canAccess,
  resolvePlan,
  PLAN_RANK,
  FEATURE_MIN_PLAN,
  type Plan,
  type Feature,
  ROLE_PLAN_FLOOR,
} from '@/lib/plans'

describe('PLAN_RANK', () => {
  it('orders FREE < STANDER < MIRACLE', () => {
    expect(PLAN_RANK.FREE).toBeLessThan(PLAN_RANK.STANDER)
    expect(PLAN_RANK.STANDER).toBeLessThan(PLAN_RANK.MIRACLE)
  })
})

describe('FEATURE_MIN_PLAN matrix', () => {
  it('matches the owner-confirmed 2026-09-24 plan-gating matrix', () => {
    const expected: Record<Feature, Plan> = {
      'chat.unlimited': 'MIRACLE',
      learning_path: 'STANDER',
      prayer_fasting_ai: 'MIRACLE',
      couples_link: 'MIRACLE',
      retreats: 'MIRACLE',
      prayer_circles: 'MIRACLE',
      'support.livechat': 'STANDER',
      community: 'FREE',
      checkins: 'FREE',
      shop: 'FREE',
      blog: 'FREE',
      events: 'FREE',
      friends: 'FREE',
      community_groups: 'STANDER',
      testimonials: 'FREE',
      ai_content: 'STANDER',
    }
    expect(FEATURE_MIN_PLAN).toEqual(expected)
  })
})

describe('canAccess', () => {
  it('a FREE user cannot reach a MIRACLE-only feature', () => {
    expect(canAccess('FREE', 'prayer_circles')).toBe(false)
  })
  it('a STANDER user can reach a STANDER feature but not a MIRACLE one', () => {
    expect(canAccess('STANDER', 'learning_path')).toBe(true)
    expect(canAccess('STANDER', 'retreats')).toBe(false)
  })
  it('a MIRACLE user can reach everything', () => {
    for (const feature of Object.keys(FEATURE_MIN_PLAN) as Feature[]) {
      expect(canAccess('MIRACLE', feature)).toBe(true)
    }
  })
  it('every plan can reach an all-plans feature', () => {
    for (const plan of ['FREE', 'STANDER', 'MIRACLE'] as Plan[]) {
      expect(canAccess(plan, 'testimonials')).toBe(true)
    }
  })
})

describe('resolvePlan (grace + GUEST->FREE)', () => {
  it('no subscription row resolves to FREE', () => {
    expect(resolvePlan(null)).toBe('FREE')
    expect(resolvePlan(undefined)).toBe('FREE')
  })
  it('ACTIVE keeps the paid tier', () => {
    expect(resolvePlan({ tier: 'STANDER', status: 'ACTIVE' })).toBe('STANDER')
    expect(resolvePlan({ tier: 'MIRACLE', status: 'ACTIVE' })).toBe('MIRACLE')
  })
  it('PAST_DUE is a grace period: the paid tier is kept', () => {
    expect(resolvePlan({ tier: 'STANDER', status: 'PAST_DUE' })).toBe('STANDER')
    expect(resolvePlan({ tier: 'MIRACLE', status: 'PAST_DUE' })).toBe('MIRACLE')
  })
  it('CANCELED drops to FREE regardless of tier', () => {
    expect(resolvePlan({ tier: 'MIRACLE', status: 'CANCELED' })).toBe('FREE')
  })
  it('any other status drops to FREE', () => {
    expect(resolvePlan({ tier: 'STANDER', status: 'PENDING' })).toBe('FREE')
  })
  it('a GUEST-tier row (or any unrecognized tier) resolves to FREE', () => {
    expect(resolvePlan({ tier: 'GUEST', status: 'ACTIVE' })).toBe('FREE')
    expect(resolvePlan({ tier: 'FREE', status: 'ACTIVE' })).toBe('FREE')
  })
})

describe('resolvePlan (compUntil affiliate-reward comp floor, Slice 5 Friends owner-confirmed 2026-09-25)', () => {
  const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const past = new Date(Date.now() - 24 * 60 * 60 * 1000)

  it('an active compUntil floors a FREE/no-row user at STANDER', () => {
    expect(resolvePlan({ tier: 'FREE', status: 'ACTIVE', compUntil: future })).toBe('STANDER')
    expect(resolvePlan({ tier: 'GUEST', status: 'CANCELED', compUntil: future })).toBe('STANDER')
  })

  it('a compUntil in the past lapses on its own -- no different from having none', () => {
    expect(resolvePlan({ tier: 'FREE', status: 'ACTIVE', compUntil: past })).toBe('FREE')
  })

  it('an active compUntil is immune to the Stripe downgrade path clobbering tier/status', () => {
    // downgradeAiSubscriptionToFree (src/lib/ai-subscription.ts) only ever
    // writes tier: 'FREE', status: 'CANCELED' -- exactly this shape.
    expect(resolvePlan({ tier: 'FREE', status: 'CANCELED', compUntil: future })).toBe('STANDER')
  })

  it('stacks as credit rather than downgrading: a higher real-billed tier wins over the STANDER comp floor', () => {
    expect(resolvePlan({ tier: 'MIRACLE', status: 'ACTIVE', compUntil: future })).toBe('MIRACLE')
  })

  it('accepts compUntil as an ISO string (as it comes back from JSON), not only a Date', () => {
    expect(resolvePlan({ tier: 'FREE', status: 'ACTIVE', compUntil: future.toISOString() })).toBe('STANDER')
  })

  it('no compUntil at all behaves exactly as before', () => {
    expect(resolvePlan({ tier: 'STANDER', status: 'ACTIVE' })).toBe('STANDER')
    expect(resolvePlan({ tier: 'FREE', status: 'ACTIVE', compUntil: null })).toBe('FREE')
  })
})

describe('resolvePlan (COACH membership floor, owner-confirmed 2026-10-10)', () => {
  const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

  it('floors an approved coach with no subscription row at MIRACLE', () => {
    // ChatRestore is included in the coach membership: a coach never sees a
    // paywall and never needs a CovenantSubscription row to use it.
    expect(resolvePlan(null, 'COACH')).toBe('MIRACLE')
    expect(resolvePlan(undefined, 'COACH')).toBe('MIRACLE')
  })

  it('is immune to the Stripe downgrade path clobbering tier/status', () => {
    // downgradeAiSubscriptionToFree only ever writes tier/status, so it can
    // never observe this floor -- the same property compUntil has.
    expect(resolvePlan({ tier: 'FREE', status: 'CANCELED' }, 'COACH')).toBe('MIRACLE')
  })

  it('never downgrades a coach who also pays: max wins', () => {
    expect(resolvePlan({ tier: 'MIRACLE', status: 'ACTIVE' }, 'COACH')).toBe('MIRACLE')
  })

  it('beats a lower comp floor rather than being overridden by it', () => {
    expect(resolvePlan({ tier: 'FREE', status: 'ACTIVE', compUntil: future }, 'COACH')).toBe('MIRACLE')
  })

  it('leaves every non-coach role exactly as it was', () => {
    // role is COACH only after an admin approves the application, so a
    // pending applicant (MEMBER) must gain nothing here.
    for (const role of ['MEMBER', 'VOLUNTEER', 'STAFF', 'ADMIN', 'SUPER_ADMIN', 'GUEST'] as const) {
      expect(resolvePlan(null, role)).toBe('FREE')
      expect(resolvePlan({ tier: 'STANDER', status: 'ACTIVE' }, role)).toBe('STANDER')
    }
  })

  it('behaves exactly as before when no role is passed', () => {
    expect(resolvePlan(null)).toBe('FREE')
    expect(resolvePlan({ tier: 'STANDER', status: 'ACTIVE' })).toBe('STANDER')
  })
})

describe('ROLE_PLAN_FLOOR', () => {
  it('floors COACH and nothing else', () => {
    expect(ROLE_PLAN_FLOOR).toEqual({ COACH: 'MIRACLE' })
  })
})
