import {
  canAccess,
  resolvePlan,
  PLAN_RANK,
  FEATURE_MIN_PLAN,
  type Plan,
  type Feature,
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
      community_groups: 'FREE',
      testimonials: 'FREE',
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
