import { MEDIA_PURPOSES, isMediaPurpose, checkUpload, maxBytesFor } from '@/lib/storage/media-policy'

describe('chat media purposes', () => {
  it('registers chat-image, chat-video and chat-audio with conversation scope', () => {
    for (const p of ['chat-image', 'chat-video', 'chat-audio']) {
      expect(isMediaPurpose(p)).toBe(true)
      expect(MEDIA_PURPOSES[p as 'chat-image'].scope).toBe('conversation')
    }
  })

  it('allows an audio type for chat-audio but rejects it for chat-image', () => {
    for (const type of ['audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav']) {
      expect(checkUpload({ purpose: 'chat-audio', contentType: type, sizeBytes: 100 }).ok).toBe(true)
    }
    expect(checkUpload({ purpose: 'chat-audio', contentType: 'audio/webm;codecs=opus', sizeBytes: 100 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'chat-image', contentType: 'audio/webm', sizeBytes: 100 }).ok).toBe(false)
    expect(checkUpload({ purpose: 'chat-image', contentType: 'image/gif', sizeBytes: 100 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'chat-video', contentType: 'video/quicktime', sizeBytes: 100 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'chat-video', contentType: 'audio/webm', sizeBytes: 100 }).ok).toBe(false)
  })

  it('reads each ceiling from env', () => {
    expect(maxBytesFor('chat-image', { MEDIA_MAX_CHAT_IMAGE_BYTES: '123456' } as any)).toBe(123456)
    expect(maxBytesFor('chat-video', { MEDIA_MAX_CHAT_VIDEO_BYTES: '222222' } as any)).toBe(222222)
    expect(maxBytesFor('chat-audio', { MEDIA_MAX_CHAT_AUDIO_BYTES: '333333' } as any)).toBe(333333)
  })

  it('enforces the ceiling', () => {
    const env = { MEDIA_MAX_CHAT_AUDIO_BYTES: '1000' } as any
    expect(checkUpload({ purpose: 'chat-audio', contentType: 'audio/webm', sizeBytes: 1001, env }).ok).toBe(false)
  })
})
