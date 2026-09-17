/**
 * @jest-environment node
 */

/**
 * Azure Blob storage, driven through the real SDK.
 *
 * Only the HTTP client is fake. Request signing, SAS generation, header
 * serialisation and error parsing are the SDK's own, so what these tests see
 * is what Azure would be sent. Nothing touches the network.
 *
 * Node environment: under jsdom the SDK resolves its browser build.
 */
import { Readable } from 'stream'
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
  type BlobConfig,
} from '@/lib/storage/blob'

const CHURCH_A = 'aaaaaaaa-0000-4000-8000-000000000001'
const CHURCH_B = 'cccccccc-0000-4000-8000-000000000003'
const SERMON = 'bbbbbbbb-0000-4000-8000-000000000002'
const KEY_A = `churches/${CHURCH_A}/sermons/${SERMON}/sunday.mp3`

// A syntactically valid base64 account key. Its value is asserted absent from
// every error and log line below.
const ACCOUNT_KEY = Buffer.from('super-secret-account-key-material-0123456789').toString('base64')

const CONFIG: BlobConfig = {
  accountName: 'myvowmedia',
  containerName: 'sermons',
  auth: { kind: 'shared-key', accountKey: ACCOUNT_KEY },
}

// ---------------------------------------------------------------------------
// A fake HTTP client in the SDK's own (v1 RequestPolicy) shape
// ---------------------------------------------------------------------------

interface Recorded {
  method: string
  url: URL
  headers: Record<string, string>
  bodyBytes: number
}

type Reply = {
  status: number
  headers?: Record<string, string>
  body?: string | Buffer
}

function headersLike(raw: Record<string, string>) {
  const lower: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) lower[k.toLowerCase()] = v
  return {
    get: (name: string) => lower[name.toLowerCase()],
    set: (name: string, value: string) => {
      lower[name.toLowerCase()] = String(value)
    },
    contains: (name: string) => name.toLowerCase() in lower,
    remove: (name: string) => delete lower[name.toLowerCase()],
    rawHeaders: () => ({ ...lower }),
    headersArray: () => Object.entries(lower).map(([name, value]) => ({ name, value })),
    headerNames: () => Object.keys(lower),
    headerValues: () => Object.values(lower),
    clone: () => headersLike(lower),
    toJson: () => ({ ...lower }),
  }
}

function errorXml(code: string, message: string): string {
  return `<?xml version="1.0" encoding="utf-8"?><Error><Code>${code}</Code><Message>${message}</Message></Error>`
}

function fakeAzure(route: (req: Recorded) => Reply | undefined) {
  const requests: Recorded[] = []
  const httpClient = {
    async sendRequest(webResource: any) {
      const rawHeaders: Record<string, string> =
        typeof webResource.headers?.toJson === 'function' ? webResource.headers.toJson() : {}
      const headers: Record<string, string> = {}
      for (const [k, v] of Object.entries(rawHeaders)) headers[k.toLowerCase()] = String(v)
      const body = webResource.body
      const bodyBytes = Buffer.isBuffer(body)
        ? body.byteLength
        : body instanceof Uint8Array
          ? body.byteLength
          : typeof body === 'string'
            ? Buffer.byteLength(body)
            : 0
      const rec: Recorded = { method: webResource.method, url: new URL(webResource.url), headers, bodyBytes }
      requests.push(rec)

      // Every store checks the container before first use.
      let reply = route(rec)
      if (!reply && rec.method === 'GET' && rec.url.searchParams.get('restype') === 'container') {
        reply = { status: 200, headers: { etag: '"c"', 'last-modified': new Date().toUTCString() } }
      }
      if (!reply) reply = { status: 500, body: errorXml('InternalError', 'unrouted') }

      // Headers the service sends on every response; the SDK refuses a
      // download without an ETag.
      const replyHeaders = {
        'x-ms-request-id': 'req-1',
        'x-ms-version': '2025-01-05',
        ...(reply.status < 300
          ? { etag: '"0x8DC0000000000"', 'last-modified': new Date(NOW).toUTCString() }
          : {}),
        ...(reply.headers ?? {}),
      } as Record<string, string>
      if (reply.status >= 400 && typeof reply.body === 'string') {
        const code = /<Code>([^<]+)<\/Code>/.exec(reply.body)?.[1]
        if (code) replyHeaders['x-ms-error-code'] = code
        replyHeaders['content-type'] = 'application/xml'
      }
      const bodyBuf =
        reply.body === undefined ? undefined : Buffer.isBuffer(reply.body) ? reply.body : Buffer.from(reply.body)
      const streaming = rec.method === 'GET' && reply.status < 300 && Buffer.isBuffer(reply.body)
      return {
        request: webResource,
        status: reply.status,
        headers: headersLike(replyHeaders),
        bodyAsText: streaming || bodyBuf === undefined ? undefined : bodyBuf.toString('utf8'),
        readableStreamBody: streaming ? Readable.from([bodyBuf as Buffer]) : undefined,
      }
    },
  }
  return { requests, httpClient }
}

function storeWith(route: (req: Recorded) => Reply | undefined, config: BlobConfig = CONFIG) {
  const fake = fakeAzure(route)
  const store = createBlobStore(config, { httpClient: fake.httpClient as any, now: () => NOW })
  return { store, requests: fake.requests }
}

const NOW = Date.parse('2026-09-16T12:00:00Z')
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 1)])

// ---------------------------------------------------------------------------
// Key layout and church isolation
// ---------------------------------------------------------------------------

describe('objectKeyFor', () => {
  it('namespaces by church, then sermon, under churches/', () => {
    expect(objectKeyFor({ churchId: CHURCH_A, sermonId: SERMON, filename: 'sunday.mp3' })).toBe(KEY_A)
  })

  // A filename arrives from an upload form. Without stripping traversal a
  // church could write outside its own prefix and reach another church's audio.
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

  // The ids are path segments. A non-UUID id could carry a separator.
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
  const VARS = [
    'AZURE_STORAGE_ACCOUNT_NAME',
    'AZURE_STORAGE_ACCOUNT_KEY',
    'AZURE_STORAGE_CONTAINER_NAME',
    'AZURE_TENANT_ID',
    'AZURE_CLIENT_ID',
    'AZURE_CLIENT_CERTIFICATE_PATH',
  ]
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

  it('accepts a shared key', () => {
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'myvowmedia'
    process.env.AZURE_STORAGE_CONTAINER_NAME = 'sermons'
    process.env.AZURE_STORAGE_ACCOUNT_KEY = ACCOUNT_KEY
    expect(blobConfigured()).toBe(true)
    expect(blobConfigFromEnv().config?.auth.kind).toBe('shared-key')
  })

  it('accepts the service principal the Contabo host already has', () => {
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'myvowmedia'
    process.env.AZURE_STORAGE_CONTAINER_NAME = 'sermons'
    process.env.AZURE_TENANT_ID = 't'
    process.env.AZURE_CLIENT_ID = 'c'
    process.env.AZURE_CLIENT_CERTIFICATE_PATH = '/etc/myvow/azure-sp.pem'
    expect(blobConfigFromEnv().config?.auth.kind).toBe('service-principal')
  })

  it('is false without any credential', () => {
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'myvowmedia'
    process.env.AZURE_STORAGE_CONTAINER_NAME = 'sermons'
    expect(blobConfigured()).toBe(false)
  })

  // $web is the static-website container, which is public by design.
  it('refuses invalid or public-by-design container names', () => {
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'myvowmedia'
    process.env.AZURE_STORAGE_ACCOUNT_KEY = ACCOUNT_KEY
    for (const bad of ['$web', '$root', 'Sermons', 'a', 'bad--name', '-x-', 'x'.repeat(64)]) {
      process.env.AZURE_STORAGE_CONTAINER_NAME = bad
      expect(blobConfigured()).toBe(false)
    }
  })

  it('names the missing variables but never prints a value', () => {
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'NOT VALID'
    process.env.AZURE_STORAGE_ACCOUNT_KEY = ACCOUNT_KEY
    const { problems } = blobConfigFromEnv()
    expect(problems.join(' ')).toContain('AZURE_STORAGE_ACCOUNT_NAME')
    expect(problems.join(' ')).not.toContain(ACCOUNT_KEY)
    expect(problems.join(' ')).not.toContain('NOT VALID')
  })
})

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

describe('putObject', () => {
  it('sends one signed, conditional Put Blob with the content type and attachment disposition', async () => {
    const { store, requests } = storeWith((r) =>
      r.method === 'PUT' ? { status: 201, headers: { etag: '"x"' } } : undefined
    )
    await store.putObject(KEY_A, MP3, 'audio/mpeg')

    const put = requests.find((r) => r.method === 'PUT')!
    expect(put.url.host).toBe('myvowmedia.blob.core.windows.net')
    expect(put.url.pathname).toBe(`/sermons/${KEY_A}`)
    expect(put.headers['x-ms-blob-type']).toBe('BlockBlob')
    expect(put.headers['x-ms-blob-content-type']).toBe('audio/mpeg')
    expect(put.headers['x-ms-blob-content-disposition']).toBe('attachment')
    // Never overwrites.
    expect(put.headers['if-none-match']).toBe('*')
    expect(put.headers.authorization).toMatch(/^SharedKey myvowmedia:/)
    expect(put.bodyBytes).toBe(MP3.byteLength)
    // No public-access header is ever sent.
    expect(requests.some((r) => 'x-ms-blob-public-access' in r.headers)).toBe(false)
  })

  it('writes a legacy key to its church-scoped location', async () => {
    const { store, requests } = storeWith((r) => (r.method === 'PUT' ? { status: 201 } : undefined))
    await store.putObject(`sermons/${CHURCH_A}/${SERMON}/sunday.mp3`, MP3, 'audio/mpeg')
    expect(requests.find((r) => r.method === 'PUT')!.url.pathname).toBe(`/sermons/${KEY_A}`)
  })

  it('refuses an oversize body before any request is made', async () => {
    const { store, requests } = storeWith(() => undefined)
    const big = Buffer.alloc(MAX_BLOB_BYTES + 1)
    await expect(store.putObject(KEY_A, big, 'audio/mpeg')).rejects.toMatchObject({ code: 'TooLarge' })
    expect(requests).toHaveLength(0)
  })

  it('refuses a content type that is not audio', async () => {
    const { store, requests } = storeWith(() => undefined)
    for (const type of ['text/html', 'image/svg+xml', 'application/octet-stream', 'audio/mp3', '']) {
      await expect(store.putObject(KEY_A, MP3, type)).rejects.toMatchObject({
        code: 'ContentTypeNotAllowed',
      })
    }
    expect(requests).toHaveLength(0)
  })

  it('refuses an empty body', async () => {
    const { store } = storeWith(() => undefined)
    await expect(store.putObject(KEY_A, Buffer.alloc(0), 'audio/mpeg')).rejects.toMatchObject({
      code: 'EmptyBody',
    })
  })

  it('refuses a traversal key before any request is made', async () => {
    const { store, requests } = storeWith(() => undefined)
    await expect(
      store.putObject(`churches/${CHURCH_A}/sermons/${SERMON}/../../${CHURCH_B}/x.mp3`, MP3, 'audio/mpeg')
    ).rejects.toMatchObject({ code: 'InvalidKey' })
    expect(requests).toHaveLength(0)
  })

  it('reports an existing object as a failure, not a silent overwrite', async () => {
    const { store } = storeWith((r) =>
      r.method === 'PUT'
        ? { status: 409, body: errorXml('BlobAlreadyExists', 'The specified blob already exists.') }
        : undefined
    )
    await expect(store.putObject(KEY_A, MP3, 'audio/mpeg')).rejects.toMatchObject({
      name: 'BlobStorageError',
      statusCode: 409,
      code: 'BlobAlreadyExists',
    })
  })
})

// ---------------------------------------------------------------------------
// Container privacy
// ---------------------------------------------------------------------------

describe('container privacy', () => {
  for (const access of ['blob', 'container']) {
    it(`refuses to use a container with anonymous "${access}" access`, async () => {
      const { store, requests } = storeWith((r) =>
        r.url.searchParams.get('restype') === 'container'
          ? { status: 200, headers: { 'x-ms-blob-public-access': access } }
          : { status: 201 }
      )
      await expect(store.putObject(KEY_A, MP3, 'audio/mpeg')).rejects.toMatchObject({
        code: 'ContainerAllowsPublicAccess',
      })
      await expect(store.getObject(KEY_A)).rejects.toMatchObject({
        code: 'ContainerAllowsPublicAccess',
      })
      // Nothing but the property check reached the service.
      expect(requests.every((r) => r.url.searchParams.get('restype') === 'container')).toBe(true)
    })
  }

  it('checks once, then goes straight to work', async () => {
    const { store, requests } = storeWith((r) => (r.method === 'PUT' ? { status: 201 } : undefined))
    await store.putObject(KEY_A, MP3, 'audio/mpeg')
    await store.putObject(`churches/${CHURCH_A}/sermons/${CHURCH_B}/x.mp3`, MP3, 'audio/mpeg')
    expect(requests.filter((r) => r.url.searchParams.get('restype') === 'container')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Downloads and deletes
// ---------------------------------------------------------------------------

describe('getObject and deleteObject', () => {
  it('downloads the bytes', async () => {
    const { store, requests } = storeWith((r) =>
      r.method === 'GET' && r.url.pathname === `/sermons/${KEY_A}`
        ? {
            status: 200,
            headers: { 'content-length': String(MP3.byteLength), 'content-type': 'audio/mpeg' },
            body: MP3,
          }
        : undefined
    )
    const got = await store.getObject(KEY_A)
    expect(Buffer.compare(got, MP3)).toBe(0)
    expect(requests.find((r) => r.url.pathname === `/sermons/${KEY_A}`)!.method).toBe('GET')
  })

  it('refuses an object larger than the pipeline can use', async () => {
    const { store } = storeWith((r) =>
      r.method === 'GET' && r.url.pathname === `/sermons/${KEY_A}`
        ? {
            status: 200,
            headers: { 'content-length': String(MAX_BLOB_BYTES + 1) },
            body: Buffer.alloc(8),
          }
        : undefined
    )
    await expect(store.getObject(KEY_A)).rejects.toMatchObject({ code: 'TooLarge' })
  })

  it('surfaces a missing object as a storage error with the service code', async () => {
    const { store } = storeWith((r) =>
      r.method === 'GET' && r.url.pathname === `/sermons/${KEY_A}`
        ? { status: 404, body: errorXml('BlobNotFound', 'The specified blob does not exist.') }
        : undefined
    )
    await expect(store.getObject(KEY_A)).rejects.toMatchObject({ statusCode: 404, code: 'BlobNotFound' })
  })

  it('deletes the blob and its snapshots, tolerating one already gone', async () => {
    const { store, requests } = storeWith((r) =>
      r.method === 'DELETE' ? { status: 404, body: errorXml('BlobNotFound', 'gone') } : undefined
    )
    await store.deleteObject(KEY_A)
    const del = requests.find((r) => r.method === 'DELETE')!
    expect(del.url.pathname).toBe(`/sermons/${KEY_A}`)
    expect(del.headers['x-ms-delete-snapshots']).toBe('include')
  })
})

// ---------------------------------------------------------------------------
// Signed URLs
// ---------------------------------------------------------------------------

describe('getSignedReadUrl', () => {
  it('is read-only, HTTPS-only, one blob, and expires', async () => {
    const { store } = storeWith(() => undefined)
    const url = new URL(
      await store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_A, sermonId: SERMON, expiresInSeconds: 300 })
    )
    expect(url.protocol).toBe('https:')
    expect(url.pathname).toBe(`/sermons/${KEY_A}`)
    const q = url.searchParams
    expect(q.get('sp')).toBe('r')
    // sr=b: a blob SAS, not a container SAS that could list or read siblings.
    expect(q.get('sr')).toBe('b')
    expect(q.get('spr')).toBe('https')
    expect(q.get('rscd')).toBe('attachment')
    expect(q.get('sig')).toBeTruthy()
    const expiry = Date.parse(q.get('se') as string)
    expect(expiry).toBe(NOW + 300_000)
    expect(Date.parse(q.get('st') as string)).toBeLessThanOrEqual(NOW)
    // The account key itself never appears in a URL handed to a browser.
    expect(url.toString()).not.toContain(ACCOUNT_KEY)
    expect(url.toString()).not.toContain(encodeURIComponent(ACCOUNT_KEY))
  })

  it('defaults to five minutes and refuses anything past fifteen', async () => {
    const { store } = storeWith(() => undefined)
    const url = new URL(await store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_A, sermonId: SERMON }))
    expect(Date.parse(url.searchParams.get('se') as string)).toBe(NOW + 300_000)
    for (const bad of [0, -1, 1.5, MAX_SIGNED_URL_SECONDS + 1, 86_400]) {
      await expect(
        store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_A, sermonId: SERMON, expiresInSeconds: bad })
      ).rejects.toMatchObject({ code: 'InvalidExpiry' })
    }
  })

  // The service verifies sig over exactly these fields; recomputing it here
  // with the key shows a widened permission or expiry would not validate.
  it('signs exactly the permission and expiry it states', async () => {
    const { store } = storeWith(() => undefined)
    const url = new URL(
      await store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_A, sermonId: SERMON, expiresInSeconds: 60 })
    )
    const { StorageSharedKeyCredential, generateBlobSASQueryParameters, BlobSASPermissions, SASProtocol } =
      jest.requireActual('@azure/storage-blob')
    const cred = new StorageSharedKeyCredential('myvowmedia', ACCOUNT_KEY)
    const q = url.searchParams
    const base = {
      containerName: 'sermons',
      blobName: KEY_A,
      protocol: SASProtocol.Https,
      startsOn: new Date(q.get('st') as string),
      contentDisposition: 'attachment',
      version: q.get('sv') as string,
    }
    const same = generateBlobSASQueryParameters(
      { ...base, permissions: BlobSASPermissions.parse('r'), expiresOn: new Date(q.get('se') as string) },
      cred
    )
    expect(same.signature).toBe(q.get('sig'))
    const widened = generateBlobSASQueryParameters(
      { ...base, permissions: BlobSASPermissions.parse('rw'), expiresOn: new Date(q.get('se') as string) },
      cred
    )
    expect(widened.signature).not.toBe(q.get('sig'))
    const extended = generateBlobSASQueryParameters(
      { ...base, permissions: BlobSASPermissions.parse('r'), expiresOn: new Date(NOW + 3_600_000) },
      cred
    )
    expect(extended.signature).not.toBe(q.get('sig'))
  })

  it("REGRESSION: will not sign another church's blob", async () => {
    const { store } = storeWith(() => undefined)
    await expect(
      store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_B, sermonId: SERMON })
    ).rejects.toMatchObject({ code: 'KeyNotOwned' })
    await expect(
      store.getSignedReadUrl({
        key: `churches/${CHURCH_B}/sermons/${SERMON}/sunday.mp3`,
        churchId: CHURCH_A,
        sermonId: SERMON,
      })
    ).rejects.toMatchObject({ code: 'KeyNotOwned' })
    await expect(
      store.getSignedReadUrl({
        key: `churches/${CHURCH_A}/sermons/${SERMON}/../../${CHURCH_B}/sermons/${SERMON}/a.mp3`,
        churchId: CHURCH_A,
        sermonId: SERMON,
      })
    ).rejects.toMatchObject({ code: 'KeyNotOwned' })
  })

  it('uses a user delegation key under the service principal', async () => {
    const udk = [
      '<?xml version="1.0" encoding="utf-8"?><UserDelegationKey>',
      '<SignedOid>00000000-0000-0000-0000-000000000001</SignedOid>',
      '<SignedTid>00000000-0000-0000-0000-000000000002</SignedTid>',
      '<SignedStart>2026-09-16T11:59:00Z</SignedStart>',
      '<SignedExpiry>2026-09-16T12:05:00Z</SignedExpiry>',
      '<SignedService>b</SignedService><SignedVersion>2025-01-05</SignedVersion>',
      `<Value>${Buffer.from('delegation-key').toString('base64')}</Value>`,
      '</UserDelegationKey>',
    ].join('')
    const fake = fakeAzure((r) =>
      r.method === 'POST' && r.url.searchParams.get('comp') === 'userdelegationkey'
        ? { status: 200, headers: { 'content-type': 'application/xml' }, body: udk }
        : undefined
    )
    const token = { getToken: async () => ({ token: 'aad-token', expiresOnTimestamp: NOW + 3_600_000 }) }
    const store = createBlobStore(
      {
        accountName: 'myvowmedia',
        containerName: 'sermons',
        auth: { kind: 'service-principal', tenantId: 't', clientId: 'c', certificatePath: '/x.pem' },
      },
      { httpClient: fake.httpClient as any, tokenCredential: token, now: () => NOW }
    )
    const url = new URL(await store.getSignedReadUrl({ key: KEY_A, churchId: CHURCH_A, sermonId: SERMON }))
    expect(url.searchParams.get('sp')).toBe('r')
    expect(url.searchParams.get('skoid')).toBe('00000000-0000-0000-0000-000000000001')
    expect(fake.requests.every((r) => r.headers.authorization === 'Bearer aad-token')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Credentials never leak
// ---------------------------------------------------------------------------

describe('credential hygiene', () => {
  it('REGRESSION: no thrown error or log line contains the key or a SAS signature', async () => {
    const leaky = `Server failed to authenticate the request. key=${ACCOUNT_KEY} sig=LEAKEDSIGNATURE`
    const { store } = storeWith(() => ({ status: 403, body: errorXml('AuthenticationFailed', leaky) }))

    const logged: string[] = []
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(' '))
      })
    )
    const stderr = jest.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
      logged.push(String(chunk))
      return true
    }) as any)

    try {
      const errors: unknown[] = []
      for (const call of [
        () => store.putObject(KEY_A, MP3, 'audio/mpeg'),
        () => store.getObject(KEY_A),
        () => store.deleteObject(KEY_A),
      ]) {
        try {
          await call()
        } catch (err) {
          errors.push(err)
        }
      }
      expect(errors).toHaveLength(3)
      for (const err of errors) {
        expect(err).toBeInstanceOf(BlobStorageError)
        const e = err as BlobStorageError & { cause?: unknown; request?: unknown }
        expect(e.cause).toBeUndefined()
        expect(e.request).toBeUndefined()
        const everything = [e.message, e.stack, JSON.stringify(e), String(e)].join('\n')
        expect(everything).not.toContain(ACCOUNT_KEY)
        expect(everything).not.toContain('LEAKEDSIGNATURE')
        expect(everything).not.toMatch(/SharedKey/)
      }
      // The container check failed first, so all three name it.
      expect((errors[0] as BlobStorageError).message).toBe(
        'Blob storage check container failed (HTTP 403 AuthenticationFailed).'
      )
    } finally {
      spies.forEach((s) => s.mockRestore())
      stderr.mockRestore()
    }
    for (const line of logged) {
      expect(line).not.toContain(ACCOUNT_KEY)
      expect(line).not.toContain('LEAKEDSIGNATURE')
    }
  })

  it('does not echo an unexpected error code verbatim', () => {
    const e = new BlobStorageError('upload', 500, `bad code with ${ACCOUNT_KEY}`)
    expect(e.message).toBe('Blob storage upload failed (HTTP 500).')
    expect(e.code).toBeUndefined()
  })

  it('names the missing variables, not their values, when unconfigured', async () => {
    const saved = process.env.AZURE_STORAGE_ACCOUNT_NAME
    const savedKey = process.env.AZURE_STORAGE_ACCOUNT_KEY
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'Invalid Name'
    process.env.AZURE_STORAGE_ACCOUNT_KEY = ACCOUNT_KEY
    try {
      const { putObject } = jest.requireActual('@/lib/storage/blob')
      await expect(putObject(KEY_A, MP3, 'audio/mpeg')).rejects.toThrow(/AZURE_STORAGE_ACCOUNT_NAME/)
      await expect(putObject(KEY_A, MP3, 'audio/mpeg')).rejects.not.toThrow(ACCOUNT_KEY)
    } finally {
      if (saved === undefined) delete process.env.AZURE_STORAGE_ACCOUNT_NAME
      else process.env.AZURE_STORAGE_ACCOUNT_NAME = saved
      if (savedKey === undefined) delete process.env.AZURE_STORAGE_ACCOUNT_KEY
      else process.env.AZURE_STORAGE_ACCOUNT_KEY = savedKey
    }
  })
})
