import { isMediaPurpose, checkUpload, mediaKey } from '@/lib/storage/media-policy'

const CUID = 'ckl1abcdefghij0123456789' // 24 chars after the leading 'c'
const UUID = '11111111-2222-3333-4444-555555555555'

describe('coach-product media purposes', () => {
  it('recognises the three new purposes', () => {
    expect(isMediaPurpose('coach-product-image')).toBe(true)
    expect(isMediaPurpose('coach-product-video')).toBe(true)
    expect(isMediaPurpose('coach-product-file')).toBe(true)
  })

  it('accepts an image and rejects the wrong type', () => {
    const ok = checkUpload({ purpose: 'coach-product-image', contentType: 'image/png', sizeBytes: 1000 })
    expect(ok.ok).toBe(true)
    const bad = checkUpload({ purpose: 'coach-product-image', contentType: 'application/x-msdownload', sizeBytes: 1000 })
    expect(bad.ok).toBe(false)
  })

  it('allows audio under the file purpose', () => {
    const ok = checkUpload({ purpose: 'coach-product-file', contentType: 'audio/mpeg', sizeBytes: 1000 })
    expect(ok.ok).toBe(true)
  })

  it('builds a key from a cuid scopeId and a uuid objectId', () => {
    const key = mediaKey({ purpose: 'coach-product-image', scopeId: CUID, objectId: UUID, extension: 'png' })
    expect(key).toBe(`product-images/${CUID}/${UUID}.png`)
  })

  it('still accepts a uuid scopeId (course parity)', () => {
    const key = mediaKey({ purpose: 'course-image', scopeId: UUID, objectId: UUID, extension: 'jpg' })
    expect(key).toBe(`thumbnails/${UUID}/${UUID}.jpg`)
  })

  it('rejects a scopeId that is neither uuid nor cuid', () => {
    expect(() =>
      mediaKey({ purpose: 'coach-product-image', scopeId: '../etc/passwd', objectId: UUID, extension: 'png' })
    ).toThrow(/scopeId/)
  })
})
