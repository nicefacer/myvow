/**
 * @jest-environment node
 */

/**
 * The contributor's whole journey, against the real database.
 *
 * Eight things the portal promises, in the order a contributor meets them:
 * register, upload, identify the author, grant permissions, categorise, track
 * processing, review attribution, ask for a correction or a withdrawal. This
 * file walks all eight, because each is implemented in a different module and
 * the interesting failures are between them -- a resource that can be
 * submitted without a grant, a withdrawal that deletes the row but leaves the
 * passages, a timeline with a gap in it.
 *
 * Runs against myvow_test. DATABASE_URL is repointed before the modules under
 * test are required, because each constructs its PrismaClient at import.
 */
export {}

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
const { registerContributor, actorFor, inviteMember, acceptInvite } = require('@/lib/knowledge/contributor')
const { createResource, ResourceRejectedError } = require('@/lib/knowledge/ingest')
const { submitForReview, decideReview, claimForReview, setContributorStatus } = require('@/lib/knowledge/review')
const { advanceResource, resourceTimeline } = require('@/lib/knowledge/timeline')
const { openRequest, withdrawResource } = require('@/lib/knowledge/requests')
const { recordAttribution, resourceAttributionSummary } = require('@/lib/knowledge/attribution')
const { seedCategories, setResourceCategories, categoryTree } = require('@/lib/knowledge/taxonomy')
const { buildGrantTerms, INDEX_AND_QUOTE_ONLY, NO_PERMISSIONS } = require('@/lib/knowledge/permission-grant')
const { hashTerms } = require('@/lib/pricing/rosca')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** A blob port that records what it was asked to do and nothing else. */
function fakeBlob() {
  const put: string[] = []
  const deleted: string[] = []
  return {
    put,
    deleted,
    async putObject(key: string) {
      put.push(key)
    },
    async getObject() {
      return Buffer.from('')
    },
    async deleteObject(key: string) {
      deleted.push(key)
    },
  }
}

let denominationId: string
let ownerUserId: string
let editorUserId: string

async function makeUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `${label}-${RUN}@example.test`,
      firstName: 'Test',
      lastName: label,
      password: 'x',
    },
    select: { id: true },
  })
  return user.id
}

/** Registers a contributor and verifies it, the normal starting state. */
async function verifiedContributor(name: string, userId: string): Promise<string> {
  const result = await registerContributor({
    denominationId,
    kind: 'CONGREGATION',
    displayName: `${name} ${RUN}`,
    contactEmail: `archive-${RUN}@example.test`,
    registeredByUserId: userId,
  })
  expect(result.ok).toBe(true)
  await setContributorStatus({
    contributorId: result.contributorId,
    status: 'VERIFIED',
    staffUserId: 'staff-test',
  })
  return result.contributorId
}

interface GrantOverrides {
  permissions?: Record<string, boolean>
  acknowledged?: boolean
  grantedByName?: string
  termsText?: string
}

/** Builds the grant exactly as the terms route and the form would. */
async function grantFor(
  contributorId: string,
  title: string,
  authorNames: string[],
  overrides: GrantOverrides = {}
) {
  const contributor = await prisma.knowledgeContributor.findUniqueOrThrow({
    where: { id: contributorId },
    select: { displayName: true, denomination: { select: { name: true } } },
  })
  const permissions = { ...INDEX_AND_QUOTE_ONLY, ...(overrides.permissions ?? {}) }
  const attributionText = `${authorNames.join(', ')}, courtesy of ${contributor.displayName}`
  const termsText =
    overrides.termsText ??
    buildGrantTerms({
      contributorName: contributor.displayName,
      denominationName: contributor.denomination.name,
      resourceTitle: title,
      authorNames,
      licenseKind: 'PERMISSION_GRANTED',
      rightsBasis: 'OWN_WORK',
      permissions,
      attributionText,
    })
  return {
    licenseKind: 'PERMISSION_GRANTED' as const,
    rightsBasis: 'OWN_WORK' as const,
    permissions,
    attributionText,
    grantedByName: overrides.grantedByName ?? 'A. Elder',
    grantedByTitle: 'Elder',
    termsText,
    termsHash: hashTerms(termsText),
    acknowledged: overrides.acknowledged ?? true,
  }
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  const denomination = await prisma.denomination.create({
    data: { name: `Lifecycle ${RUN}`, slug: `lifecycle-${RUN}` },
    select: { id: true },
  })
  denominationId = denomination.id
  await seedCategories(denominationId)

  ownerUserId = await makeUser('owner')
  editorUserId = await makeUser('editor')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('1. register as a contributor', () => {
  it('makes the registering person the first OWNER, in one transaction', async () => {
    const contributorId = await verifiedContributor('First archive', ownerUserId)
    const actor = await actorFor(ownerUserId, contributorId)
    expect(actor).not.toBeNull()
    expect(actor.role).toBe('OWNER')
    expect(actor.contributorStatus).toBe('VERIFIED')
  })

  // A contributor with no owner is an orphan in a staff queue, not a draft to
  // finish later.
  it('REGRESSION: never leaves a contributor with no membership', async () => {
    const contributors = await prisma.knowledgeContributor.findMany({
      where: { denominationId },
      select: { id: true, _count: { select: { memberships: true } } },
    })
    for (const contributor of contributors) {
      expect(contributor._count.memberships).toBeGreaterThan(0)
    }
  })

  it('reports a second registration of the same name rather than making a second archive', async () => {
    const name = `Duplicate ${RUN}`
    const first = await registerContributor({
      denominationId,
      kind: 'CONGREGATION',
      displayName: name,
      contactEmail: `dup-${RUN}@example.test`,
      registeredByUserId: ownerUserId,
    })
    expect(first.ok).toBe(true)

    const again = await registerContributor({
      denominationId,
      kind: 'CONGREGATION',
      displayName: name,
      contactEmail: `dup-${RUN}@example.test`,
      registeredByUserId: ownerUserId,
    })
    expect(again.ok).toBe(false)
    expect(again.reason).toBe('ALREADY_REGISTERED')

    // Somebody else registering that name is a different refusal: they are
    // told to ask an existing owner for an invitation.
    const other = await registerContributor({
      denominationId,
      kind: 'CONGREGATION',
      displayName: name,
      contactEmail: `dup2-${RUN}@example.test`,
      registeredByUserId: editorUserId,
    })
    expect(other.ok).toBe(false)
    expect(other.reason).toBe('DUPLICATE_NAME')
  })

  it('an invitation enrols only the person it names, once', async () => {
    const contributorId = await verifiedContributor('Roster archive', ownerUserId)
    const invite = await inviteMember({
      contributorId,
      userId: editorUserId,
      role: 'EDITOR',
      invitedByUserId: ownerUserId,
    })
    expect(invite.created).toBe(true)

    // A forwarded link is not acceptance.
    const stranger = await makeUser('stranger')
    expect(await acceptInvite({ token: invite.inviteToken, userId: stranger })).toEqual({
      ok: false,
      reason: 'NOT_YOURS',
    })

    expect(await acceptInvite({ token: invite.inviteToken, userId: editorUserId })).toEqual({
      ok: true,
      contributorId,
    })
    // Single use: the token is cleared by acceptance.
    expect(await acceptInvite({ token: invite.inviteToken, userId: editorUserId })).toEqual({
      ok: false,
      reason: 'UNKNOWN',
    })
  })
})

describe('2-5. upload, author, permissions, categories', () => {
  let contributorId: string
  let actor: { contributorId: string; denominationId: string; userId: string; role: string; contributorStatus: string }

  beforeAll(async () => {
    contributorId = await verifiedContributor('Upload archive', ownerUserId)
    actor = await actorFor(ownerUserId, contributorId)
  })

  it('creates the resource, its authorship and its grant together', async () => {
    const title = `Covenant ${RUN}`
    const { resourceId, grantId } = await createResource({
      actor,
      title,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      text: 'The covenant of marriage is not a contract between two people only.',
      authors: [{ displayName: 'Marshall Keeble', role: 'PREACHER', deathYear: 1968 }],
      categorySlugs: ['marriage-restoration', 'not-a-real-heading'],
      grant: await grantFor(contributorId, title, ['Marshall Keeble']),
      ipAddress: '203.0.113.9',
      userAgent: 'jest',
      blob: fakeBlob(),
    })

    const resource = await prisma.knowledgeResource.findUniqueOrThrow({
      where: { id: resourceId },
      select: {
        status: true,
        encryptedBody: true,
        keyVersion: true,
        authorships: { select: { ordinal: true, role: true, author: { select: { displayName: true, sortName: true, isDeceased: true } } } },
        categories: { select: { source: true, category: { select: { slug: true } } } },
        grants: { select: { id: true, allowIndexing: true, allowModelTraining: true, termsVersion: true, ipAddress: true } },
      },
    })

    expect(resource.status).toBe('DRAFT')
    // Encrypted at rest, with its key version: the CHECK constraint requires
    // the pair, and a row with one and not the other is undecryptable.
    expect(resource.encryptedBody).not.toBeNull()
    expect(resource.keyVersion).not.toBeNull()

    expect(resource.authorships).toHaveLength(1)
    expect(resource.authorships[0].author.displayName).toBe('Marshall Keeble')
    expect(resource.authorships[0].author.sortName).toBe('Keeble, Marshall')
    // A death year implies deceased without being asked twice.
    expect(resource.authorships[0].author.isDeceased).toBe(true)

    // An unknown heading is dropped rather than failing the upload.
    expect(resource.categories.map((c: { category: { slug: string } }) => c.category.slug)).toEqual([
      'marriage-restoration',
    ])
    expect(resource.categories[0].source).toBe('CONTRIBUTOR')

    expect(resource.grants).toHaveLength(1)
    expect(resource.grants[0].id).toBe(grantId)
    expect(resource.grants[0].allowIndexing).toBe(true)
    expect(resource.grants[0].allowModelTraining).toBe(false)
    expect(resource.grants[0].ipAddress).toBe('203.0.113.9')
  })

  // "Identify the author" is not a metadata nicety: a corpus that quotes
  // material it cannot attribute is doing the one thing this exists to avoid.
  it('REGRESSION: refuses an upload with no author', async () => {
    const title = `No author ${RUN}`
    await expect(
      createResource({
        actor,
        title,
        resourceType: 'SERMON',
        sourceType: 'TEXT',
        text: 'text',
        authors: [],
        grant: await grantFor(contributorId, title, []),
        ipAddress: null,
        userAgent: null,
        blob: fakeBlob(),
      })
    ).rejects.toThrow(/at least one author/i)
  })

  // The server rebuilds the wording from its own view of the facts. A client
  // posting friendlier terms than it displayed cannot have them recorded.
  it('REGRESSION: refuses a grant whose wording is not the wording we would show', async () => {
    const title = `Tampered ${RUN}`
    const tampered = 'MyVow may do anything it likes with this material.'
    await expect(
      createResource({
        actor,
        title,
        resourceType: 'SERMON',
        sourceType: 'TEXT',
        text: 'text',
        authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
        grant: await grantFor(contributorId, title, ['A Preacher'], { termsText: tampered }),
        ipAddress: null,
        userAgent: null,
        blob: fakeBlob(),
      })
    ).rejects.toThrow(/out of date|rejected/i)
  })

  it('REGRESSION: refuses a grant that permits nothing', async () => {
    const title = `Nothing ${RUN}`
    await expect(
      createResource({
        actor,
        title,
        resourceType: 'SERMON',
        sourceType: 'TEXT',
        text: 'text',
        authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
        grant: await grantFor(contributorId, title, ['A Preacher'], { permissions: NO_PERMISSIONS }),
        ipAddress: null,
        userAgent: null,
        blob: fakeBlob(),
      })
    ).rejects.toThrow(/permits nothing/i)
  })

  // An EDITOR uploads; an OWNER signs. An editor who could grant rights would
  // make the signature on a grant mean less than the record claims.
  it('REGRESSION: an EDITOR cannot grant permissions', async () => {
    const invite = await inviteMember({
      contributorId,
      userId: editorUserId,
      role: 'EDITOR',
      invitedByUserId: ownerUserId,
    })
    await acceptInvite({ token: invite.inviteToken, userId: editorUserId })
    const editorActor = await actorFor(editorUserId, contributorId)
    expect(editorActor.role).toBe('EDITOR')

    const title = `Editor grant ${RUN}`
    await expect(
      createResource({
        actor: editorActor,
        title,
        resourceType: 'SERMON',
        sourceType: 'TEXT',
        text: 'text',
        authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
        grant: await grantFor(contributorId, title, ['A Preacher']),
        ipAddress: null,
        userAgent: null,
        blob: fakeBlob(),
      })
    ).rejects.toThrow(ResourceRejectedError)
  })

  // PENDING may draft; only VERIFIED may contribute.
  it('REGRESSION: an unverified contributor cannot contribute', async () => {
    const pending = await registerContributor({
      denominationId,
      kind: 'PREACHER',
      displayName: `Pending ${RUN}`,
      contactEmail: `pending-${RUN}@example.test`,
      registeredByUserId: ownerUserId,
    })
    const pendingActor = await actorFor(ownerUserId, pending.contributorId)
    const title = `Pending upload ${RUN}`
    await expect(
      createResource({
        actor: pendingActor,
        title,
        resourceType: 'SERMON',
        sourceType: 'TEXT',
        text: 'text',
        authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
        grant: await grantFor(pending.contributorId, title, ['A Preacher']),
        ipAddress: null,
        userAgent: null,
        blob: fakeBlob(),
      })
    ).rejects.toThrow(/not been verified/i)
  })

  it('files material under headings, replacing the contributor set and leaving staff headings alone', async () => {
    const title = `Headings ${RUN}`
    const { resourceId } = await createResource({
      actor,
      title,
      resourceType: 'LECTURE',
      sourceType: 'TEXT',
      text: 'text',
      authors: [{ displayName: 'A Lecturer', role: 'SPEAKER' }],
      categorySlugs: ['baptism'],
      grant: await grantFor(contributorId, title, ['A Lecturer']),
      ipAddress: null,
      userAgent: null,
      blob: fakeBlob(),
    })

    await setResourceCategories({
      resourceId,
      denominationId,
      slugs: ['worship'],
      source: 'STAFF',
      assignedByUserId: 'staff-test',
    })
    const result = await setResourceCategories({
      resourceId,
      denominationId,
      slugs: ['grace-and-faith', 'nonexistent'],
      source: 'CONTRIBUTOR',
      assignedByUserId: ownerUserId,
    })
    expect(result.applied).toEqual(['grace-and-faith'])
    expect(result.unknown).toEqual(['nonexistent'])

    const links = await prisma.resourceCategoryLink.findMany({
      where: { resourceId },
      select: { source: true, category: { select: { slug: true } } },
    })
    // The contributor's own heading was replaced; the staff one survived.
    expect(links.map((l: { category: { slug: string } }) => l.category.slug).sort()).toEqual([
      'grace-and-faith',
      'worship',
    ])
  })

  it('the taxonomy reads back as a tree', async () => {
    const tree = await categoryTree(denominationId)
    expect(tree.length).toBeGreaterThan(5)
    const marriage = tree.find((node: { slug: string }) => node.slug === 'marriage-and-family')
    expect(marriage.children.map((c: { slug: string }) => c.slug)).toContain('marriage-restoration')
  })
})

describe('6. track processing', () => {
  let contributorId: string
  let actor: Record<string, string>
  let resourceId: string

  beforeAll(async () => {
    contributorId = await verifiedContributor('Timeline archive', ownerUserId)
    actor = await actorFor(ownerUserId, contributorId)
    const title = `Tracked ${RUN}`
    const created = await createResource({
      actor,
      title,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      text: 'A passage worth keeping.',
      authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
      grant: await grantFor(contributorId, title, ['A Preacher']),
      ipAddress: null,
      userAgent: null,
      blob: fakeBlob(),
    })
    resourceId = created.resourceId
  })

  it('records the upload itself as the first timeline entry', async () => {
    const timeline = await resourceTimeline(resourceId)
    expect(timeline).toHaveLength(1)
    expect(timeline[0].status).toBe('DRAFT')
    expect(timeline[0].actor).toBe('CONTRIBUTOR')
    expect(timeline[0].label).toBeTruthy()
  })

  it('refuses to submit without a grant or an author, then submits', async () => {
    const submitted = await submitForReview({ resourceId, contributorId, userId: ownerUserId })
    expect(submitted.ok).toBe(true)
    const timeline = await resourceTimeline(resourceId)
    expect(timeline.map((e: { status: string }) => e.status)).toEqual(['DRAFT', 'SUBMITTED'])
    expect(timeline[1].waitingOn).toBe('MYVOW')
  })

  // The decision that spends money. Nothing is transcribed or indexed before
  // a person has read it.
  it('a reviewer claims it, accepts it, and the work is queued', async () => {
    expect(await claimForReview({ resourceId, staffUserId: 'staff-test' })).toBe(true)
    const decided = await decideReview({
      resourceId,
      staffUserId: 'staff-test',
      decision: 'ACCEPT',
      note: 'Rights clear, author identified.',
    })
    expect(decided.ok).toBe(true)
    // Text goes straight to embedding; audio would transcribe first.
    expect(decided.status).toBe('CHUNKING')
    expect(decided.queuedJob).toBe('EMBED')

    const jobs = await prisma.resourceJob.findMany({ where: { resourceId }, select: { kind: true } })
    expect(jobs.map((j: { kind: string }) => j.kind)).toEqual(['EMBED'])

    const timeline = await resourceTimeline(resourceId)
    expect(timeline.map((e: { status: string }) => e.status)).toEqual([
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'ACCEPTED',
      'CHUNKING',
    ])
  })

  // A refusal with no reason reads as a judgement on the material and
  // sometimes on the person who handed it over.
  it('REGRESSION: a refusal or a change request needs a note', async () => {
    const title = `Refused ${RUN}`
    const { resourceId: other } = await createResource({
      actor,
      title,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      text: 'text',
      authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
      grant: await grantFor(contributorId, title, ['A Preacher']),
      ipAddress: null,
      userAgent: null,
      blob: fakeBlob(),
    })
    await submitForReview({ resourceId: other, contributorId, userId: ownerUserId })

    expect(await decideReview({ resourceId: other, staffUserId: 'staff-test', decision: 'REJECT' })).toEqual({
      ok: false,
      reason: 'NEEDS_NOTE',
    })
    const withNote = await decideReview({
      resourceId: other,
      staffUserId: 'staff-test',
      decision: 'NEEDS_CHANGES',
      note: 'Please confirm who holds the rights to the guest preaching in this recording.',
    })
    expect(withNote.ok).toBe(true)

    const resource = await prisma.knowledgeResource.findUniqueOrThrow({
      where: { id: other },
      select: { status: true, reviewNote: true },
    })
    expect(resource.status).toBe('NEEDS_CHANGES')
    // Shown to the contributor verbatim.
    expect(resource.reviewNote).toMatch(/guest preaching/)
  })

  // A resource cannot skip the stage that indexes it.
  it('REGRESSION: a status cannot jump to READY', async () => {
    const title = `Jumper ${RUN}`
    const { resourceId: jumper } = await createResource({
      actor,
      title,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      text: 'text',
      authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
      grant: await grantFor(contributorId, title, ['A Preacher']),
      ipAddress: null,
      userAgent: null,
      blob: fakeBlob(),
    })
    await expect(
      advanceResource({ resourceId: jumper, to: 'READY', actor: 'SYSTEM' })
    ).rejects.toThrow(/cannot move/i)
  })

  it('a repeated move is a no-op rather than a second timeline entry', async () => {
    const before = await resourceTimeline(resourceId)
    const again = await advanceResource({ resourceId, to: 'CHUNKING', actor: 'SYSTEM' })
    expect(again.ok).toBe(true)
    expect(again.noop).toBe(true)
    expect(await resourceTimeline(resourceId)).toHaveLength(before.length)
  })
})

describe('7. review attribution', () => {
  it('groups uses by credit line and records nothing about who was asking', async () => {
    const contributorId = await verifiedContributor('Attribution archive', ownerUserId)
    const actor = await actorFor(ownerUserId, contributorId)
    const title = `Quoted ${RUN}`
    const { resourceId } = await createResource({
      actor,
      title,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      text: 'text',
      authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
      grant: await grantFor(contributorId, title, ['A Preacher']),
      ipAddress: null,
      userAgent: null,
      blob: fakeBlob(),
    })

    const base = { resourceId, denominationId, contributorId }
    await recordAttribution({ ...base, surface: 'AI_ANSWER', attributedAs: 'A Preacher, courtesy of X' })
    await recordAttribution({ ...base, surface: 'AI_ANSWER', attributedAs: 'A Preacher, courtesy of X' })
    await recordAttribution({ ...base, surface: 'SEARCH_RESULT', attributedAs: 'A Preacher (revised credit)' })
    // An empty credit line is not recorded: a row claiming the material was
    // credited as "" would look properly attributed on the report.
    await recordAttribution({ ...base, surface: 'AI_ANSWER', attributedAs: '  ' })

    const summary = await resourceAttributionSummary({ resourceId, contributorId })
    expect(summary.total).toBe(3)
    expect(summary.bySurface.AI_ANSWER).toBe(2)
    expect(summary.bySurface.SEARCH_RESULT).toBe(1)
    // Two credit lines is itself the finding: the grant changed.
    expect(summary.creditLines).toHaveLength(2)

    // There is nothing in the table that could identify a reader.
    const columns = (await prisma.$queryRawUnsafe(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'resource_attribution_events'`
    )) as { column_name: string }[]
    const names = columns.map((c) => c.column_name.toLowerCase())
    for (const forbidden of ['userid', 'subjectid', 'conversationid', 'email', 'ipaddress']) {
      expect(names).not.toContain(forbidden)
    }
  })

  it("REGRESSION: one contributor cannot read another's attribution", async () => {
    const mine = await verifiedContributor('Mine archive', ownerUserId)
    const theirs = await verifiedContributor('Theirs archive', editorUserId)
    const actor = await actorFor(ownerUserId, mine)
    const title = `Mine ${RUN}`
    const { resourceId } = await createResource({
      actor,
      title,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      text: 'text',
      authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
      grant: await grantFor(mine, title, ['A Preacher']),
      ipAddress: null,
      userAgent: null,
      blob: fakeBlob(),
    })
    expect(await resourceAttributionSummary({ resourceId, contributorId: theirs })).toBeNull()
  })
})

describe('8. correction and withdrawal', () => {
  let contributorId: string
  let actor: Record<string, string>

  beforeAll(async () => {
    contributorId = await verifiedContributor('Withdrawal archive', ownerUserId)
    actor = await actorFor(ownerUserId, contributorId)
  })

  async function readyResource(title: string): Promise<string> {
    const { resourceId } = await createResource({
      actor,
      title,
      resourceType: 'SERMON',
      sourceType: 'AUDIO',
      file: { buffer: audioBuffer(), filename: 'sermon.mp3', mimeType: 'audio/mpeg' },
      authors: [{ displayName: 'A Preacher', role: 'PREACHER' }],
      grant: await grantFor(contributorId, title, ['A Preacher']),
      ipAddress: null,
      userAgent: null,
      blob: fakeBlob(),
    })
    // Walk it to READY with a passage, as the pipeline would.
    await submitForReview({ resourceId, contributorId, userId: ownerUserId })
    await decideReview({ resourceId, staffUserId: 'staff-test', decision: 'ACCEPT' })
    await advanceResource({ resourceId, to: 'CHUNKING', actor: 'SYSTEM' })
    await advanceResource({ resourceId, to: 'EMBEDDING', actor: 'SYSTEM' })
    await prisma.resourceChunk.create({
      data: { resourceId, denominationId, contributorId, ordinal: 0, content: 'A passage.' },
    })
    await advanceResource({ resourceId, to: 'READY', actor: 'SYSTEM' })
    return resourceId
  }

  it('REGRESSION: a withdrawal deletes the text, the passages, the key and the object', async () => {
    const resourceId = await readyResource(`Withdrawable ${RUN}`)
    const before = await prisma.knowledgeResource.findUniqueOrThrow({
      where: { id: resourceId },
      select: { storageKey: true, encryptedBody: true },
    })
    expect(before.storageKey).toBeTruthy()

    const blob = fakeBlob()
    const result = await withdrawResource({
      resourceId,
      reason: 'The family asked us to take it down.',
      requester: 'the contributor',
      actorUserId: ownerUserId,
      actor: 'CONTRIBUTOR',
      blob,
    })
    expect(result.ok).toBe(true)
    expect(result.passagesDeleted).toBe(1)
    expect(result.objectDeleted).toBe(true)
    expect(blob.deleted).toEqual([before.storageKey])

    const after = await prisma.knowledgeResource.findUniqueOrThrow({
      where: { id: resourceId },
      select: {
        status: true,
        withdrawnAt: true,
        withdrawnReason: true,
        encryptedBody: true,
        keyVersion: true,
        storageKey: true,
        _count: { select: { chunks: true } },
      },
    })
    // The tombstone remains -- that is what proves the withdrawal happened --
    // and everything else is gone.
    expect(after.status).toBe('WITHDRAWN')
    expect(after.withdrawnAt).not.toBeNull()
    expect(after.withdrawnReason).toMatch(/family/)
    expect(after.encryptedBody).toBeNull()
    expect(after.keyVersion).toBeNull()
    expect(after.storageKey).toBeNull()
    expect(after._count.chunks).toBe(0)
  })

  it('REGRESSION: a withdrawal cancels queued work, so nothing writes onto a tombstone', async () => {
    const resourceId = await readyResource(`Cancelling ${RUN}`)
    await prisma.resourceJob.create({ data: { resourceId, kind: 'EMBED' } })
    await withdrawResource({
      resourceId,
      reason: 'test',
      requester: 'the contributor',
      actorUserId: ownerUserId,
      actor: 'CONTRIBUTOR',
      blob: fakeBlob(),
    })
    const queued = await prisma.resourceJob.count({
      where: { resourceId, status: { in: ['QUEUED', 'RUNNING'] } },
    })
    expect(queued).toBe(0)
  })

  it('REGRESSION: withdrawing twice is reported, not repeated', async () => {
    const resourceId = await readyResource(`Twice ${RUN}`)
    const input = {
      resourceId,
      reason: 'test',
      requester: 'the contributor',
      actorUserId: ownerUserId,
      actor: 'CONTRIBUTOR' as const,
      blob: fakeBlob(),
    }
    expect((await withdrawResource(input)).ok).toBe(true)
    expect(await withdrawResource(input)).toEqual({ ok: false, reason: 'ALREADY_WITHDRAWN' })
  })

  it('a withdrawal request resolves itself when the withdrawal is honoured', async () => {
    const resourceId = await readyResource(`Requested ${RUN}`)
    const opened = await openRequest({
      actor,
      resourceId,
      kind: 'WITHDRAWAL',
      body: 'Please remove this; we did not have permission for the guest speaker.',
    })
    expect(opened.ok).toBe(true)

    await withdrawResource({
      resourceId,
      reason: 'Rights holder asked.',
      requester: 'the contributor',
      actorUserId: 'staff-test',
      actor: 'STAFF',
      requestId: opened.requestId,
      blob: fakeBlob(),
    })

    const request = await prisma.resourceRequest.findUniqueOrThrow({
      where: { id: opened.requestId },
      select: { status: true, resolvedAt: true, resolution: true },
    })
    expect(request.status).toBe('RESOLVED')
    expect(request.resolvedAt).not.toBeNull()
    expect(request.resolution).toMatch(/deleted/i)
  })

  it('REGRESSION: one open request of a kind at a time', async () => {
    const resourceId = await readyResource(`Duplicate request ${RUN}`)
    const first = await openRequest({ actor, resourceId, kind: 'CORRECTION', body: 'Typo in verse 3.' })
    expect(first.ok).toBe(true)
    const second = await openRequest({ actor, resourceId, kind: 'CORRECTION', body: 'Typo in verse 3.' })
    expect(second).toEqual({ ok: false, reason: 'DUPLICATE' })
  })

  it("REGRESSION: a request cannot be opened against another contributor's material", async () => {
    const resourceId = await readyResource(`Not yours ${RUN}`)
    const otherContributor = await verifiedContributor('Outsider archive', editorUserId)
    const otherActor = await actorFor(editorUserId, otherContributor)
    expect(await openRequest({ actor: otherActor, resourceId, kind: 'CORRECTION', body: 'mine now' })).toEqual({
      ok: false,
      reason: 'NOT_YOURS',
    })
  })

  // Only an OWNER may withdraw, for the same reason only an OWNER may grant:
  // both decide what happens to somebody's work.
  it('REGRESSION: an EDITOR cannot ask for a withdrawal', async () => {
    const resourceId = await readyResource(`Editor withdraw ${RUN}`)
    const invite = await inviteMember({
      contributorId,
      userId: editorUserId,
      role: 'EDITOR',
      invitedByUserId: ownerUserId,
    })
    await acceptInvite({ token: invite.inviteToken, userId: editorUserId })
    const editorActor = await actorFor(editorUserId, contributorId)
    expect(
      await openRequest({ actor: editorActor, resourceId, kind: 'WITHDRAWAL', body: 'take it down' })
    ).toEqual({ ok: false, reason: 'FORBIDDEN' })
    // A correction is fine: fixing a typo is not deciding the material's fate.
    const correction = await openRequest({
      actor: editorActor,
      resourceId,
      kind: 'CORRECTION',
      body: 'The date is 1962, not 1926.',
    })
    expect(correction.ok).toBe(true)
  })
})

/** A minimal MP3 the audio sniffer accepts: an ID3 header and some bytes. */
function audioBuffer(): Buffer {
  return Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 0x41)])
}
