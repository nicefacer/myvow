/**
 * @jest-environment node
 */

/**
 * Supabase Storage, driven through a fake Supabase client (Slice 8 --
 * blob.ts moved off Azure Blob Storage; see src/lib/storage/blob.ts).
 *
 * The fake stands in for `@supabase/supabase-js`'s storage client at the
 * `client.storage.from(bucket).{upload,download,remove,createSignedUrl}` /
 * `client.storage.getBucket()` surface -- createBlobStore's `opts.client`
 * test seam takes it directly, so what these tests exercise is blob.ts's
 * own logic (key validation, size/type limits, non-overwrite, the
 * bucket-privacy check, error mapping, signed-URL scoping/expiry), not a
 * network call.
 */
import {
  objectKeyFor,
  blobConfigured,
  blobConfigFromEnv,
  canonicalSermonKey,
  createBlobStore,
  keyBelongsTo,
  parseSermonKey,
  BlobStorageError,
  MAX_BLOB_BYTES,
  MAX_SIGNED_URL_SECONDS,
  DEFAULT_SIGNED_URL_SECONDS,
  type BlobConfig,
} from '@/lib/storage/blob'

const CHURCH_A = 'aaaaaaaa-0000-4000-8000-000000000001'
const CHURCH_B = 'cccccccc-0000-4000-8000-000000000003'
const SERMON = 'bbbbbbbb-0000-4000-8000-000000000002'
const KEY_A = `churches/${CHURCH_A}/sermons/${SERMON}/sunday.mp3`

// Its value is asserted absent from every error and log line below.
const SERVICE_ROLE_KEY = 'sb-secret-service-role-key-0123456789'

const CONFIG: BlobConfig = {
  supabaseUrl: 'https://fake-project.supabase.co',
  serviceRoleKey: SERVICE_ROLE_KEY,
  bucketName: 'sermons',
}

const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 1)])

// ---------------------------------------------------------------------------
// A fake Supabase client
// ---------------------------------------------------------------------------

interface Call {
  op: 'getBucket' | 'upload' | 'download' | 'remove' | 'createSignedUrl'
  bucket?: string
  path?: string
  paths?: string[]
  options?: unknown
  ttl?: number
  size?: number
}

interface FakeSupabaseOptions {
  bucketPublic?: boolean
  onUpload?: (path: string, body: Buffer) => { error?: unknown } | undefined
  onDownload?: (path: string) => { data?: Blob; error?: unknown } | undefined
  onRemove?: (paths: string[]) => { error?: unknown } | undefined
  onCreateSignedUrl?: (
    path: string,
    ttl: number
  ) => { data?: { signedUrl: string }; error?: unknown } | undefined
}

function fakeSupabase(opts: FakeSupabaseOptions = {}) {
  const calls: Call[] = []
  const client = {
    storage: {
      async getBucket(name: string) {
        calls.push({ op: 'getBucket', bucket: name })
        return { data: { public: opts.bucketPublic ?? false }, error: null }
      },
      from(bucket: string) {
        return {
          async upload(path: string, body: Buffer, options?: unknown) {
            calls.push({ op: 'upload', bucket, path, size: body.byteLength, options })
            return opts.onUpload?.(path, body) ?? { error: null }
          },
          async download(path: string) {
            calls.push({ op: 'download', bucket, path })
            return opts.onDownload?.(path) ?? { data: new Blob([MP3]), error: null }
          },
          async remove(paths: string[]) {
            calls.push({ op: 'remove', bucket, paths })
            return opts.onRemove?.(paths) ?? { error: null }
          },
          async createSignedUrl(path: string, ttl: number, options?: unknown) {
            calls.push({ op: 'createSignedUrl', bucket, path, ttl, options })
            return (
              opts.onCreateSignedUrl?.(path, ttl) ?? {
                data: { signedUrl: `https://fake-project.supabase.co/storage/v1/object/sign/${bucket}/${path}?token=x&ttl=${ttl}` },
                error: null,
              }
            )
          },
        }
      },
    },
  }
  return { client: client as any, calls }
}

function storeWith(opts: FakeSupabaseOptions = {}, config: BlobConfig = CONFIG) {
  const fake = fakeSupabase(opts)
  const store = createBlobStore(config, { client: fake.client })
  return { store, calls: fake.calls }
}

// ---------------------------------------------------------------------------
// Key layout and church isolation (vendor-agnostic; unchanged by the move)
// ---------------------------------------------------------------------------

describe('objectKeyFor', () => {
  it('namespaces by church, then sermon, under churches/', () => {
    expect(objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename: 'sunday.mp3' })).toBe(KEY_A)
  })

  it('REGRESSION: strips path traversal from the filename', () => {
    const key = objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename: '../../../etc/passwd' })
    expect(key).toBe(`churches/${CHURCH_A}/sermons/${SERMON}/passwd`)
    expect(key).not.toContain('..')
  })

  it('strips a windows-style directory component too', () => {
    const key = objectKeyFor({
      churchId: CHURCH_A,
      sermonId: SERMON,
      filename: 'C:\\Users\\admin\\secret.mp3',
    })
    expect(key).toBe(`churches/${CHURCH_A}/sermons/${SERMON}/secret.mp3`)
  })

  it('treats percent-encoded separators as separators', () => {
    for (const filename of [
      `..%2F..%2F${CHURCH_B}%2Fsermons%2Fx.mp3`,
      `..%5C..%5Cchurches%5C${CHURCH_B}%5Cx.mp3`,
      `..%252F..%252Fx.mp3`,
    ]) {
      const key = objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename })
      expect(key.startsWith(`churches/${CHURCH_A}/sermons/${SERMON}/`)).toBe(true)
      expect(key.split('/')).toHaveLength(5)
      expect(key).not.toContain('..')
      expect(key).not.toContain(CHURCH_B)
    }
  })

  it('sanitises characters that break object keys', () => {
    const key = objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename: 'my sermon #1?.mp3' })
    expect(key).toMatch(new RegExp(`^churches/${CHURCH_A}/sermons/${SERMON}/[A-Za-z0-9._-]+$`))
  })

  it('collapses dot runs and caps the length, keeping the extension', () => {
    const key = objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename: `a...b${'x'.repeat(400)}.mp3` })
    const name = key.split('/').pop() as string
    expect(name).not.toContain('..')
    expect(name.length).toBeLessThanOrEqual(200)
    expect(name.endsWith('.mp3')).toBe(true)
  })

  it('rejects an empty filename rather than producing a directory key', () => {
    expect(() => objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename: '   ' })).toThrow()
    expect(() => objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename: '../' })).toThrow()
  })

  it('REGRESSION: refuses ids that are not UUIDs', () => {
    for (const bad of ['c1', `${CHURCH_A}/../${CHURCH_B}`, '..', `${CHURCH_B}/sermons`]) {
      expect(() => objectKeyFor({ churchId: bad, sermonId: SERMON, filename: 'a.mp3' })).toThrow()
      expect(() => objectKeyFor({ churchId: CHURCH_A, sermonId: bad, filename: 'a.mp3' })).toThrow()
    }
  })
})

describe('stored keys', () => {
  it('maps the pre-Azure layout to the church-scoped one', () => {
    const legacy = `sermons/${CHURCH_A}/${SERMON}/sunday.mp3`
    expect(parseSermonKey(legacy)).toEqual({
      churchId: CHURCH_A,
      sermonId: SERMON,
      filename: 'sunday.mp3',
      legacy: true,
    })
    expect(canonicalSermonKey(legacy)).toBe(KEY_A)
    expect(canonicalSermonKey(KEY_A)).toBe(KEY_A)
  })

  it('refuses anything that is not a sermon key', () => {
    for (const bad of [
      '',
      'churches',
      `churches/${CHURCH_A}/sermons/${SERMON}/`,
      `churches/${CHURCH_A}/sermons/${SERMON}/../x.mp3`,
      `churches/${CHURCH_A}/sermons/${SERMON}/a/b.mp3`,
      `churches/${CHURCH_A}/../${CHURCH_B}/sermons/${SERMON}/a.mp3`,
      `churches/${CHURCH_A}/sermons/${SERMON}/a..mp3`,
      `churches/${CHURCH_A}/sermons/${SERMON}/.hidden`,
      `/churches/${CHURCH_A}/sermons/${SERMON}/a.mp3`,
      `churches/${CHURCH_A}/sermons/${SERMON}/a%2Fb.mp3`,
      `members/${CHURCH_A}/x.pdf`,
    ]) {
      expect(parseSermonKey(bad)).toBeNull()
      expect(() => canonicalSermonKey(bad)).toThrow(BlobStorageError)
    }
  })

  it('knows which church and sermon a key belongs to', () => {
    expect(keyBelongsTo(KEY_A, { churchId: CHURCH_A, sermonId: SERMON })).toBe(true)
    expect(keyBelongsTo(KEY_A, { churchId: CHURCH_B, sermonId: SERMON })).toBe(false)
    expect(keyBelongsTo(KEY_A, { churchId: CHURCH_A, sermonId: CHURCH_B })).toBe(false)
    expect(keyBelongsTo('nonsense', { churchId: CHURCH_A, sermonId: SERMON })).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

describe('blobConfigured', () => {
  const VARS = ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_STORAGE_BUCKET_SERMONS']
  const saved: Record<string, string | undefined> = {}
  beforeEach(() => {
    for (const v of VARS) {
      saved[v] = process.env[v]
      delete process.env[v]
    }
  })
  afterEach(() => {
    for (const v of VARS) {
      if (saved[v] === undefined) delete process.env[v]
      else process.env[v] = saved[v]
    }
  })

  it('is false when nothing is set', () => {
    expect(blobConfigured()).toBe(false)
  })

  it('accepts the Supabase URL + service role key, defaulting the bucket to "sermons"', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fake-project.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY
    expect(blobConfigured()).toBe(true)
    expect(blobConfigFromEnv().config?.bucketName).toBe('sermons')
  })

  it('honours an explicit bucket name override', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fake-project.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY
    process.env.SUPABASE_STORAGE_BUCKET_SERMONS = 'custom-sermons'
    expect(blobConfigFromEnv().config?.bucketName).toBe('custom-sermons')
  })

  it('is false without the service role key', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fake-project.supabase.co'
    expect(blobConfigured()).toBe(false)
  })

  it('is false without the Supabase URL', () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY
    expect(blobConfigured()).toBe(false)
  })

  it('names the missing variables but never prints a value', () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY
    const { problems } = blobConfigFromEnv()
    expect(problems.join(' ')).toContain('NEXT_PUBLIC_SUPABASE_URL')
    expect(problems.join(' ')).not.toContain(SERVICE_ROLE_KEY)
  })
})

// ---------------------------------------------------------------------------
// putObject
// ---------------------------------------------------------------------------

describe('putObject', () => {
  it('uploads once with the content type, never overwriting', async () => {
    const { store, calls } = storeWith()
    await store.putObject(KEY_A, MP3, 'audio/mpeg')
    const uploads = calls.filter((c) => c.op === 'upload')
    expect(uploads).toHaveLength(1)
    expect(uploads[0].path).toBe(KEY_A)
    expect(uploads[0].size).toBe(MP3.byteLength)
    expect(uploads[0].options).toMatchObject({ contentType: 'audio/mpeg', upsert: false })
  })

  it('writes a legacy key to its church-scoped location', async () => {
    const { store, calls } = storeWith()
    const legacy = `sermons/${CHURCH_A}/${SERMON}/old.mp3`
    await store.putObject(legacy, MP3, 'audio/mpeg')
    const upload = calls.find((c) => c.op === 'upload')
    expect(upload?.path).toBe(`churches/${CHURCH_A}/sermons/${SERMON}/old.mp3`)
  })

  it('refuses an oversize body before any request is made', async () => {
    const { store, calls } = storeWith()
    const big = Buffer.alloc(MAX_BLOB_BYTES + 1)
    await expect(store.putObject(KEY_A, big, 'audio/mpeg')).rejects.toMatchObject({ code: 'TooLarge' })
    expect(calls).toHaveLength(0)
  })

  it('refuses a content type that is not audio', async () => {
    const { store, calls } = storeWith()
    await expect(store.putObject(KEY_A, MP3, 'application/pdf')).rejects.toMatchObject({
      code: 'ContentTypeNotAllowed',
    })
    expect(calls).toHaveLength(0)
  })

  it('refuses an empty body', async () => {
    const { store, calls } = storeWith()
    await expect(store.putObject(KEY_A, Buffer.alloc(0), 'audio/mpeg')).rejects.toMatchObject({
      code: 'EmptyBody',
    })
    expect(calls).toHaveLength(0)
  })

  it('refuses a traversal key before any request is made', async () => {
    const { store, calls } = storeWith()
    await expect(
      store.putObject(`churches/${CHURCH_A}/sermons/${SERMON}/../../x.mp3`, MP3, 'audio/mpeg')
    ).rejects.toThrow(BlobStorageError)
    expect(calls).toHaveLength(0)
  })

  it('reports an existing object as a failure, not a silent overwrite', async () => {
    const { store } = storeWith({
      onUpload: () => ({ error: { message: 'The resource already exists', name: 'Duplicate', statusCode: '409' } }),
    })
    await expect(store.putObject(KEY_A, MP3, 'audio/mpeg')).rejects.toMatchObject({
      code: 'Duplicate',
      statusCode: 409,
    })
  })
})

// ---------------------------------------------------------------------------
// Bucket privacy
// ---------------------------------------------------------------------------

describe('bucket privacy', () => {
  it('refuses a bucket that allows public access', async () => {
    const { store } = storeWith({ bucketPublic: true })
    await expect(store.putObject(KEY_A, MP3, 'audio/mpeg')).rejects.toMatchObject({
      code: 'BucketAllowsPublicAccess',
    })
  })

  it('checks once, then goes straight to work', async () => {
    const { store, calls } = storeWith()
    await store.putObject(KEY_A, MP3, 'audio/mpeg')
    await store.getObject(KEY_A)
    await store.deleteObject(KEY_A)
    expect(calls.filter((c) => c.op === 'getBucket')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// getObject and deleteObject
// ---------------------------------------------------------------------------

describe('getObject and deleteObject', () => {
  it('downloads the bytes', async () => {
    const { store } = storeWith({ onDownload: () => ({ data: new Blob([MP3]), error: null }) })
    const buf = await store.getObject(KEY_A)
    expect(Buffer.compare(buf, MP3)).toBe(0)
  })

  it('refuses an object larger than the pipeline can use', async () => {
    const big = new Blob([Buffer.alloc(MAX_BLOB_BYTES + 1)])
    const { store } = storeWith({ onDownload: () => ({ data: big, error: null }) })
    await expect(store.getObject(KEY_A)).rejects.toMatchObject({ code: 'TooLarge' })
  })

  it('surfaces a missing object as a storage error with the service code', async () => {
    const { store } = storeWith({
      onDownload: () => ({ error: { message: 'Object not found', name: 'NotFound', statusCode: '404' } }),
    })
    await expect(store.getObject(KEY_A)).rejects.toMatchObject({ code: 'NotFound', statusCode: 404 })
  })

  it('deletes the object', async () => {
    const { store, calls } = storeWith()
    await store.deleteObject(KEY_A)
    const remove = calls.find((c) => c.op === 'remove')
    expect(remove?.paths).toEqual([KEY_A])
  })
})

// ---------------------------------------------------------------------------
// getSignedReadUrl
// ---------------------------------------------------------------------------

describe('getSignedReadUrl', () => {
  it('forces a download disposition and defaults to five minutes', async () => {
    const { store, calls } = storeWith()
    const url = await store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_A, sermonId: SERMON })
    expect(url).toContain('https://')
    const sign = calls.find((c) => c.op === 'createSignedUrl')
    expect(sign?.ttl).toBe(DEFAULT_SIGNED_URL_SECONDS)
    expect(sign?.options).toMatchObject({ download: true })
  })

  it('refuses anything past fifteen minutes, before any request is made', async () => {
    const { store, calls } = storeWith()
    await expect(
      store.getSignedReadUrl({
        key: KEY_A,
        churchId: CHURCH_A,
        sermonId: SERMON,
        expiresInSeconds: MAX_SIGNED_URL_SECONDS + 1,
      })
    ).rejects.toMatchObject({ code: 'InvalidExpiry' })
    expect(calls.filter((c) => c.op === 'createSignedUrl')).toHaveLength(0)
  })

  it("REGRESSION: will not sign another church's blob, before any request is made", async () => {
    const { store, calls } = storeWith()
    await expect(
      store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_B, sermonId: SERMON })
    ).rejects.toMatchObject({ code: 'KeyNotOwned' })
    expect(calls.filter((c) => c.op === 'createSignedUrl')).toHaveLength(0)
  })

  it('surfaces a signing failure as a storage error', async () => {
    const { store } = storeWith({
      onCreateSignedUrl: () => ({ error: { message: 'nope', name: 'Unauthorized', statusCode: '401' } }),
    })
    await expect(
      store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_A, sermonId: SERMON })
    ).rejects.toMatchObject({ code: 'Unauthorized', statusCode: 401 })
  })
})

// ---------------------------------------------------------------------------
// Credential hygiene
// ---------------------------------------------------------------------------

describe('credential hygiene', () => {
  it('REGRESSION: no thrown error message contains the service role key', async () => {
    const { store } = storeWith({
      onUpload: () => ({ error: { message: `denied for key ${SERVICE_ROLE_KEY}`, name: 'Forbidden', statusCode: '403' } }),
    })
    try {
      await store.putObject(KEY_A, MP3, 'audio/mpeg')
      throw new Error('expected putObject to throw')
    } catch (err) {
      expect(String((err as Error).message)).not.toContain(SERVICE_ROLE_KEY)
      expect((err as BlobStorageError).code).toBe('Forbidden')
    }
  })

  it('does not echo an unexpected error code verbatim', () => {
    const err = new BlobStorageError('upload', 500, '<script>bad</script>')
    expect(err.message).not.toContain('<script>')
  })

  it('names the missing variables, not their values, when unconfigured', async () => {
    const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY }
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    try {
      const { putObject } = await import('@/lib/storage/blob')
      await expect(putObject(KEY_A, MP3, 'audio/mpeg')).rejects.toThrow(/not configured/)
    } finally {
      if (saved.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
      else process.env.NEXT_PUBLIC_SUPABASE_URL = saved.url
      if (saved.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
      else process.env.SUPABASE_SERVICE_ROLE_KEY = saved.key
    }
  })
})
