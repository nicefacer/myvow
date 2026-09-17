import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import { createSermon } from '@/lib/sermons/ingest'
import { sermonScriptureReport } from '@/lib/sermons/scripture-check'
import { blobConfigured, s3Blob } from '@/lib/storage/blob'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'

/** Whisper's ceiling. Rejected here rather than after a long upload. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024
const MAX_TRANSCRIPT_CHARS = 500_000

const ALLOWED_AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
])

/**
 * Confirms the caller administers THIS church.
 *
 * Not merely that they are signed in, and not merely that they administer some
 * church. A church admin has no business uploading to, listing, or removing
 * another congregation's sermons.
 */
async function requireChurchAdmin(churchId: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  return { userId: user.id }
}

/** Lists this church's sermons. Never another's. */
export async function GET(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  const sermons = await prisma.sermon.findMany({
    where: { churchId },
    orderBy: { createdAt: 'desc' },
    take: 200,
    // Transcripts are deliberately not selected: a list view has no need of
    // the content, and shipping it would spread PHI across responses that do
    // not require it.
    select: {
      id: true,
      title: true,
      preacher: true,
      preachedOn: true,
      sourceType: true,
      status: true,
      durationSeconds: true,
      takedownAt: true,
      lastError: true,
      createdAt: true,
    },
  })

  // Which sermons carry scripture the system could not verify, so the church
  // can correct the transcript. For this church's admins only; a member is
  // never shown it.
  const report = await sermonScriptureReport(
    churchId,
    sermons.map((s) => s.id)
  )

  return NextResponse.json({
    sermons: sermons.map((s) => ({ ...s, scripture: report.get(s.id) ?? null })),
  })
}

/**
 * Uploads a sermon.
 *
 * multipart/form-data: an audio file, or a pasted transcript, plus the rights
 * confirmation. The attestation is validated inside createSermon before
 * anything is written or uploaded.
 */
export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Expected multipart form data.' }, { status: 400 })
  }

  const title = String(form.get('title') ?? '').trim()
  if (!title || title.length > 300) {
    return NextResponse.json({ error: 'A title of up to 300 characters is required.' }, { status: 400 })
  }

  const termsText = String(form.get('termsText') ?? '')
  const termsHash = String(form.get('termsHash') ?? '')
  const acknowledged = String(form.get('acknowledged') ?? '') === 'true'
  if (!termsText || !termsHash) {
    return NextResponse.json({ error: 'The rights confirmation is missing.' }, { status: 400 })
  }

  const preacher = String(form.get('preacher') ?? '').trim() || null
  const preachedOnRaw = String(form.get('preachedOn') ?? '').trim()
  const preachedOn = preachedOnRaw ? new Date(preachedOnRaw) : null
  if (preachedOn && Number.isNaN(preachedOn.getTime())) {
    return NextResponse.json({ error: 'preachedOn is not a valid date.' }, { status: 400 })
  }

  const file = form.get('audio')
  const transcript = String(form.get('transcript') ?? '').trim()

  const isAudio = file instanceof File && file.size > 0
  if (!isAudio && !transcript) {
    return NextResponse.json(
      { error: 'Provide either an audio file or a transcript.' },
      { status: 400 }
    )
  }
  if (!isAudio && transcript.length > MAX_TRANSCRIPT_CHARS) {
    return NextResponse.json({ error: 'That transcript is too long.' }, { status: 413 })
  }

  let audio: { buffer: Buffer; filename: string; mimeType: string } | null = null
  if (isAudio) {
    const f = file as File
    if (f.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: `Audio must be ${MAX_AUDIO_BYTES} bytes or smaller.` },
        { status: 413 }
      )
    }
    if (!ALLOWED_AUDIO_TYPES.has(f.type)) {
      return NextResponse.json({ error: `Unsupported audio type ${f.type}.` }, { status: 415 })
    }
    if (!blobConfigured()) {
      // Said plainly rather than failing deep inside the upload: without
      // storage configured there is nowhere for the audio to go.
      return NextResponse.json(
        { error: 'Audio upload is unavailable: blob storage is not configured.' },
        { status: 503 }
      )
    }
    audio = {
      buffer: Buffer.from(await f.arrayBuffer()),
      filename: f.name,
      mimeType: f.type,
    }
  }

  try {
    const { sermonId } = await createSermon({
      churchId,
      attestedByUserId: auth.userId,
      title,
      preacher,
      preachedOn,
      sourceType: isAudio ? 'AUDIO' : 'TEXT',
      transcript: isAudio ? null : transcript,
      audio,
      attestation: { termsText, termsHash, acknowledged },
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
      blob: s3Blob,
    })
    return NextResponse.json({ sermonId, status: 'PENDING' }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upload failed.'
    // A rejected rights confirmation is the caller's problem to fix, so it is
    // a 400 rather than a 500.
    const status = /rights confirmation/i.test(message) ? 400 : 500
    if (status === 500) console.error('[sermons] upload failed', err)
    return NextResponse.json({ error: message }, { status })
  }
}
