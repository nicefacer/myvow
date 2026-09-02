/**
 * @jest-environment node
 */

// The AWS SDK pulls in Node built-ins that jsdom does not provide, and
// blob.ts imports it at module scope. The functions under test are pure, but
// the module still has to load.
import { objectKeyFor, blobConfigured } from '@/lib/storage/blob'

describe('objectKeyFor', () => {
  it('namespaces by church then sermon', () => {
    const key = objectKeyFor({
      churchId: 'aaaaaaaa-0000-4000-8000-000000000001',
      sermonId: 'bbbbbbbb-0000-4000-8000-000000000002',
      filename: 'sunday.mp3',
    })
    expect(key).toBe(
      'sermons/aaaaaaaa-0000-4000-8000-000000000001/bbbbbbbb-0000-4000-8000-000000000002/sunday.mp3'
    )
  })

  // A filename arrives from an upload form. Without stripping traversal a
  // church could write outside its own prefix and reach another church's audio.
  it('REGRESSION: strips path traversal from the filename', () => {
    const key = objectKeyFor({
      churchId: 'c1',
      sermonId: 's1',
      filename: '../../../etc/passwd',
    })
    expect(key).toBe('sermons/c1/s1/passwd')
    expect(key).not.toContain('..')
  })

  it('strips a windows-style directory component too', () => {
    const key = objectKeyFor({
      churchId: 'c1',
      sermonId: 's1',
      filename: 'C:\\Users\\admin\\secret.mp3',
    })
    expect(key).toBe('sermons/c1/s1/secret.mp3')
  })

  it('sanitises characters that break object keys', () => {
    const key = objectKeyFor({ churchId: 'c1', sermonId: 's1', filename: 'my sermon #1?.mp3' })
    expect(key).toMatch(/^sermons\/c1\/s1\/[A-Za-z0-9._-]+$/)
  })

  it('rejects an empty filename rather than producing a directory key', () => {
    expect(() => objectKeyFor({ churchId: 'c1', sermonId: 's1', filename: '   ' })).toThrow()
  })
})

describe('blobConfigured', () => {
  it('is false when the bucket is unset', () => {
    const saved = process.env.S3_BUCKET
    delete process.env.S3_BUCKET
    expect(blobConfigured()).toBe(false)
    if (saved !== undefined) process.env.S3_BUCKET = saved
  })
})
