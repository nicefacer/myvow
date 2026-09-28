/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/media-library-store', () => ({ saveToPublicUploads: jest.fn() }))
jest.mock('@/lib/prisma', () => ({
  prisma: { media: { create: jest.fn(), findMany: jest.fn(), count: jest.fn() } },
}))

import { getServerSession } from 'next-auth'
import { saveToPublicUploads } from '@/lib/media-library-store'
import { prisma } from '@/lib/prisma'
import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/media/route'
import { detectMediaType, isSafeFolder } from '@/lib/media-library'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>')

function upload(bytes: Uint8Array, type: string, name: string, folder?: string) {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(bytes)], name, { type }))
  if (folder !== undefined) form.append('folder', folder)
  return new NextRequest('http://localhost/api/media', { method: 'POST', body: form })
}

function as(role: string | null) {
  ;(getServerSession as jest.Mock).mockResolvedValue(role ? { user: { id: 'staff1', role } } : null)
}

const writeFile = saveToPublicUploads as jest.Mock
beforeEach(() => {
  jest.clearAllMocks()
  ;(prisma.media.create as jest.Mock).mockImplementation(({ data }) => Promise.resolve({ id: 'm1', ...data }))
})

describe('media-library helpers', () => {
  it.each(['uploads', 'blog-2026', 'a'])('accepts folder %p', (f) => expect(isSafeFolder(f)).toBe(true))
  it.each(['../../app', 'a/b', '..', '', 'UPPER', '-lead', 'x'.repeat(33), 'a\\b'])('rejects folder %p', (f) =>
    expect(isSafeFolder(f)).toBe(false)
  )
  it('detects types from magic bytes only', () => {
    expect(detectMediaType(PNG)).toBe('image/png')
    expect(detectMediaType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(detectMediaType(new TextEncoder().encode('GIF89a...'))).toBe('image/gif')
    expect(detectMediaType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(detectMediaType(new TextEncoder().encode('%PDF-1.7'))).toBe('application/pdf')
    expect(detectMediaType(HTML)).toBeNull()
  })
})

describe('POST /api/media', () => {
  it('is staff-only', async () => {
    as(null)
    expect((await POST(upload(PNG, 'image/png', 'a.png'))).status).toBe(403)
    as('MEMBER')
    expect((await POST(upload(PNG, 'image/png', 'a.png'))).status).toBe(403)
    as('COACH')
    expect((await POST(upload(PNG, 'image/png', 'a.png'))).status).toBe(403)
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('refuses a folder that would escape public/uploads', async () => {
    as('ADMIN')
    const res = await POST(upload(PNG, 'image/png', 'a.png', '../../../app'))
    expect(res.status).toBe(400)
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('refuses HTML smuggled under an image type, whatever the file is named', async () => {
    as('ADMIN')
    const res = await POST(upload(HTML, 'image/png', 'evil.html'))
    expect(res.status).toBe(400)
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('stores a real image under a generated name with the detected extension', async () => {
    as('STAFF')
    const res = await POST(upload(PNG, 'image/png', 'photo.html', 'blog'))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.url).toMatch(/^\/uploads\/blog\/[0-9a-f-]{36}\.png$/)
    expect(writeFile.mock.calls[0][0]).toBe('blog')
    expect(writeFile.mock.calls[0][1]).toMatch(/^[0-9a-f-]{36}\.png$/)
    expect((prisma.media.create as jest.Mock).mock.calls[0][0].data).toMatchObject({
      mimeType: 'image/png',
      uploadedBy: 'staff1',
      folder: 'blog',
    })
  })
})

describe('GET /api/media', () => {
  it('is staff-only and bounds the page size', async () => {
    as('MEMBER')
    expect((await GET(new NextRequest('http://localhost/api/media'))).status).toBe(403)
    as('ADMIN')
    ;(prisma.media.findMany as jest.Mock).mockResolvedValue([])
    ;(prisma.media.count as jest.Mock).mockResolvedValue(0)
    const res = await GET(new NextRequest('http://localhost/api/media?limit=100000&page=-4'))
    expect(res.status).toBe(200)
    expect((prisma.media.findMany as jest.Mock).mock.calls[0][0]).toMatchObject({ skip: 0, take: 100 })
  })
})
