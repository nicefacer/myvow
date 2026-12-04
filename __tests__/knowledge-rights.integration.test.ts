/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * Rights and review, as the database enforces them.
 *
 * Two independent gates gard indexing: the uploader's grant permits AI
 * processing and is live, and an administrator has approved the document.
 * Both are enforced by a trigger on the chunk table rather than at a write
 * path, for the reason the owner-derivation trigger exists -- the app is not
 * the only writer. azure_functions/sermon_ingestion inserts passages directly
 * with its own role, and a rule living in TypeScript would not apply to it.
 *
 * So these tests write through raw SQL, the way that Function does, rather
 * than through Prisma, which the app controls.
 *
 * The failure worth the most here is the quiet one: a grant that expires
 * while its passages stay searchable. The gate would be enforced for new
 * passages and ignored for every one already written, and nothing would say
 * so.
 *
 * Runs against myvow_test.
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const owner = require('@/lib/knowledge/owner')
const rights = require('@/lib/knowledge/rights')
const review = require('@/lib/knowledge/submission-review')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** A blob port that records what it was asked to delete. */
function fakeBlob() {
  const deleted: string[] = []
  return {
    deleted,
    port: {
      deleteObject: async (key: string) => {
        deleted.push(key)
      },
    },
  }
}

async function makeDocument(
  opts: {
    review?: string
    reviewNote?: string
    grant?: Record<string, unknown> | null
  } = {}
): Promise<{ documentId: string; ownerId: string; churchId: string }> {
  const church = await prisma.church.create({
    data: { name: `Lib ${suffix()}`, slug: `lib-${suffix()}` },
    select: { id: true },
  })
  const ownerId = await owner.ownerForChurch(church.id)
  const doc = await prisma.knowledgeDocument.create({
    data: {
      churchId: church.id,
      ownerId,
      title: `Doc ${suffix()}`,
      sourceType: 'TEXT',
      status: 'READY',
      reviewStatus: opts.review ?? 'APPROVED',
      reviewNote: opts.reviewNote ?? null,
    },
    select: { id: true },
  })
  if (opts.grant !== null) {
    await prisma.documentRightsGrant.create({
      data: {
        documentId: doc.id,
        grantedByUserId: 'usr_test',
        termsText: 'terms',
        termsSha256: 'a'.repeat(64),
        termsVersion: rights.RIGHTS_TERMS_VERSION,
        aiProcessingPermitted: true,
        ...(opts.grant ?? {}),
      },
    })
  }
  return { documentId: doc.id, ownerId, churchId: church.id }
}

/** Inserts a passage the way the Azure Function does: raw SQL, no Prisma. */
async function indexPassage(documentId: string, churchId: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "document_chunks" ("id", "documentId", "churchId", "ordinal", "content")
     VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 0, 'a passage')`,
    documentId,
    churchId
  )
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the terms an uploader accepts', () => {
  it('names the registered company, not a literal', () => {
    const terms = rights.buildRightsTerms({ uploaderName: 'Grace Church', kind: 'CHURCH' })
    expect(terms).toContain('MyVow Global Tech Corporation')
  })

  // The requirement, in the words it was asked for: responsibility sits with
  // the uploader whether or not a reviewer later approves the material.
  it('REGRESSION: places copyright responsibility on the uploader, approved or not', () => {
    // Checked for all three kinds, and matched on the substance rather than
    // the conjugation: an individual "accept"s where a church "accepts", and
    // the requirement is that each of them is told they carry the claim --
    // not that the sentence is spelled one particular way.
    for (const kind of ['CHURCH', 'INSTITUTION', 'INDIVIDUAL'] as const) {
      const terms = rights.buildRightsTerms({ uploaderName: 'A Party', kind })
      expect(terms).toMatch(/accepts? responsibility for any copyright claim/)
      expect(terms).toContain('whether or not that material is later approved')
      expect(terms).toContain('indemnify')
    }
  })

  // Nobody can tell from a PDF whether it was lawfully obtained, so the terms
  // must not let approval read as a transfer of responsibility.
  it('REGRESSION: says plainly that approval transfers nothing', () => {
    const terms = rights.buildRightsTerms({ uploaderName: 'Westfield', kind: 'INSTITUTION' })
    expect(terms).toContain('does not verify ownership')
    expect(terms).toContain('does not transfer responsibility')
  })

  it('addresses each kind of uploader in its own words', () => {
    expect(rights.buildRightsTerms({ uploaderName: 'x', kind: 'CHURCH' })).toContain('The church named above')
    expect(rights.buildRightsTerms({ uploaderName: 'x', kind: 'INSTITUTION' })).toContain('The institution named above')
    expect(rights.buildRightsTerms({ uploaderName: 'x', kind: 'INDIVIDUAL' })).toContain('You confirm holding')
  })

  // Version 2 told every individual "You confirms ... material it uploads".
  // Addressing a person as "you" and then conjugating for "it" is the mistake
  // a second noun invites, so this checks the pairing for each kind rather
  // than one phrase: a subject and a verb that disagree fail here, whichever
  // sentence they are put in.
  it('REGRESSION: conjugates for the uploader it is addressing', () => {
    const singular = ['confirms', 'accepts', 'uploads']
    const plural = ['confirm', 'accept', 'upload']

    const you = rights.buildRightsTerms({ uploaderName: 'x', kind: 'INDIVIDUAL' })
    for (const verb of singular) expect(you).not.toMatch(new RegExp(`\\b(You|you) ${verb}\\b`))
    for (const verb of plural) expect(you).toMatch(new RegExp(`\\b(You|you) ${verb}\\b`))
    // A person is never "it".
    expect(you).not.toMatch(/\bit (uploads|holds)\b/)

    for (const kind of ['CHURCH', 'INSTITUTION'] as const) {
      const org = rights.buildRightsTerms({ uploaderName: 'x', kind })
      for (const verb of plural) expect(org).not.toMatch(new RegExp(`\\bit ${verb}\\b`))
      expect(org).toMatch(/\bit uploads\b/)
      expect(org).not.toMatch(/\b(You|you)\b/)
    }
  })

  it('refuses an unticked box and tampered terms', () => {
    const terms = rights.buildRightsTerms({ uploaderName: 'x', kind: 'CHURCH' })
    expect(
      rights.validateRightsAcceptance({ termsText: terms, termsSha256: 'x', acknowledged: false }).status
    ).toBe('REJECTED')
    expect(
      rights.validateRightsAcceptance({ termsText: terms, termsSha256: 'wrong', acknowledged: true })
        .status
    ).toBe('REJECTED')
  })
})

describe('nothing is indexed without both gates', () => {
  it('indexes an approved document with a live grant', async () => {
    const { documentId, churchId } = await makeDocument()
    await indexPassage(documentId, churchId)
    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(1)
  })

  it('REGRESSION: refuses a document awaiting review', async () => {
    const { documentId, churchId } = await makeDocument({ review: 'PENDING_REVIEW' })
    await expect(indexPassage(documentId, churchId)).rejects.toThrow(/PENDING_REVIEW and may not be indexed/)
    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(0)
  })

  it('REGRESSION: refuses a rejected document', async () => {
    // The reason travels WITH the rejection, not after it: the constraint
    // refuses a reasonless rejection at the insert, which is the whole point
    // of it -- there is no window in which a document is rejected and nobody
    // can say why.
    const { documentId, churchId } = await makeDocument({
      review: 'REJECTED',
      reviewNote: "Not this library's material.",
    })
    await expect(indexPassage(documentId, churchId)).rejects.toThrow(/REJECTED and may not be indexed/)
  })

  it('REGRESSION: refuses a document with no grant at all', async () => {
    const { documentId, churchId } = await makeDocument({ grant: null })
    await expect(indexPassage(documentId, churchId)).rejects.toThrow(/has no rights grant/)
  })

  // Storing and indexing are different acts, and the uploader is asked about
  // them separately.
  it('REGRESSION: refuses a grant that does not permit AI processing', async () => {
    const { documentId, churchId } = await makeDocument({ grant: { aiProcessingPermitted: false } })
    await expect(indexPassage(documentId, churchId)).rejects.toThrow(/does not permit AI processing/)
  })

  it('REGRESSION: refuses a withdrawn grant', async () => {
    const { documentId, churchId } = await makeDocument({ grant: { withdrawnAt: new Date() } })
    await expect(indexPassage(documentId, churchId)).rejects.toThrow(/was withdrawn/)
  })

  it('REGRESSION: refuses an expired grant', async () => {
    const { documentId, churchId } = await makeDocument({
      grant: { expiresAt: new Date(Date.now() - 1000) },
    })
    await expect(indexPassage(documentId, churchId)).rejects.toThrow(/expired/)
  })

  it('allows a grant whose expiry is still ahead', async () => {
    const { documentId, churchId } = await makeDocument({
      grant: { expiresAt: new Date(Date.now() + 86_400_000) },
    })
    await indexPassage(documentId, churchId)
    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(1)
  })
})

describe('withdrawal removes what was derived', () => {
  it('REGRESSION: purges passages and keeps the grant as evidence', async () => {
    const { documentId, churchId } = await makeDocument()
    await indexPassage(documentId, churchId)
    const blob = fakeBlob()

    await review.withdrawRightsGrant({
      documentId,
      reason: 'The author asked.',
      requester: 'rights holder',
      blob: blob.port,
    })

    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(0)
    const doc = await prisma.knowledgeDocument.findUnique({ where: { id: documentId } })
    expect(doc.status).toBe('TAKEN_DOWN')
    expect(doc.takedownReason).toBe('The author asked.')

    // The grant survives a withdrawal, as the attestation survives a
    // takedown: it is the evidence of who authorised what, which is what is
    // needed AFTER a removal.
    const grant = await prisma.documentRightsGrant.findUnique({ where: { documentId } })
    expect(grant).not.toBeNull()
    expect(grant.withdrawnAt).not.toBeNull()
    expect(grant.withdrawnReason).toBe('The author asked.')
  })
})

describe('the sweep catches what nobody fires an event for', () => {
  // Expiry is a date passing. Without the sweep a grant would lapse and its
  // passages would stay searchable until somebody noticed.
  it('REGRESSION: purges a document whose grant expired while indexed', async () => {
    const { documentId, churchId } = await makeDocument({
      grant: { expiresAt: new Date(Date.now() + 60_000) },
    })
    await indexPassage(documentId, churchId)
    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(1)

    // Time passes.
    await prisma.documentRightsGrant.update({
      where: { documentId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })

    const blob = fakeBlob()
    const result = await review.sweepLapsedGrants({ blob: blob.port })

    expect(result.purged).toBeGreaterThan(0)
    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(0)
  })

  it('leaves a live grant alone', async () => {
    const { documentId, churchId } = await makeDocument({
      grant: { expiresAt: new Date(Date.now() + 86_400_000) },
    })
    await indexPassage(documentId, churchId)

    await review.sweepLapsedGrants({ blob: fakeBlob().port })

    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(1)
  })
})

describe('the review queue', () => {
  it('shows a reviewer the terms the uploader accepted', async () => {
    const { documentId, ownerId } = await makeDocument({ review: 'PENDING_REVIEW' })
    const queue = await review.pendingReviewQueue({ ownerId })

    const row = queue.find((d: { id: string }) => d.id === documentId)
    expect(row).toBeDefined()
    expect(row.rightsGrant.termsVersion).toBe(rights.RIGHTS_TERMS_VERSION)
    expect(row.rightsGrant.agreedAt).toBeInstanceOf(Date)
  })

  it('records an approval and lets indexing proceed', async () => {
    const { documentId, churchId } = await makeDocument({ review: 'PENDING_REVIEW' })
    await expect(indexPassage(documentId, churchId)).rejects.toThrow()

    await review.recordReviewDecision({
      documentId,
      decision: 'APPROVED',
      reviewerUserId: 'usr_reviewer',
    })

    await indexPassage(documentId, churchId)
    expect(await prisma.documentChunk.count({ where: { documentId } })).toBe(1)
  })

  // Telling an uploader no without saying why is the only part of review that
  // teaches anybody anything.
  it('REGRESSION: refuses a rejection with no reason', async () => {
    const { documentId } = await makeDocument({ review: 'PENDING_REVIEW' })
    await expect(
      review.recordReviewDecision({
        documentId,
        decision: 'REJECTED',
        reviewerUserId: 'usr_reviewer',
        note: '   ',
      })
    ).rejects.toThrow(/needs a reason/)
  })

  it('REGRESSION: the database refuses a reasonless rejection too', async () => {
    const { documentId } = await makeDocument({ review: 'PENDING_REVIEW' })
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "knowledge_documents" SET "reviewStatus" = 'REJECTED' WHERE "id" = $1::uuid`,
        documentId
      )
    ).rejects.toThrow(/rejection_has_reason/)
  })

  it('leaves a queue empty once everything is decided', async () => {
    const { ownerId } = await makeDocument({ review: 'APPROVED' })
    expect(await review.pendingReviewQueue({ ownerId })).toEqual([])
  })
})

describe('waiting for a reviewer is not a failure', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const jobs = require('@/lib/sermons/jobs')
  /* eslint-enable @typescript-eslint/no-var-requires */

  // The indexing trigger would refuse every chunk, the job would spend its
  // three attempts, and the document would be marked FAILED -- telling a
  // church its sermon broke when the truth is that nobody has looked at it
  // yet. The job defers instead.
  it('REGRESSION: an embed job on an unreviewed document requeues rather than failing', async () => {
    const { documentId } = await makeDocument({ review: 'PENDING_REVIEW' })
    await prisma.knowledgeDocument.update({
      where: { id: documentId },
      data: { encryptedTranscript: Buffer.from('not read on this path'), keyVersion: 1 },
    })
    const job = await prisma.sermonJob.create({
      data: { sermonId: documentId, kind: 'EMBED', status: 'RUNNING', attempts: 1 },
    })

    const embedShouldNotRun = {
      embed: async () => {
        throw new Error('the provider must not be called while a document waits for review')
      },
      transcribe: async () => {
        throw new Error('not used')
      },
    }
    await jobs.runJob(
      { ...job, sermonId: documentId },
      { ai: embedShouldNotRun, blob: { deleteObject: async () => undefined } }
    )

    const after = await prisma.sermonJob.findUnique({ where: { id: job.id } })
    expect(after.status).toBe('QUEUED')
    expect(after.lastError).toBe('Waiting for review.')
    // Not retried immediately: a queue of unreviewed documents must not spin.
    expect(after.runAfter.getTime()).toBeGreaterThan(Date.now())

    const doc = await prisma.knowledgeDocument.findUnique({ where: { id: documentId } })
    expect(doc.status).not.toBe('FAILED')
  })
})

describe('who waits for a reviewer', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const ingest = require('@/lib/sermons/ingest')
  const { hashTerms } = require('@/lib/pricing/rosca')
  const { buildSermonAttestationTerms } = require('@/lib/sermons/attestation')
  /* eslint-enable @typescript-eslint/no-var-requires */

  // A congregation uploading its own preaching is the one path where the
  // uploader IS the rights holder: their pulpit, their preacher, and under
  // the per-library boundary it never leaves the congregation that heard it.
  // Queueing it would put an administrator between a church and its own
  // sermons every week.
  it('REGRESSION: a church sermon is approved on arrival and indexes with no reviewer', async () => {
    const church = await prisma.church.create({
      data: { name: `Grace ${suffix()}`, slug: `g-${suffix()}` },
      select: { id: true, name: true },
    })
    const termsText = buildSermonAttestationTerms({ churchName: church.name })

    const { sermonId } = await ingest.createSermon({
      churchId: church.id,
      attestedByUserId: 'usr_admin',
      title: 'On patience',
      sourceType: 'TEXT',
      transcript: 'Grace and peace. '.repeat(50),
      attestation: { termsText, termsHash: hashTerms(termsText), acknowledged: true },
      ipAddress: '127.0.0.1',
      userAgent: 'jest',
    })

    const doc = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(doc.reviewStatus).toBe('APPROVED')

    // And the gate lets it through without anybody deciding anything.
    await indexPassage(sermonId, church.id)
    expect(await prisma.documentChunk.count({ where: { documentId: sermonId } })).toBe(1)
  })

  it('REGRESSION: an institution or individual library waits', () => {
    expect(review.initialReviewStatus('CHURCH')).toBe('APPROVED')
    expect(review.initialReviewStatus('INSTITUTION')).toBe('PENDING_REVIEW')
    expect(review.initialReviewStatus('INDIVIDUAL')).toBe('PENDING_REVIEW')
  })

  // Auto-approval is about who reviews, not about who is responsible. The
  // terms say so, and they say it for every uploader.
  it('does not soften the copyright responsibility for a church', () => {
    const terms = rights.buildRightsTerms({ uploaderName: 'Grace Church', kind: 'CHURCH' })
    expect(terms).toContain('accepts responsibility for any copyright claim')
    expect(terms).toContain('whether or not that material is later approved')
  })
})
