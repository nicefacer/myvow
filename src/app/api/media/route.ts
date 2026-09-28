import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import crypto from 'crypto'
import { saveToPublicUploads } from '@/lib/media-library-store'
import { detectMediaType, isSafeFolder, MEDIA_LIBRARY_MAX_BYTES, MEDIA_LIBRARY_TYPES } from '@/lib/media-library'

/**
 * The admin media library (src/app/admin/media). Staff-only: files land in
 * public/, so anything uploaded here is served to the world.
 *
 * Hardened (Slice 12): the folder is allow-listed (no path traversal out of
 * public/uploads), the stored extension comes from the detected type rather
 * than the uploaded name (no .html/.svg smuggled under an image MIME), the
 * bytes must match the declared type, and listing is paged with a bound.
 */
const STAFF_ROLES = new Set(['STAFF', 'ADMIN', 'SUPER_ADMIN'])

async function staffUser(): Promise<{ id: string } | null> {
  const session = await getServerSession(authOptions)
  const user = session?.user as { id?: unknown; role?: unknown } | undefined
  if (!user || typeof user.id !== 'string' || typeof user.role !== 'string') return null
  if (!STAFF_ROLES.has(user.role)) return null
  return { id: user.id }
}

export async function POST(request: NextRequest) {
  const user = await staffUser()
  if (!user) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Expected a multipart upload' }, { status: 400 })
  }
  const file = formData.get('file')
  const rawFolder = formData.get('folder')
  const folder = typeof rawFolder === 'string' && rawFolder.length > 0 ? rawFolder : 'uploads'

  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  if (!isSafeFolder(folder)) return NextResponse.json({ error: 'Invalid folder' }, { status: 400 })
  if (!MEDIA_LIBRARY_TYPES[file.type]) return NextResponse.json({ error: 'File type not allowed' }, { status: 400 })
  if (file.size > MEDIA_LIBRARY_MAX_BYTES) return NextResponse.json({ error: 'File too large (max 5MB)' }, { status: 400 })

  const buffer = Buffer.from(await file.arrayBuffer())
  const detected = detectMediaType(buffer)
  if (!detected || detected !== file.type) {
    return NextResponse.json({ error: 'File contents do not match its type' }, { status: 400 })
  }

  const filename = `${crypto.randomUUID()}.${MEDIA_LIBRARY_TYPES[detected]}`
  await saveToPublicUploads(folder, filename, buffer)

  const url = `/uploads/${folder}/${filename}`
  const originalName = file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 200) || filename

  const media = await prisma.media.create({
    data: {
      filename,
      originalName,
      url,
      mimeType: detected,
      size: buffer.length,
      uploadedBy: user.id,
      folder,
    },
  })

  return NextResponse.json({ media, url }, { status: 201 })
}

export async function GET(request: NextRequest) {
  const user = await staffUser()
  if (!user) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { searchParams } = new URL(request.url)
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') ?? '20', 10) || 20))

  const [media, total] = await Promise.all([
    prisma.media.findMany({
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.media.count(),
  ])

  return NextResponse.json({ media, total, page, totalPages: Math.ceil(total / limit) })
}
