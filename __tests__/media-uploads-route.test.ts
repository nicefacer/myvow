/**
 * @jest-environment node
 */

/**
 * The public upload route must refuse egress-only purposes (prayer-recording,
 * testimonial-video): those objects are created server-side by the LiveKit
 * egress webhook, and a client-created one would never be purged.
 */
export {}

const mockCreateUpload = jest.fn()
jest.mock('@/lib/storage/media-service', () => ({
  ...jest.requireActual('@/lib/storage/media-service'),
  createUpload: (...args: unknown[]) => mockCreateUpload(...args),
}))
jest.mock('@/lib/course-builder/access', () => ({
  currentCourseActor: jest.fn().mockResolvedValue({ userId: 'u1', role: 'MEMBER' }),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { POST } = require('@/app/api/media/uploads/route') as typeof import('@/app/api/media/uploads/route')
const { EGRESS_ONLY_PURPOSES, MEDIA_PURPOSES } = require('@/lib/storage/media-policy') as typeof import('@/lib/storage/media-policy')
/* eslint-enable @typescript-eslint/no-require-imports */

const SCOPE = 'c' + 'a'.repeat(24)

function call(purpose: string, contentType = 'video/mp4') {
  return POST(
    new Request('http://localhost/api/media/uploads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purpose, scopeId: SCOPE, contentType, sizeBytes: 1024, originalName: 'x.bin' }),
    })
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  mockCreateUpload.mockResolvedValue({ id: 'm1', uploadUrl: 'https://store.example.test/put' })
})

describe('POST /api/media/uploads egress-only purposes', () => {
  it('marks exactly the server-written purposes as egress-only', () => {
    // video-captions is written by the captions route after it parses the file.
    expect([...EGRESS_ONLY_PURPOSES].sort()).toEqual(['prayer-recording', 'testimonial-video', 'video-captions'])
    for (const p of EGRESS_ONLY_PURPOSES) expect(MEDIA_PURPOSES[p]).toBeDefined()
  })

  it.each(['prayer-recording', 'testimonial-video', 'video-captions'])('rejects %s with 400 and creates no upload', async (purpose) => {
    const res = await call(purpose)
    expect(res.status).toBe(400)
    expect(mockCreateUpload).not.toHaveBeenCalled()
  })

  it('still accepts a normal client purpose', async () => {
    const res = await call('chat-video')
    expect(res.status).toBe(201)
    expect(mockCreateUpload).toHaveBeenCalledTimes(1)
    expect(mockCreateUpload.mock.calls[0][1]).toMatchObject({ purpose: 'chat-video', scopeId: SCOPE })
  })
})
