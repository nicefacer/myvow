/**
 * What the boost store offers.
 *
 * The rule worth holding: a boost is PLACEMENT within a directory, so only
 * published things are offered. Offering a draft would be selling a move to
 * somewhere nobody can see, and would imply that paying publishes it -- which
 * it does not.
 *
 * Ownership here must be the same predicate the payment route enforces. If
 * the two drifted, the store would offer something the route then refused with
 * a 404, which reads to the buyer as a broken button.
 */
import { groupByType, listBoostableEntities, type BoostableEntity } from '@/lib/boost/mine'
import { BOOST_TYPES } from '@/lib/boost/catalogue'

const profileFind = jest.fn()
const blogFind = jest.fn()
const eventFind = jest.fn()
const programFind = jest.fn()
const productFind = jest.fn()
const groupFind = jest.fn()
const serviceFind = jest.fn()

jest.mock('@/lib/prisma', () => ({
  prisma: {
    coachProfile: { findUnique: (...a: unknown[]) => profileFind(...a) },
    blogPost: { findMany: (...a: unknown[]) => blogFind(...a) },
    event: { findMany: (...a: unknown[]) => eventFind(...a) },
    programListing: { findMany: (...a: unknown[]) => programFind(...a) },
    product: { findMany: (...a: unknown[]) => productFind(...a) },
    group: { findMany: (...a: unknown[]) => groupFind(...a) },
    coachService: { findMany: (...a: unknown[]) => serviceFind(...a) },
  },
}))

const HOUR = 60 * 60 * 1000

beforeEach(() => {
  for (const fn of [blogFind, eventFind, programFind, productFind, groupFind, serviceFind]) {
    fn.mockReset()
    fn.mockResolvedValue([])
  }
  profileFind.mockReset()
  profileFind.mockResolvedValue(null)
})

describe('only published things are offered', () => {
  it('asks for PUBLISHED blog posts only', async () => {
    await listBoostableEntities('u1')
    expect(blogFind.mock.calls[0][0].where).toMatchObject({
      authorId: 'u1',
      status: 'PUBLISHED',
    })
  })

  it('asks for PUBLISHED events, programs and products only', async () => {
    await listBoostableEntities('u1')
    expect(eventFind.mock.calls[0][0].where).toMatchObject({ status: 'PUBLISHED' })
    expect(programFind.mock.calls[0][0].where).toMatchObject({ status: 'PUBLISHED' })
    expect(productFind.mock.calls[0][0].where).toMatchObject({ status: 'PUBLISHED' })
  })

  it('asks for LISTED groups only', async () => {
    // An unlisted group is not in the directory a boost moves things within.
    await listBoostableEntities('u1')
    expect(groupFind.mock.calls[0][0].where).toMatchObject({
      createdByUserId: 'u1',
      isListed: true,
    })
  })

  it('does not offer an unpublished storefront', async () => {
    profileFind.mockResolvedValue({
      id: 'p1',
      displayName: 'Coach',
      isPublished: false,
      boostedUntil: null,
    })
    const entities = await listBoostableEntities('u1')
    expect(entities.find((e) => e.entityType === 'COACH_PROFILE')).toBeUndefined()
  })

  it('offers a published storefront', async () => {
    profileFind.mockResolvedValue({
      id: 'p1',
      displayName: 'Dr Sarah',
      isPublished: true,
      boostedUntil: null,
    })
    const entities = await listBoostableEntities('u1')
    expect(entities).toEqual([
      { entityType: 'COACH_PROFILE', entityId: 'p1', title: 'Dr Sarah', boostedUntil: null },
    ])
  })
})

describe('ownership matches the payment route', () => {
  it('scopes every query to this person', async () => {
    await listBoostableEntities('u9')
    expect(blogFind.mock.calls[0][0].where.authorId).toBe('u9')
    expect(eventFind.mock.calls[0][0].where.submittedByUserId).toBe('u9')
    expect(programFind.mock.calls[0][0].where.submittedByUserId).toBe('u9')
    expect(productFind.mock.calls[0][0].where.sellerUserId).toBe('u9')
    expect(groupFind.mock.calls[0][0].where.createdByUserId).toBe('u9')
    expect(serviceFind.mock.calls[0][0].where.profile).toEqual({ userId: 'u9' })
    expect(profileFind.mock.calls[0][0].where).toEqual({ userId: 'u9' })
  })
})

describe('a running boost is reported, an expired one is not', () => {
  it('reports a live boost', async () => {
    const until = new Date(Date.now() + HOUR)
    blogFind.mockResolvedValue([{ id: 'b1', title: 'Post', boostedUntil: until }])
    const entities = await listBoostableEntities('u1')
    expect(entities[0].boostedUntil).toBe(until.toISOString())
  })

  it('treats an expired boost as no boost, so it can be bought again', async () => {
    blogFind.mockResolvedValue([
      { id: 'b1', title: 'Post', boostedUntil: new Date(Date.now() - HOUR) },
    ])
    const entities = await listBoostableEntities('u1')
    expect(entities[0].boostedUntil).toBeNull()
  })
})

describe('titles', () => {
  it('falls back rather than rendering an empty row', async () => {
    blogFind.mockResolvedValue([{ id: 'b1', title: '   ', boostedUntil: null }])
    const entities = await listBoostableEntities('u1')
    expect(entities[0].title).toBe('Untitled')
  })

  it('reads name rather than title where that is the column', async () => {
    productFind.mockResolvedValue([{ id: 'pr1', name: 'Workbook', boostedUntil: null }])
    groupFind.mockResolvedValue([{ id: 'g1', name: 'Tuesday Group', boostedUntil: null }])
    const entities = await listBoostableEntities('u1')
    expect(entities.map((e) => e.title).sort()).toEqual(['Tuesday Group', 'Workbook'])
  })
})

describe('one failing query does not take the store down', () => {
  it('still returns the other types when a read throws', async () => {
    // A member with no coach profile should see fewer options, not an error.
    profileFind.mockRejectedValue(new Error('no profile'))
    serviceFind.mockRejectedValue(new Error('no profile'))
    blogFind.mockResolvedValue([{ id: 'b1', title: 'Post', boostedUntil: null }])
    const entities = await listBoostableEntities('u1')
    expect(entities).toHaveLength(1)
    expect(entities[0].entityType).toBe('BLOG_POST')
  })
})

describe('groupByType', () => {
  const rows: BoostableEntity[] = [
    { entityType: 'BLOG_POST', entityId: 'b1', title: 'One', boostedUntil: null },
    { entityType: 'BLOG_POST', entityId: 'b2', title: 'Two', boostedUntil: null },
    { entityType: 'PRODUCT', entityId: 'p1', title: 'Workbook', boostedUntil: null },
  ]

  it('groups items under their type', () => {
    const groups = groupByType(rows)
    expect(groups).toHaveLength(2)
    expect(groups.find((g) => g.entityType === 'BLOG_POST')?.items).toHaveLength(2)
    expect(groups.find((g) => g.entityType === 'PRODUCT')?.items).toHaveLength(1)
  })

  it('carries the catalogue label and placement, not a raw enum', () => {
    const group = groupByType(rows)[0]
    expect(group.label).toBe(BOOST_TYPES[group.entityType].label)
    expect(group.placement).toBe(BOOST_TYPES[group.entityType].placement)
  })

  it('returns nothing for an empty list', () => {
    expect(groupByType([])).toEqual([])
  })
})
