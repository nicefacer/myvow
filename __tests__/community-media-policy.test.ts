import { MEDIA_PURPOSES, isMediaPurpose, checkUpload, maxBytesFor } from '@/lib/storage/media-policy'

describe('community media purposes', () => {
  it('registers community-image and community-video with community-room scope', () => {
    expect(isMediaPurpose('community-image')).toBe(true)
    expect(MEDIA_PURPOSES['community-image'].scope).toBe('community-room')
    expect(MEDIA_PURPOSES['community-video'].scope).toBe('community-room')
  })
  it('allows jpeg for image and rejects it for video', () => {
    expect(checkUpload({ purpose: 'community-image', contentType: 'image/jpeg', sizeBytes: 100 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'community-video', contentType: 'image/jpeg', sizeBytes: 100 }).ok).toBe(false)
  })
  it('reads the image ceiling from env', () => {
    expect(maxBytesFor('community-image', { MEDIA_MAX_COMMUNITY_IMAGE_BYTES: '123456' } as any)).toBe(123456)
  })
})
