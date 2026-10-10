/**
 * @jest-environment node
 */
import { isEgressConfigured, egressS3Upload } from '@/lib/testimonials/egress'
// The generic helpers were extracted to @/lib/livekit/egress (Slice 16b) and
// re-exported from testimonials/egress; both import paths must resolve to the
// same functions so prayer + testimonial egress share one implementation.
import * as sharedEgress from '@/lib/livekit/egress'

const LK = {
  LIVEKIT_URL: 'wss://lk.example.test',
  LIVEKIT_API_KEY: 'lk-key',
  LIVEKIT_API_SECRET: 'lk-secret',
}
const OS = {
  OBJECT_STORE_BUCKET: 'myvow-media',
  OBJECT_STORE_REGION: 'us-east-1',
  OBJECT_STORE_ACCESS_KEY_ID: 'AKIATEST',
  OBJECT_STORE_SECRET_ACCESS_KEY: 'os-secret',
}
const ALL_KEYS = [
  ...Object.keys(LK),
  ...Object.keys(OS),
  'OBJECT_STORE_ENDPOINT',
  'OBJECT_STORE_FORCE_PATH_STYLE',
  'EGRESS_S3_ACCESS_KEY_ID',
  'EGRESS_S3_SECRET_ACCESS_KEY',
]

let saved: NodeJS.ProcessEnv

beforeEach(() => {
  saved = { ...process.env }
  for (const k of ALL_KEYS) delete process.env[k]
})
afterEach(() => {
  process.env = saved
})

describe('shared egress helpers (livekit/egress)', () => {
  it('exports the helpers directly and they are the same as the testimonials re-export', () => {
    expect(typeof sharedEgress.isEgressConfigured).toBe('function')
    expect(typeof sharedEgress.egressS3Upload).toBe('function')
    expect(typeof sharedEgress.egressClient).toBe('function')
    expect(sharedEgress.isEgressConfigured).toBe(isEgressConfigured)
    expect(sharedEgress.egressS3Upload).toBe(egressS3Upload)
  })
})

describe('isEgressConfigured', () => {
  it('is true only when both LiveKit and object-store env are set', () => {
    Object.assign(process.env, LK, OS)
    expect(isEgressConfigured()).toBe(true)
  })

  it('is false when object-store env is missing', () => {
    Object.assign(process.env, LK)
    expect(isEgressConfigured()).toBe(false)
  })

  it('is false when LiveKit env is missing', () => {
    Object.assign(process.env, OS)
    expect(isEgressConfigured()).toBe(false)
  })

  it('is false when neither is set', () => {
    expect(isEgressConfigured()).toBe(false)
  })
})

describe('egressS3Upload', () => {
  it('maps the object-store env onto the S3Upload fields', () => {
    Object.assign(process.env, LK, OS, {
      OBJECT_STORE_ENDPOINT: 'https://s3.example.test',
      OBJECT_STORE_FORCE_PATH_STYLE: 'true',
    })
    const s3 = egressS3Upload()
    expect(s3.bucket).toBe('myvow-media')
    expect(s3.region).toBe('us-east-1')
    expect(s3.endpoint).toBe('https://s3.example.test')
    expect(s3.accessKey).toBe('AKIATEST')
    expect(s3.secret).toBe('os-secret')
    expect(s3.forcePathStyle).toBe(true)
  })

  it('leaves endpoint empty and path-style off when unset', () => {
    Object.assign(process.env, LK, OS)
    const s3 = egressS3Upload()
    expect(s3.endpoint).toBe('')
    expect(s3.forcePathStyle).toBe(false)
  })

  it('prefers a write-scoped egress credential when EGRESS_S3_* is set', () => {
    Object.assign(process.env, LK, OS, {
      EGRESS_S3_ACCESS_KEY_ID: 'AKIAEGRESS',
      EGRESS_S3_SECRET_ACCESS_KEY: 'egress-secret',
    })
    const s3 = egressS3Upload()
    expect(s3.accessKey).toBe('AKIAEGRESS')
    expect(s3.secret).toBe('egress-secret')
    // bucket/region still come from the object store
    expect(s3.bucket).toBe('myvow-media')
  })

  it('falls back to object-store creds when only one EGRESS_S3_* var is set', () => {
    Object.assign(process.env, LK, OS, { EGRESS_S3_ACCESS_KEY_ID: 'AKIAEGRESS' })
    const s3 = egressS3Upload()
    expect(s3.accessKey).toBe('AKIATEST')
    expect(s3.secret).toBe('os-secret')
  })
})
