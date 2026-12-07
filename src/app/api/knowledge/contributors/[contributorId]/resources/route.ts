import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { azureBlob, blobConfigured } from '@/lib/storage/blob'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'
import { createResource, ResourceRejectedError, type AuthorInput } from '@/lib/knowledge/ingest'
import { resourceScriptureReport } from '@/lib/knowledge/scripture'
import { contributorAttributionTotals } from '@/lib/knowledge/attribution'
import { STATUS_LABELS } from '@/lib/knowledge/resource-status'
import {
  MAX_AUDIO_UPLOAD_BYTES,
  MAX_DOCUMENT_BYTES,
  isDeclaredDocumentType,
  MAX_TEXT_CHARS,
  isDeclaredTextType,
  refusalNameFor,
  validateTextUpload,
} from '@/lib/knowledge/upload'
import { isDeclaredAudioType } from '@/lib/sermons/audio-upload'
import { requireActor, serverError } from '@/lib/knowledge/http'
import type { AuthorRole, LicenseKind, ResourceType, RightsBasis } from '@prisma/client'

/** The largest multipart body worth reading: the file plus the form fields. */
const MAX_BODY_BYTES =
  Math.max(MAX_AUDIO_UPLOAD_BYTES, MAX_DOCUMENT_BYTES) + 1024 * 1024 + MAX_TEXT_CHARS * 4

const RESOURCE_TYPES: readonly ResourceType[] = [
  'SERMON',
  'SERMON_SERIES',
  'LECTURE',
  'CLASS_CURRICULUM',
  'ARTICLE',
  'PERIODICAL_ISSUE',
  'BOOK_EXCERPT',
  'COMMENTARY',
  'BULLETIN',
  'DEVOTIONAL',
  'INTERVIEW',
  'OTHER',
]
const LICENSE_KINDS: readonly LicenseKind[] = [
  'PUBLIC_DOMAIN',
  'CC_BY',
  'CC_BY_SA',
  'CC_BY_NC',
  'CC_BY_NC_SA',
  'PERMISSION_GRANTED',
  'CUSTOM',
]
const RIGHTS_BASES: readonly RightsBasis[] = [
  'OWN_WORK',
  'WORK_FOR_HIRE',
  'WRITTEN_PERMISSION',
  'ESTATE_PERMISSION',
  'PUBLIC_DOMAIN',
  'OPEN_LICENSE',
]
const AUTHOR_ROLES: readonly AuthorRole[] = [
  'PREACHER',
  'WRITER',
  'TEACHER',
  'EDITOR',
  'TRANSLATOR',
  'COMPILER',
  'SPEAKER',
]

/**
 * GET: this contributor's own library. Never another's.
 *
 * The text is deliberately not selected. A list view has no need of it, and
 * shipping a whole archive's transcripts into every page load would spread
 * material across responses that do not require it.
 *
 * Three things are joined on, because they are the three questions a
 * contributor opens this page to ask: where is each item (the status and its
 * words), how has it been credited (the attribution count), and is there
 * anything wrong with the text (the scripture report).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ contributorId: string }> }
) {
  const { contributorId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error

  try {
    const resources = await prisma.knowledgeResource.findMany({
      where: { contributorId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        title: true,
        resourceType: true,
        sourceType: true,
        status: true,
        issuedOn: true,
        eventName: true,
        seriesTitle: true,
        reviewNote: true,
        withdrawnAt: true,
        lastError: true,
        createdAt: true,
        authorships: {
          orderBy: { ordinal: 'asc' },
          select: { role: true, author: { select: { id: true, displayName: true } } },
        },
        categories: { select: { category: { select: { slug: true, label: true } } } },
        grants: {
          where: { supersededAt: null },
          select: {
            licenseKind: true,
            rightsBasis: true,
            attributionText: true,
            attributionRequired: true,
            allowIndexing: true,
            allowQuotation: true,
            allowFullTextDisplay: true,
            allowRedistribution: true,
            allowModelTraining: true,
            allowCommercialUse: true,
            allowDerivatives: true,
            embargoUntil: true,
            expiresAt: true,
            grantedByName: true,
            grantedAt: true,
          },
        },
        requests: {
          where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
          select: { id: true, kind: true, status: true, requestedAt: true },
        },
      },
    })

    const [scripture, attribution] = await Promise.all([
      resourceScriptureReport(
        contributorId,
        resources.map((r) => r.id)
      ),
      contributorAttributionTotals(contributorId),
    ])

    return NextResponse.json({
      resources: resources.map((r) => ({
        ...r,
        statusLabel: STATUS_LABELS[r.status],
        grant: r.grants[0] ?? null,
        grants: undefined,
        authors: r.authorships.map((a) => ({ ...a.author, role: a.role })),
        authorships: undefined,
        categories: r.categories.map((c) => c.category),
        scripture: scripture.get(r.id) ?? null,
        uses: attribution.get(r.id)?.total ?? 0,
        lastUsedAt: attribution.get(r.id)?.lastUsedAt ?? null,
      })),
    })
  } catch (err) {
    return serverError('resource list', err)
  }
}

/**
 * POST: contributes one item.
 *
 * multipart/form-data: an audio file, an uploaded text file, or pasted text,
 * plus the authors, the categories and the permission grant. Everything that
 * decides whether this may be stored at all is validated inside
 * createResource, before a row is written or an object uploaded.
 *
 * The resource lands as a DRAFT. Submitting it is a second, deliberate act,
 * because a contributor filling in an archive of two hundred bulletins should
 * be able to get the metadata right before any of it is in a queue.
 */
export async function POST(req: Request, { params }: { params: Promise<{ contributorId: string }> }) {
  const { contributorId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error

  // Refused before the body is buffered: formData() reads all of it.
  const declaredLength = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'That upload is too large.' }, { status: 413 })
  }

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Expected multipart form data.' }, { status: 400 })
  }

  const str = (name: string) => String(form.get(name) ?? '').trim()

  const resourceType = str('resourceType') as ResourceType
  if (!RESOURCE_TYPES.includes(resourceType)) {
    return NextResponse.json({ error: 'Choose what kind of material this is.' }, { status: 400 })
  }
  const licenseKind = str('licenseKind') as LicenseKind
  if (!LICENSE_KINDS.includes(licenseKind)) {
    return NextResponse.json({ error: 'Choose a licence.' }, { status: 400 })
  }
  const rightsBasis = str('rightsBasis') as RightsBasis
  if (!RIGHTS_BASES.includes(rightsBasis)) {
    return NextResponse.json({ error: 'Say how you are entitled to grant permission.' }, { status: 400 })
  }

  const issuedOnRaw = str('issuedOn')
  const issuedOn = issuedOnRaw ? new Date(issuedOnRaw) : null
  if (issuedOn && Number.isNaN(issuedOn.getTime())) {
    return NextResponse.json({ error: 'That date could not be read.' }, { status: 400 })
  }

  let authors: AuthorInput[]
  try {
    authors = parseAuthors(String(form.get('authors') ?? '[]'))
  } catch {
    return NextResponse.json({ error: 'The author details could not be read.' }, { status: 400 })
  }

  const permissions = {
    allowIndexing: str('allowIndexing') === 'true',
    allowQuotation: str('allowQuotation') === 'true',
    allowFullTextDisplay: str('allowFullTextDisplay') === 'true',
    allowRedistribution: str('allowRedistribution') === 'true',
    allowModelTraining: str('allowModelTraining') === 'true',
    allowCommercialUse: str('allowCommercialUse') === 'true',
    allowDerivatives: str('allowDerivatives') === 'true',
  }

  const termsText = String(form.get('termsText') ?? '')
  const termsHash = str('termsHash')
  if (!termsText || !termsHash) {
    return NextResponse.json({ error: 'The permission grant is missing.' }, { status: 400 })
  }

  const file = form.get('file')
  const pasted = String(form.get('text') ?? '').trim()
  const hasFile = file instanceof File && file.size > 0

  if (!hasFile && !pasted) {
    return NextResponse.json(
      { error: 'Upload a recording or a text file, or paste the text.' },
      { status: 400 }
    )
  }

  let sourceType: 'AUDIO' | 'TEXT' | 'DOCUMENT' = pasted ? 'TEXT' : 'AUDIO'
  let text: string | null = pasted || null
  let upload: { buffer: Buffer; filename: string; mimeType: string } | null = null

  if (hasFile) {
    const f = file as File
    const named = refusalNameFor(f.type)
    if (named) {
      // Said by name rather than refused generically: a librarian with a
      // folder of scanned PDFs deserves to know that is the reason and what
      // to do instead, not that their file "is not supported".
      return NextResponse.json(
        {
          error: `${named} files cannot be read yet. Paste the text instead, or upload audio or a .txt file.`,
        },
        { status: 415 }
      )
    }

    if (isDeclaredAudioType(f.type)) {
      if (f.size > MAX_AUDIO_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: `A recording must be ${MAX_AUDIO_UPLOAD_BYTES} bytes or smaller.` },
          { status: 413 }
        )
      }
      if (!blobConfigured()) {
        // Said plainly rather than failing deep inside the upload.
        return NextResponse.json(
          { error: 'Recordings cannot be accepted right now: storage is not configured.' },
          { status: 503 }
        )
      }
      sourceType = 'AUDIO'
      text = null
      upload = {
        buffer: Buffer.from(await f.arrayBuffer()),
        filename: f.name,
        mimeType: f.type,
      }
    } else if (isDeclaredTextType(f.type)) {
      // Read here, and the TEXT stored as text: a .txt needs no transcription
      // and no object, so storing one would be a copy nobody reads.
      const verdict = validateTextUpload({
        buffer: Buffer.from(await f.arrayBuffer()),
        declaredType: f.type,
        filename: f.name,
      })
      if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: verdict.status })
      sourceType = 'TEXT'
      text = verdict.text
      upload = null
    } else if (isDeclaredDocumentType(f.type)) {
      if (f.size > MAX_DOCUMENT_BYTES) {
        return NextResponse.json(
          { error: `A document must be ${MAX_DOCUMENT_BYTES} bytes or smaller.` },
          { status: 413 }
        )
      }
      if (!blobConfigured()) {
        return NextResponse.json(
          { error: 'Documents cannot be accepted right now: storage is not configured.' },
          { status: 503 }
        )
      }
      // Stored, not read. Whether the text can be got out of it is decided by
      // the EXTRACT job: parsing a 400-page scan inside this request would
      // time out the contributor's browser, and a scan has to be refused with
      // an explanation rather than a timeout.
      sourceType = 'DOCUMENT'
      text = null
      upload = {
        buffer: Buffer.from(await f.arrayBuffer()),
        filename: f.name,
        mimeType: f.type,
      }
    } else {
      return NextResponse.json(
        {
          error:
            'Upload audio, a PDF, a Word (.docx) file or plain text, or paste the text.',
        },
        { status: 415 }
      )
    }
  }

  try {
    const { resourceId } = await createResource({
      actor: auth.actor,
      title: str('title'),
      summary: str('summary') || null,
      resourceType,
      sourceType,
      language: str('language') || 'en',
      issuedOn,
      eventName: str('eventName') || null,
      seriesTitle: str('seriesTitle') || null,
      citation: str('citation') || null,
      sourceUrl: str('sourceUrl') || null,
      authors,
      categorySlugs: form.getAll('categories').map((c) => String(c)),
      text,
      file: upload,
      grant: {
        licenseKind,
        rightsBasis,
        licenseNote: str('licenseNote') || null,
        permissions,
        attributionText: str('attributionText') || null,
        attributionRequired: str('attributionRequired') !== 'false',
        embargoUntil: dateOrNull(str('embargoUntil')),
        expiresAt: dateOrNull(str('expiresAt')),
        grantedByName: str('grantedByName'),
        grantedByTitle: str('grantedByTitle') || null,
        termsText,
        termsHash,
        acknowledged: str('acknowledged') === 'true',
      },
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
      blob: azureBlob,
    })

    return NextResponse.json({ resourceId, status: 'DRAFT' }, { status: 201 })
  } catch (err) {
    if (err instanceof ResourceRejectedError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    return serverError('resource upload', err)
  }
}

function dateOrNull(raw: string): Date | null {
  if (!raw) return null
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * The authors, as a JSON array in a form field.
 *
 * JSON inside multipart because an author is four fields and there may be
 * several, and `authors[0][displayName]` conventions are a parser nobody
 * should have to write twice. Validated field by field rather than cast: this
 * is the one part of the form that creates rows naming real people.
 */
function parseAuthors(raw: string): AuthorInput[] {
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new Error('authors is not a list')
  return parsed.slice(0, 10).map((entry) => {
    const a = entry as Record<string, unknown>
    const role = typeof a.role === 'string' && AUTHOR_ROLES.includes(a.role as AuthorRole)
      ? (a.role as AuthorRole)
      : 'PREACHER'
    return {
      authorId: typeof a.authorId === 'string' && a.authorId ? a.authorId : null,
      displayName:
        typeof a.displayName === 'string' ? a.displayName.trim().slice(0, 200) || null : null,
      role,
      birthYear: year(a.birthYear),
      deathYear: year(a.deathYear),
      isDeceased: a.isDeceased === true,
      affiliation:
        typeof a.affiliation === 'string' ? a.affiliation.trim().slice(0, 200) || null : null,
    }
  })
}

/** A plausible year, or null. Rejects 0, negatives and far futures. */
function year(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN
  if (!Number.isInteger(n) || n < 1 || n > new Date().getUTCFullYear()) return null
  return n
}
