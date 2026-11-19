/**
 * @jest-environment node
 */

/**
 * The rules around getting material into the comparison corpus, and the
 * query-hash discipline around reading it.
 *
 * The rights rule is the one with a letter from a publisher behind it. Sermon
 * ingestion already takes an attestation that a church may HOLD and SEARCH a
 * sermon; publishing it where another congregation's preacher will read it is
 * a different permission and is not implied by the first. These tests fix
 * which bands need a fresh attestation, so a later refactor cannot quietly
 * widen the set that does not.
 */
import {
  BANDS_REQUIRING_ATTESTATION,
  requiresRightsAttestation,
  slugify,
} from '@/lib/theology/sources'
import { hashQuery, normaliseQuery } from '@/lib/theology/comparison'

describe('requiresRightsAttestation', () => {
  it('requires one for every band that leaves the owning tenant', () => {
    expect(requiresRightsAttestation('SHARED_RESEARCH')).toBe(true)
    expect(requiresRightsAttestation('PUBLIC')).toBe(true)
  })

  it('does not require one to hold material inside the tenant', () => {
    // The ingestion attestation already covers holding and searching it.
    expect(requiresRightsAttestation('TENANT')).toBe(false)
    expect(requiresRightsAttestation('PRIVATE')).toBe(false)
  })

  it('names exactly the two outward bands', () => {
    // Pinned as a list as well as a predicate: adding a band to the enum
    // without deciding which side of this line it falls on should break a
    // test rather than default to "no attestation needed".
    expect([...BANDS_REQUIRING_ATTESTATION]).toEqual(['SHARED_RESEARCH', 'PUBLIC'])
  })
})

describe('slugify', () => {
  it('makes a readable, url-safe slug', () => {
    expect(slugify('Central Church of Christ')).toBe('central-church-of-christ')
  })

  it('namespaces a congregation so it cannot collide with a college', () => {
    expect(slugify('Central', 'church-central-oh')).toBe('central-church-central-oh')
  })

  it('never returns an empty slug', () => {
    expect(slugify('!!!')).toBe('source')
    expect(slugify('', 'church-x')).toBe('source-church-x')
  })

  it('bounds the length so the column cannot overflow', () => {
    expect(slugify('a'.repeat(200)).length).toBeLessThanOrEqual(72)
  })
})

describe('the query hash', () => {
  it('treats casing and spacing as the same subject', () => {
    expect(normaliseQuery('  Divorce  AND Remarriage ')).toBe('divorce and remarriage')
    expect(hashQuery('Divorce and remarriage')).toBe(hashQuery('divorce   and remarriage'))
  })

  it('distinguishes different subjects', () => {
    expect(hashQuery('divorce and remarriage')).not.toBe(hashQuery('instrumental music'))
  })

  it('does not carry the question text', () => {
    // A member asking "can I remarry after what my husband did" has told the
    // platform something about their marriage, and the audit table is read for
    // product analytics by people with no business knowing it.
    const sensitive = 'can I remarry after what my husband did'
    const hash = hashQuery(sensitive)
    expect(hash).toHaveLength(64)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toContain('husband')
  })
})
