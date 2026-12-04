/**
 * @jest-environment node
 */

/**
 * The knowledge corpus's object keys, and the isolation they carry.
 *
 * One storage credential reaches every object in the container, so a key is
 * the only thing distinguishing one tenant's material from another's. These
 * pin that a key cannot be crafted to name another denomination's prefix, that
 * a stored key is checked against the row that names it, and -- the point of
 * adding a second namespace rather than widening the first -- that what may be
 * uploaded under one prefix says nothing about the other.
 *
 * Node environment: under jsdom the Azure SDK resolves its browser build,
 * which Jest cannot parse. Same reason as storage-blob.test.ts.
 */
import {
  ALLOWED_CONTENT_TYPES,
  allowedContentTypesFor,
  canonicalStoredKey,
  KNOWLEDGE_CONTENT_TYPES,
  knowledgeKeyBelongsTo,
  objectKeyFor,
  objectKeyForResource,
  parseKnowledgeKey,
  parseSermonKey,
} from '@/lib/storage/blob'

const DENOM = '11111111-1111-4111-8111-111111111111'
const OTHER_DENOM = '22222222-2222-4222-8222-222222222222'
const CONTRIB = '33333333-3333-4333-8333-333333333333'
const OTHER_CONTRIB = '44444444-4444-4444-8444-444444444444'
const RESOURCE = '55555555-5555-4555-8555-555555555555'

const owner = { denominationId: DENOM, contributorId: CONTRIB, resourceId: RESOURCE }

describe('objectKeyForResource', () => {
  it('nests denomination, contributor and resource, in that order', () => {
    expect(objectKeyForResource({ ...owner, filename: 'sermon.mp3' })).toBe(
      `denominations/${DENOM}/contributors/${CONTRIB}/resources/${RESOURCE}/sermon.mp3`
    )
  })

  // The ids are path segments. An id of "../x" would move the object under
  // another denomination's prefix, so anything that is not a UUID is refused
  // before a key exists rather than sanitised into one.
  it('REGRESSION: refuses an id that is not a UUID', () => {
    for (const bad of ['../x', 'a/b', '', 'not-a-uuid', `${DENOM}/..`]) {
      expect(() => objectKeyForResource({ ...owner, denominationId: bad, filename: 'a.mp3' })).toThrow()
      expect(() => objectKeyForResource({ ...owner, contributorId: bad, filename: 'a.mp3' })).toThrow()
      expect(() => objectKeyForResource({ ...owner, resourceId: bad, filename: 'a.mp3' })).toThrow()
    }
  })

  // The filename comes from an upload form. It is reduced to a safe basename
  // by the same function the sermon keys use.
  it('REGRESSION: reduces a traversing filename to a safe basename', () => {
    const key = objectKeyForResource({ ...owner, filename: '../../../etc/passwd' })
    expect(key).toBe(
      `denominations/${DENOM}/contributors/${CONTRIB}/resources/${RESOURCE}/passwd`
    )
    expect(key).not.toContain('..')
  })

  it('REGRESSION: decodes an encoded separator before taking the basename', () => {
    const key = objectKeyForResource({ ...owner, filename: 'a%2F..%2Fb.mp3' })
    expect(parseKnowledgeKey(key)?.filename).toBe('b.mp3')
  })

  it('lowercases the ids so a key is canonical whatever case it was given', () => {
    // Letters in the hex, or the assertion would be vacuous.
    const mixed = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
    const key = objectKeyForResource({
      denominationId: mixed.toUpperCase(),
      contributorId: CONTRIB,
      resourceId: RESOURCE,
      filename: 'a.mp3',
    })
    expect(key).toContain(mixed)
    expect(key).not.toContain(mixed.toUpperCase())
    expect(knowledgeKeyBelongsTo(key, { ...owner, denominationId: mixed.toUpperCase() })).toBe(true)
  })
})

describe('knowledgeKeyBelongsTo', () => {
  const key = objectKeyForResource({ ...owner, filename: 'sermon.mp3' })

  it('accepts the row that owns it', () => {
    expect(knowledgeKeyBelongsTo(key, owner)).toBe(true)
  })

  // A corrupted or tampered key is exactly how one tenant's material would be
  // served as another's. Each of the three ids has to match.
  it('REGRESSION: refuses a key naming another denomination, contributor or resource', () => {
    expect(knowledgeKeyBelongsTo(key, { ...owner, denominationId: OTHER_DENOM })).toBe(false)
    expect(knowledgeKeyBelongsTo(key, { ...owner, contributorId: OTHER_CONTRIB })).toBe(false)
    expect(knowledgeKeyBelongsTo(key, { ...owner, resourceId: DENOM })).toBe(false)
  })

  it('REGRESSION: refuses a sermon key, however well formed', () => {
    const sermonKey = objectKeyFor({ churchId: DENOM, sermonId: RESOURCE, filename: 'a.mp3' })
    expect(knowledgeKeyBelongsTo(sermonKey, owner)).toBe(false)
  })
})

describe('the two namespaces stay apart', () => {
  const knowledgeKey = objectKeyForResource({ ...owner, filename: 'a.mp3' })
  const sermonKey = objectKeyFor({ churchId: DENOM, sermonId: RESOURCE, filename: 'a.mp3' })

  it('each parser recognises only its own shape', () => {
    expect(parseKnowledgeKey(knowledgeKey)).not.toBeNull()
    expect(parseKnowledgeKey(sermonKey)).toBeNull()
    expect(parseSermonKey(sermonKey)).not.toBeNull()
    expect(parseSermonKey(knowledgeKey)).toBeNull()
  })

  it('canonicalStoredKey accepts both and refuses anything else', () => {
    expect(canonicalStoredKey(knowledgeKey)).toBe(knowledgeKey)
    expect(canonicalStoredKey(sermonKey)).toBe(sermonKey)
    for (const bad of ['', 'x', 'denominations/x/y', `denominations/${DENOM}/contributors/${CONTRIB}/a.mp3`]) {
      expect(() => canonicalStoredKey(bad)).toThrow()
    }
  })

  // The reason the content-type allowance is a function of the key: widening
  // what a contributor may upload must not widen what may be stored under a
  // church's sermon prefix.
  it('REGRESSION: text is uploadable to the knowledge prefix and not to the sermon prefix', () => {
    expect(allowedContentTypesFor(knowledgeKey).has('text/plain')).toBe(true)
    expect(allowedContentTypesFor(sermonKey).has('text/plain')).toBe(false)
    expect(ALLOWED_CONTENT_TYPES.has('text/plain')).toBe(false)
  })

  it('both prefixes allow the same audio types', () => {
    for (const type of ALLOWED_CONTENT_TYPES) {
      expect(KNOWLEDGE_CONTENT_TYPES.has(type)).toBe(true)
    }
  })

  // Accepting a PDF means shipping a parser. Until then the store does not
  // hold documents it cannot read.
  it('REGRESSION: no document type is uploadable to either prefix', () => {
    for (const type of ['application/pdf', 'application/msword', 'text/html']) {
      expect(allowedContentTypesFor(knowledgeKey).has(type)).toBe(false)
      expect(allowedContentTypesFor(sermonKey).has(type)).toBe(false)
    }
  })
})
