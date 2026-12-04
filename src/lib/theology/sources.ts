/**
 * Getting material into the comparison corpus.
 *
 * Three things happen here, and each one is a decision somebody has to make
 * on purpose:
 *
 *   ensureChurchOrganisation  a church gets exactly one organisation row, so
 *                             "compare across organisations" is one query
 *                             shape and a congregation cannot fork into two.
 *   publishSermon             a church's own sermon becomes comparable
 *                             material, at a visibility it chooses, with a
 *                             rights attestation.
 *   registerSource            an institutional work -- a lecture, a debate, a
 *                             journal article -- is added with its passages.
 *
 * The rights rule
 * ===============
 * Sermon ingestion already takes an attestation that the church holds the
 * rights to hold and search a sermon. Publishing it where ANOTHER
 * congregation's preacher will read it is a different permission, and it is
 * not implied by the first. So publishing past the tenant takes a fresh
 * attestation, refused here with a reason the uploader can act on and refused
 * again by a CHECK constraint in the migration. Two layers because this is the
 * failure that gets a platform a letter from a publisher.
 *
 * Nothing in this file widens anything by default. A sermon that nobody
 * publishes stays exactly as private as it was before this feature existed.
 */
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import type { VisibilityBand } from '@/lib/theology/visibility'

/** Raised for a caller error the caller can fix. Carries its HTTP status. */
export class SourceRejectedError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'SourceRejectedError'
    this.status = status
  }
}

/** The bands that take material outside the owning tenant. */
export const BANDS_REQUIRING_ATTESTATION: readonly VisibilityBand[] = ['SHARED_RESEARCH', 'PUBLIC']

export function requiresRightsAttestation(visibility: VisibilityBand): boolean {
  return BANDS_REQUIRING_ATTESTATION.includes(visibility)
}

/** A slug that is stable, readable in a URL, and not somebody's typing. */
export function slugify(input: string, suffix?: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
  return suffix ? `${base || 'source'}-${suffix}` : base || 'source'
}

/**
 * The organisation row for a church, created on first use.
 *
 * Idempotent by the unique index on churchId rather than by a read-then-write:
 * two admins publishing at once would both read "no organisation" and both
 * insert. Upsert makes the second a no-op.
 */
export async function ensureChurchOrganisation(input: {
  churchId: string
  traditionId?: string | null
  tx?: Prisma.TransactionClient
}): Promise<{ id: string }> {
  const db = input.tx ?? prisma
  const church = await db.church.findUnique({
    where: { id: input.churchId },
    select: { id: true, name: true, slug: true, city: true, region: true, country: true },
  })
  if (!church) throw new SourceRejectedError('That church does not exist.', 404)

  return db.sourceOrganisation.upsert({
    where: { churchId: church.id },
    create: {
      // Namespaced so a congregation called "Central" cannot collide with a
      // college of the same name.
      slug: slugify(church.name, `church-${church.slug}`).slice(0, 100),
      name: church.name,
      kind: 'CONGREGATION',
      churchId: church.id,
      traditionId: input.traditionId ?? null,
      city: church.city,
      region: church.region,
      country: church.country,
    },
    // A tradition is only ever filled in, never cleared by a later publish
    // that did not name one: forgetting to pass it should not silently
    // unlabel a congregation.
    update: input.traditionId ? { traditionId: input.traditionId } : {},
    select: { id: true },
  })
}

export interface PublishSermonInput {
  churchId: string
  sermonId: string
  visibility: VisibilityBand
  /** Required for SHARED_RESEARCH and PUBLIC. The user id, not a subject. */
  rightsAttestedByUserId?: string | null
  traditionId?: string | null
  authorRole?: string | null
  licenseNote?: string | null
  sourceUrl?: string | null
}

/**
 * Makes one of a church's own sermons comparable material.
 *
 * The text is NOT copied. theological_sources.sermonId points at the sermon
 * and retrieval reads document_chunks, so the existing takedown path keeps
 * working untouched and there is no second copy for a takedown to miss.
 *
 * Only a READY sermon may be published: a half-embedded one would be visible
 * as a source and return nothing, and a taken-down one must stay unreachable.
 */
export async function publishSermon(input: PublishSermonInput): Promise<{ sourceId: string }> {
  if (input.visibility === 'PRIVATE') {
    throw new SourceRejectedError(
      'PRIVATE is not a publishable visibility. Leave the sermon unpublished instead.'
    )
  }
  if (requiresRightsAttestation(input.visibility) && !input.rightsAttestedByUserId) {
    throw new SourceRejectedError(
      'Sharing a sermon outside your church needs a rights confirmation from a named administrator.'
    )
  }

  // knowledgeDocument, because the sermons table was renamed: a sermon is a
  // document whose kind is SERMON. The kind is part of the lookup rather than
  // a later check, because this table now also holds books and papers, and
  // publishing one of those down a path that demands a preacher and labels the
  // result SERMON would attribute a book to somebody who preached nothing.
  const sermon = await prisma.knowledgeDocument.findFirst({
    where: { id: input.sermonId, churchId: input.churchId, kind: 'SERMON' },
    select: { id: true, title: true, author: true, publishedOn: true, status: true, takedownAt: true },
  })
  if (!sermon) throw new SourceRejectedError('That sermon does not belong to this church.', 404)
  if (sermon.takedownAt) {
    throw new SourceRejectedError('That sermon has been taken down and cannot be published.', 409)
  }
  if (sermon.status !== 'READY') {
    throw new SourceRejectedError(
      'That sermon is still being processed. Publish it once it is ready.',
      409
    )
  }
  // Requirement 4 of the brief rests on an author's name. A sermon with no
  // preacher recorded cannot be attributed, and an unattributable source in a
  // comparison is the thing this feature exists to replace.
  const preacher = sermon.author?.trim() ?? ''
  if (!preacher) {
    throw new SourceRejectedError(
      'Record who preached this sermon before publishing it: a comparison brief has to be able to say who holds a position.'
    )
  }

  const attestedAt = requiresRightsAttestation(input.visibility) ? new Date() : null

  return prisma.$transaction(async (tx) => {
    const organisation = await ensureChurchOrganisation({
      churchId: input.churchId,
      traditionId: input.traditionId,
      tx,
    })

    const source = await tx.theologicalSource.upsert({
      where: { sermonId: sermon.id },
      create: {
        organisationId: organisation.id,
        churchId: input.churchId,
        traditionId: input.traditionId ?? null,
        sermonId: sermon.id,
        kind: 'SERMON',
        // READY immediately: its passages are the sermon's chunks, which are
        // already embedded, so there is no indexing left to wait for.
        status: 'READY',
        visibility: input.visibility,
        title: sermon.title,
        author: preacher,
        authorRole: input.authorRole ?? null,
        publishedOn: sermon.publishedOn,
        sourceUrl: input.sourceUrl ?? null,
        licenseNote: input.licenseNote ?? null,
        rightsAttestedByUserId: attestedAt ? input.rightsAttestedByUserId : null,
        rightsAttestedAt: attestedAt,
      },
      update: {
        visibility: input.visibility,
        traditionId: input.traditionId ?? undefined,
        authorRole: input.authorRole ?? undefined,
        sourceUrl: input.sourceUrl ?? undefined,
        licenseNote: input.licenseNote ?? undefined,
        // Re-attested on every widening, so the row evidences the CURRENT
        // permission rather than the first one anybody ever gave.
        ...(attestedAt
          ? { rightsAttestedByUserId: input.rightsAttestedByUserId, rightsAttestedAt: attestedAt }
          : { rightsAttestedByUserId: null, rightsAttestedAt: null }),
        // Re-publishing revives a withdrawn source. Both columns together,
        // because the CHECK constraint holds them to being both set or neither.
        withdrawnAt: null,
        withdrawnReason: null,
        status: 'READY',
      },
      select: { id: true },
    })

    return { sourceId: source.id }
  })
}

export interface RegisterSourceInput {
  organisationId: string
  /** Null for a source no platform tenant owns, e.g. a journal article. */
  churchId?: string | null
  traditionId?: string | null
  kind: 'LECTURE' | 'DEBATE' | 'CLASS' | 'BOOK' | 'ARTICLE' | 'COMMENTARY' | 'PERIODICAL' | 'POSITION_PAPER'
  title: string
  author: string
  authorRole?: string | null
  publishedOn?: Date | null
  sourceUrl?: string | null
  licenseNote?: string | null
  visibility: VisibilityBand
  rightsAttestedByUserId?: string | null
}

/**
 * Registers an institutional work. Its passages are added separately, by the
 * indexing path, which is why it starts DRAFT: a source with no embedded
 * passages must not be rankable, and status is what keeps it out of retrieval.
 *
 * Note the interaction the migration's CHECK constraints create, stated here
 * so nobody debugs it twice: a source with no owning church MUST be
 * SHARED_RESEARCH or PUBLIC, and those bands require a rights attestation. So
 * whoever adds a journal article attests the rights when they add it, not
 * later. That is the right order anyway -- the question "may we hold this?"
 * should be answered before the text is stored, not after.
 */
export async function registerSource(input: RegisterSourceInput): Promise<{ sourceId: string }> {
  const title = input.title.trim()
  const author = input.author.trim()
  if (!title || title.length > 300) {
    throw new SourceRejectedError('A title of up to 300 characters is required.')
  }
  if (!author || author.length > 200) {
    throw new SourceRejectedError(
      'An author or speaker is required: a brief has to be able to say who holds a position.'
    )
  }
  if (input.visibility === 'PRIVATE' && !input.churchId) {
    throw new SourceRejectedError('A PRIVATE source needs an owning church to be private to.')
  }
  if (!input.churchId && !requiresRightsAttestation(input.visibility)) {
    throw new SourceRejectedError(
      'A source with no owning church must be shared for research or public; otherwise nobody can reach it.'
    )
  }
  if (requiresRightsAttestation(input.visibility) && !input.rightsAttestedByUserId) {
    throw new SourceRejectedError(
      'Publishing a source for research needs a rights confirmation from a named administrator.'
    )
  }

  const organisation = await prisma.sourceOrganisation.findUnique({
    where: { id: input.organisationId },
    select: { id: true, churchId: true },
  })
  if (!organisation) throw new SourceRejectedError('That organisation does not exist.', 404)
  // A church may not file its material under another congregation's
  // organisation. Checked rather than trusted: organisationId arrives in a
  // request body.
  if (input.churchId && organisation.churchId && organisation.churchId !== input.churchId) {
    throw new SourceRejectedError('That organisation belongs to another church.', 403)
  }

  const source = await prisma.theologicalSource.create({
    data: {
      organisationId: organisation.id,
      churchId: input.churchId ?? null,
      traditionId: input.traditionId ?? null,
      kind: input.kind,
      status: 'DRAFT',
      visibility: input.visibility,
      title,
      author,
      authorRole: input.authorRole?.trim() || null,
      publishedOn: input.publishedOn ?? null,
      sourceUrl: input.sourceUrl?.trim() || null,
      licenseNote: input.licenseNote?.trim() || null,
      rightsAttestedByUserId: requiresRightsAttestation(input.visibility)
        ? input.rightsAttestedByUserId
        : null,
      rightsAttestedAt: requiresRightsAttestation(input.visibility) ? new Date() : null,
    },
    select: { id: true },
  })

  return { sourceId: source.id }
}

/**
 * Narrows or widens a source already in the corpus.
 *
 * The passages follow, in the same transaction, by the trigger the migration
 * installs. That is deliberate: a church narrowing a source from
 * SHARED_RESEARCH to TENANT expects it to stop being rankable for everyone
 * else immediately, and leaving the denormalised columns behind would keep it
 * rankable until something happened to rewrite them.
 */
export async function setSourceVisibility(input: {
  sourceId: string
  churchId: string
  visibility: VisibilityBand
  rightsAttestedByUserId?: string | null
}): Promise<void> {
  const source = await prisma.theologicalSource.findFirst({
    where: { id: input.sourceId, churchId: input.churchId },
    select: { id: true },
  })
  if (!source) throw new SourceRejectedError('That source does not belong to this church.', 404)

  if (requiresRightsAttestation(input.visibility) && !input.rightsAttestedByUserId) {
    throw new SourceRejectedError(
      'Sharing a source outside your church needs a rights confirmation from a named administrator.'
    )
  }

  await prisma.theologicalSource.update({
    where: { id: source.id },
    data: {
      visibility: input.visibility,
      ...(requiresRightsAttestation(input.visibility)
        ? { rightsAttestedByUserId: input.rightsAttestedByUserId, rightsAttestedAt: new Date() }
        : { rightsAttestedByUserId: null, rightsAttestedAt: null }),
    },
  })
}

/**
 * Withdraws a source from the corpus.
 *
 * Tombstone semantics, matching sermon takedown: the row and its reason
 * survive, the passages do not. Hiding a source while its passages remained
 * indexed would leave the expression in the database and reachable by a
 * retrieval that forgot one clause.
 *
 * A sermon-backed source has no passages of its own, so nothing is deleted for
 * one -- the sermon's own takedown path owns its chunks. Marking it withdrawn
 * is what removes it from retrieval, because every query requires
 * withdrawnAt IS NULL.
 */
export async function withdrawSource(input: {
  sourceId: string
  churchId: string
  reason: string
}): Promise<void> {
  const reason = input.reason.trim()
  if (!reason) throw new SourceRejectedError('Say why the source is being withdrawn.')

  const source = await prisma.theologicalSource.findFirst({
    where: { id: input.sourceId, churchId: input.churchId },
    select: { id: true },
  })
  if (!source) throw new SourceRejectedError('That source does not belong to this church.', 404)

  await prisma.$transaction([
    prisma.sourcePassage.deleteMany({ where: { sourceId: source.id } }),
    prisma.theologicalSource.update({
      where: { id: source.id },
      data: {
        status: 'WITHDRAWN',
        withdrawnAt: new Date(),
        withdrawnReason: reason.slice(0, 500),
      },
    }),
  ])
}

/**
 * Unpublishes every source backed by a sermon that has just been taken down.
 *
 * Called from the sermon takedown path. Without it, a taken-down sermon's
 * source row would survive as a READY source whose passages had vanished --
 * harmless to retrieval, which also checks the sermon's own status, but a lie
 * in the church's own source list and a trap for the next query written
 * against this table.
 */
export async function withdrawSourcesForSermon(input: {
  sermonId: string
  reason: string
}): Promise<number> {
  const reason = input.reason.trim() || 'The underlying sermon was taken down.'
  const result = await prisma.theologicalSource.updateMany({
    where: { sermonId: input.sermonId, withdrawnAt: null },
    data: {
      status: 'WITHDRAWN',
      withdrawnAt: new Date(),
      withdrawnReason: reason.slice(0, 500),
    },
  })
  return result.count
}
