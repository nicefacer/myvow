/**
 * Creating a contributed resource.
 *
 * Four preconditions, all checked before anything is written or uploaded,
 * because a resource missing any one of them is material MyVow could not
 * defend holding:
 *
 *   1. the contributor is VERIFIED. PENDING may draft, not submit.
 *   2. at least one author is identified. "Identify the author" is not a
 *      metadata nicety: a corpus that quotes a sermon it cannot attribute is
 *      doing the one thing this network exists to avoid.
 *   3. a permission grant validates -- the exact wording, its hash, the name
 *      of the person granting it, and at least one permission ticked.
 *   4. the material itself is there: audio, a PDF or Word document, an
 *      uploaded text file, or pasted text.
 *
 * The resource, its authorships and its grant are written in ONE transaction.
 * A resource that existed without a grant, because a second insert failed,
 * would be exactly the row nobody could account for later -- the same
 * reasoning as createSermon and its attestation.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { randomUUID } from 'crypto'
import { prisma } from '@/lib/prisma'
import type {
  AuthorRole,
  LicenseKind,
  ResourceSourceType,
  ResourceType,
  RightsBasis,
} from '@prisma/client'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { objectKeyForResource, type BlobPort } from '@/lib/storage/blob'
import { validateAudioUpload } from '@/lib/sermons/audio-upload'
import { validateDocumentUpload } from '@/lib/knowledge/upload'
import {
  buildGrantTerms,
  GRANT_TERMS_VERSION,
  suggestAttribution,
  validateGrant,
  type GrantPermissions,
} from '@/lib/knowledge/permission-grant'
import { canSubmit, canGrantPermissions } from '@/lib/knowledge/contributor'
import type { ActorContext } from '@/lib/knowledge/contributor'

export interface AuthorInput {
  /** An existing author in this denomination, when the contributor picked one. */
  authorId?: string | null
  /** Otherwise, a new one. */
  displayName?: string | null
  role: AuthorRole
  birthYear?: number | null
  deathYear?: number | null
  isDeceased?: boolean
  affiliation?: string | null
}

export interface CreateResourceInput {
  actor: ActorContext
  title: string
  summary?: string | null
  resourceType: ResourceType
  sourceType: ResourceSourceType
  language?: string
  issuedOn?: Date | null
  eventName?: string | null
  seriesTitle?: string | null
  citation?: string | null
  sourceUrl?: string | null

  authors: AuthorInput[]
  categorySlugs?: string[]

  /** For TEXT resources, pasted or read from an uploaded text file. */
  text?: string | null
  /** For AUDIO resources, and for an uploaded text file we also store. */
  file?: { buffer: Buffer; filename: string; mimeType: string } | null

  grant: {
    licenseKind: LicenseKind
    rightsBasis: RightsBasis
    licenseNote?: string | null
    permissions: GrantPermissions
    attributionText?: string | null
    attributionRequired?: boolean
    embargoUntil?: Date | null
    expiresAt?: Date | null
    grantedByName: string
    grantedByTitle?: string | null
    termsText: string
    termsHash: string
    acknowledged: boolean
  }

  ipAddress: string | null
  userAgent: string | null
  blob: BlobPort
}

/** A refusal the caller should show the contributor, with its HTTP status. */
export class ResourceRejectedError extends Error {
  readonly status: 400 | 403 | 409 | 413 | 415
  constructor(status: 400 | 403 | 409 | 413 | 415, message: string) {
    super(message)
    this.name = 'ResourceRejectedError'
    this.status = status
  }
}

export async function createResource(
  input: CreateResourceInput
): Promise<{ resourceId: string; grantId: string }> {
  const { actor } = input

  if (!canSubmit(actor.contributorStatus)) {
    throw new ResourceRejectedError(
      403,
      'Your registration has not been verified yet, so material cannot be submitted. We will email you when it is.'
    )
  }
  // A rights grant is a statement about who may use somebody's work. An
  // EDITOR uploads; an OWNER signs.
  if (!canGrantPermissions(actor.role)) {
    throw new ResourceRejectedError(
      403,
      'Only an owner of this contributor account can grant permission for material.'
    )
  }

  const title = input.title.trim()
  if (!title || title.length > 300) {
    throw new ResourceRejectedError(400, 'A title of up to 300 characters is required.')
  }

  const authors = input.authors.filter((a) => a.authorId || a.displayName?.trim())
  if (authors.length === 0) {
    throw new ResourceRejectedError(
      400,
      'Identify at least one author. Material we cannot attribute cannot be used.'
    )
  }

  // Resolved before the grant terms are rebuilt, because the terms name the
  // authors and the hash must match what the contributor was shown.
  const resolved = await resolveAuthors(actor, authors)

  const attributionText =
    input.grant.attributionText?.trim() ||
    suggestAttribution({
      authorNames: resolved.map((a) => a.displayName),
      contributorName: resolved.contributorName,
      issuedOn: input.issuedOn ?? null,
    })

  // The terms are rebuilt server-side from the server's own view of the facts
  // and compared by hash to what the client returned. A client that posts
  // different wording than it displayed therefore cannot have its version
  // stored as the record of what was agreed.
  const expected = buildGrantTerms({
    contributorName: resolved.contributorName,
    denominationName: resolved.denominationName,
    resourceTitle: title,
    authorNames: resolved.map((a) => a.displayName),
    licenseKind: input.grant.licenseKind,
    rightsBasis: input.grant.rightsBasis,
    permissions: input.grant.permissions,
    attributionText,
  })

  const verdict = validateGrant({
    termsText: input.grant.termsText,
    termsHash: input.grant.termsHash,
    acknowledged: input.grant.acknowledged,
    grantedByName: input.grant.grantedByName,
    permissions: input.grant.permissions,
  })
  if (verdict.status === 'REJECTED') {
    throw new ResourceRejectedError(400, `Permission grant rejected: ${verdict.reason}`)
  }
  if (input.grant.termsText !== expected) {
    throw new ResourceRejectedError(
      409,
      'The permissions on this page are out of date. Reload it and grant them again.'
    )
  }

  if (input.sourceType === 'DOCUMENT' && !input.file) {
    throw new ResourceRejectedError(400, 'A document resource needs a file.')
  }
  if (input.sourceType === 'TEXT' && !input.text?.trim()) {
    throw new ResourceRejectedError(400, 'A text resource needs its text.')
  }
  if (input.sourceType === 'AUDIO' && !input.file) {
    throw new ResourceRejectedError(400, 'An audio resource needs a file.')
  }

  // Checked here as well as in the route: this is what every caller goes
  // through, and nothing downstream re-reads the bytes.
  //
  // One variable for both, because from this point on audio and a document
  // are the same thing to the row: bytes to store under a key, with a
  // content type, that a later job will read. Only the job kind differs.
  let stored: { buffer: Buffer; contentType: string; filename: string } | null = null
  if (input.sourceType === 'AUDIO' && input.file) {
    const audioVerdict = validateAudioUpload({
      buffer: input.file.buffer,
      declaredType: input.file.mimeType,
      filename: input.file.filename,
    })
    if (!audioVerdict.ok) {
      throw new ResourceRejectedError(audioVerdict.status, audioVerdict.error)
    }
    stored = {
      buffer: input.file.buffer,
      contentType: audioVerdict.contentType,
      filename: audioVerdict.filename,
    }
  }
  if (input.sourceType === 'DOCUMENT' && input.file) {
    // By its bytes, not its declared type -- and for a .docx that means
    // checking it is really a Word package rather than any zip, because
    // handing an arbitrary archive to a document parser is how a zip bomb
    // gets read. Whether the document can be READ is not decided here: that
    // needs the parser, which runs in the job.
    const documentVerdict = validateDocumentUpload({
      buffer: input.file.buffer,
      declaredType: input.file.mimeType,
      filename: input.file.filename,
    })
    if (!documentVerdict.ok) {
      throw new ResourceRejectedError(documentVerdict.status, documentVerdict.error)
    }
    stored = {
      buffer: input.file.buffer,
      contentType: documentVerdict.contentType,
      filename: documentVerdict.filename,
    }
  }

  // The id is chosen here so the storage key can be written with the row: a
  // key written after the upload would race anything watching the container.
  const newId = randomUUID()
  const storageKey = stored
    ? objectKeyForResource({
        denominationId: actor.denominationId,
        contributorId: actor.contributorId,
        resourceId: newId,
        filename: stored.filename,
      })
    : null

  const categoryIds = await resolveCategories(actor.denominationId, input.categorySlugs ?? [])

  const { resourceId, grantId } = await prisma.$transaction(async (tx) => {
    const resource = await tx.knowledgeResource.create({
      data: {
        id: newId,
        denominationId: actor.denominationId,
        contributorId: actor.contributorId,
        title,
        summary: input.summary?.trim() || null,
        resourceType: input.resourceType,
        sourceType: input.sourceType,
        language: (input.language ?? 'en').toLowerCase(),
        issuedOn: input.issuedOn ?? null,
        eventName: input.eventName?.trim() || null,
        seriesTitle: input.seriesTitle?.trim() || null,
        citation: input.citation?.trim() || null,
        sourceUrl: input.sourceUrl?.trim() || null,
        storageKey,
        mimeType: stored?.contentType ?? null,
        byteSize: input.file?.buffer.byteLength ?? null,
        status: 'DRAFT',
        ...(input.sourceType === 'TEXT' && input.text
          ? { encryptedBody: encryptToBytes(input.text), keyVersion: PHI_KEY_VERSION }
          : {}),
      },
      select: { id: true },
    })

    for (let i = 0; i < resolved.length; i += 1) {
      await tx.resourceAuthorship.create({
        data: {
          resourceId: resource.id,
          authorId: resolved[i].id,
          role: resolved[i].role,
          ordinal: i,
        },
      })
    }

    for (const categoryId of categoryIds) {
      await tx.resourceCategoryLink.create({
        data: { resourceId: resource.id, categoryId, source: 'CONTRIBUTOR', assignedByUserId: actor.userId },
      })
    }

    const grant = await tx.resourcePermissionGrant.create({
      data: {
        resourceId: resource.id,
        contributorId: actor.contributorId,
        denominationId: actor.denominationId,
        licenseKind: input.grant.licenseKind,
        rightsBasis: input.grant.rightsBasis,
        licenseNote: input.grant.licenseNote?.trim() || null,
        ...input.grant.permissions,
        attributionRequired: input.grant.attributionRequired ?? true,
        attributionText,
        embargoUntil: input.grant.embargoUntil ?? null,
        expiresAt: input.grant.expiresAt ?? null,
        grantedByUserId: actor.userId,
        grantedByName: input.grant.grantedByName.trim(),
        grantedByTitle: input.grant.grantedByTitle?.trim() || null,
        termsText: input.grant.termsText,
        termsHash: input.grant.termsHash,
        termsVersion: GRANT_TERMS_VERSION,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      },
      select: { id: true },
    })

    await tx.resourceProcessingEvent.create({
      data: {
        resourceId: resource.id,
        fromStatus: null,
        toStatus: 'DRAFT',
        actor: 'CONTRIBUTOR',
        actorUserId: actor.userId,
        note: 'Uploaded, with a permission grant.',
      },
    })

    return { resourceId: resource.id, grantId: grant.id }
  })

  if (stored && storageKey) {
    // Uploaded after the row, and the row is marked FAILED if the object
    // cannot be stored. A resource left in DRAFT with no object would invite
    // the contributor to submit material that is not there.
    try {
      await input.blob.putObject(storageKey, stored.buffer, stored.contentType)
    } catch (err) {
      await prisma.knowledgeResource.update({
        where: { id: resourceId },
        data: {
          status: 'FAILED',
          lastError: 'The file could not be stored. Upload it again.',
        },
      })
      await prisma.resourceProcessingEvent.create({
        data: {
          resourceId,
          fromStatus: 'DRAFT',
          toStatus: 'FAILED',
          actor: 'SYSTEM',
          note: 'The uploaded file could not be stored. Please upload it again.',
        },
      })
      throw err
    }
  }

  return { resourceId, grantId }
}

interface ResolvedAuthor {
  id: string
  displayName: string
  role: AuthorRole
}

/**
 * Turns the author inputs into rows, creating any that are new.
 *
 * A new author is created rather than matched by name on purpose. Two
 * contributors who both enter "Marshall Keeble" produce two rows, and staff
 * merge them with mergedIntoAuthorId -- which keeps existing authorships
 * resolving. Matching on a name string would instead silently merge two
 * different people who shared one, and attributing one preacher's sermon to
 * another is a false statement about a named person.
 */
async function resolveAuthors(
  actor: ActorContext,
  authors: AuthorInput[]
): Promise<ResolvedAuthor[] & { contributorName: string; denominationName: string }> {
  const contributor = await prisma.knowledgeContributor.findUnique({
    where: { id: actor.contributorId },
    select: { displayName: true, denomination: { select: { name: true } } },
  })
  if (!contributor) throw new ResourceRejectedError(403, 'Unknown contributor.')

  const out: ResolvedAuthor[] = []
  for (const author of authors) {
    if (author.authorId) {
      const existing = await prisma.knowledgeAuthor.findFirst({
        // Scoped to this denomination: an author id from another tenant must
        // not become the credited author here.
        where: { id: author.authorId, denominationId: actor.denominationId },
        select: { id: true, displayName: true, mergedIntoAuthorId: true },
      })
      if (!existing) {
        throw new ResourceRejectedError(400, 'That author is not in this library.')
      }
      // Follow one merge hop, so picking a merged row credits the row that
      // replaced it rather than one nothing displays.
      if (existing.mergedIntoAuthorId) {
        const target = await prisma.knowledgeAuthor.findUnique({
          where: { id: existing.mergedIntoAuthorId },
          select: { id: true, displayName: true },
        })
        if (target) {
          out.push({ id: target.id, displayName: target.displayName, role: author.role })
          continue
        }
      }
      out.push({ id: existing.id, displayName: existing.displayName, role: author.role })
      continue
    }

    const displayName = (author.displayName ?? '').trim()
    if (!displayName) throw new ResourceRejectedError(400, 'An author needs a name.')
    if (
      author.birthYear != null &&
      author.deathYear != null &&
      author.deathYear < author.birthYear
    ) {
      throw new ResourceRejectedError(400, `${displayName} cannot have died before being born.`)
    }
    const created = await prisma.knowledgeAuthor.create({
      data: {
        denominationId: actor.denominationId,
        displayName,
        sortName: sortNameFor(displayName),
        birthYear: author.birthYear ?? null,
        deathYear: author.deathYear ?? null,
        isDeceased: author.isDeceased ?? author.deathYear != null,
        affiliation: author.affiliation?.trim() || null,
        enteredByContributorId: actor.contributorId,
      },
      select: { id: true, displayName: true },
    })
    out.push({ id: created.id, displayName: created.displayName, role: author.role })
  }

  return Object.assign(out, {
    contributorName: contributor.displayName,
    denominationName: contributor.denomination.name,
  })
}

/** "Marshall Keeble" -> "Keeble, Marshall". Leaves one-word names alone. */
export function sortNameFor(displayName: string): string {
  const parts = displayName.trim().split(/\s+/)
  if (parts.length < 2) return displayName.trim()
  const last = parts[parts.length - 1]
  return `${last}, ${parts.slice(0, -1).join(' ')}`
}

/** Category slugs to ids, within this denomination only. Unknown ones drop. */
async function resolveCategories(denominationId: string, slugs: string[]): Promise<string[]> {
  const wanted = Array.from(new Set(slugs.map((s) => s.trim().toLowerCase()).filter(Boolean)))
  if (wanted.length === 0) return []
  const rows = await prisma.knowledgeCategory.findMany({
    where: { denominationId, active: true, slug: { in: wanted } },
    select: { id: true },
  })
  return rows.map((r) => r.id)
}
