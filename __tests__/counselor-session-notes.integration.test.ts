/**
 * @jest-environment node
 *
 * Between-sessions notes, against the real test database.
 *
 * The property that matters most is the one the lane separation demands: this
 * note is the only artefact that carries the member's solo ChatRestore activity
 * into their counselor's clinical lane, so the member is the gate. The tests
 * assert that a draft is invisible, that release is what makes it readable,
 * that withdrawal takes effect on the very next read even after the counselor
 * has already opened it, and that no counselor but the one holding the
 * engagement can reach it at all.
 *
 * They also assert the two guarantees that only the database can give: the body
 * is sealed at rest, and the read log cannot be edited or deleted by the people
 * it holds accountable.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const crypto = require('crypto')
const {
  draftNote,
  releaseNote,
  revokeNote,
  listForMember,
  listForCounselor,
  readForCounselor,
} = require('@/lib/counselor/session-notes')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()

const userIds: string[] = []
const sessionIds: string[] = []
const noteIds: string[] = []

async function makeCounselor(label: string, withLogin = true): Promise<string> {
  let userId: string | null = null
  if (withLogin) {
    const u = await prisma.user.create({
      data: {
        email: `notes-c-${label}-${RUN}@test.invalid`,
        firstName: 'C',
        lastName: label,
        role: 'COACH',
      },
      select: { id: true },
    })
    userIds.push(u.id)
    userId = u.id
  }
  const c = await prisma.counselor.create({
    data: {
      providerType: 'CLINICAL_THERAPIST',
      firstName: 'C',
      lastName: label,
      emailAddress: `notes-counselor-${label}-${RUN}@test.invalid`,
      hourlyRateCents: 10000,
      isApproved: true,
      userId,
    },
    select: { id: true },
  })
  return c.id
}

/** A member with a case profile, which is what a note is synthesised from. */
async function makeMember(
  label: string,
  profile: Record<string, unknown> = {}
): Promise<{ userId: string; subjectId: string; profileId: string }> {
  const u = await prisma.user.create({
    data: {
      email: `notes-m-${label}-${RUN}@test.invalid`,
      firstName: 'M',
      lastName: label,
    },
    select: { id: true, subjectId: true },
  })
  userIds.push(u.id)

  const p = await prisma.covenantCaseProfile.create({
    data: {
      userId: u.id,
      subjectId: u.subjectId,
      riskLevel: 'moderate',
      activePathway: 'Stand in the Gap',
      pathwayDay: 3,
      assessmentData: {
        primary_marriage_problem: { value: 'Emotional distance', confidenceScore: 77 },
      },
      ...profile,
    },
    select: { id: true },
  })
  return { userId: u.id, subjectId: u.subjectId, profileId: p.id }
}

/** A member with no case profile at all. */
async function makeMemberWithoutProfile(label: string): Promise<{ userId: string; subjectId: string }> {
  const u = await prisma.user.create({
    data: { email: `notes-np-${label}-${RUN}@test.invalid`, firstName: 'N', lastName: label },
    select: { id: true, subjectId: true },
  })
  userIds.push(u.id)
  return { userId: u.id, subjectId: u.subjectId }
}

async function makeSession(
  subjectId: string,
  counselorId: string,
  status = 'ACTIVE'
): Promise<string> {
  const body = `disclosure ${RUN}-${sessionIds.length}`
  const hash = crypto.createHash('sha256').update(body).digest('hex')
  const disclosure = await prisma.disclosureDocument.create({
    data: {
      providerType: 'CLINICAL_THERAPIST',
      version: (RUN % 900000) + 5000 + sessionIds.length,
      title: 'Test disclosure',
      bodyMarkdown: body,
      contentHash: hash,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    },
    select: { id: true },
  })
  const consent = await prisma.engagementConsent.create({
    data: {
      subjectId,
      counselorId,
      disclosureDocumentId: disclosure.id,
      disclosureContentHash: hash,
      providerTypeAtConsent: 'CLINICAL_THERAPIST',
    },
    select: { id: true },
  })
  const session = await prisma.counselingSession.create({
    data: {
      subjectId,
      counselorId,
      providerTypeAtMatch: 'CLINICAL_THERAPIST',
      consentId: consent.id,
      status,
      openedAt: new Date('2026-09-01T00:00:00Z'),
    },
    select: { id: true },
  })
  sessionIds.push(session.id)
  return session.id
}

async function draftFor(userId: string, sessionId: string, memberNote?: string): Promise<string> {
  const res = await draftNote({ actingUserId: userId, counselingSessionId: sessionId, memberNote })
  if (!res.ok) throw new Error(`draft failed: ${res.reason}`)
  noteIds.push(res.noteId)
  return res.noteId
}

afterAll(async () => {
  // counselor_session_note_reads is append-only by database trigger, so a read
  // cannot be deleted here -- and it then pins its note, the note pins the
  // session, and EngagementConsent is its own append-only ledger. Those rows
  // are left for `npm run test:db:reset` to clear, the documented pattern for
  // this suite; every fixture key is RUN-stamped, so leftovers never collide
  // with a re-run. What is unprotected is removed, to keep the footprint small.
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.$disconnect()
})

describe('draftNote', () => {
  it('creates a DRAFT the counselor cannot see', async () => {
    const member = await makeMember('draft-hidden')
    const counselor = await makeCounselor('draft-hidden')
    const sessionId = await makeSession(member.subjectId, counselor)

    const noteId = await draftFor(member.userId, sessionId)

    const row = await prisma.counselorSessionNote.findUnique({
      where: { id: noteId },
      select: { status: true, releasedAt: true, revokedAt: true },
    })
    expect(row).toEqual({ status: 'DRAFT', releasedAt: null, revokedAt: null })

    // Invisible both in the list and on a direct hit.
    expect(await listForCounselor(counselor)).toEqual([])
    expect(await readForCounselor({ noteId, counselorId: counselor })).toEqual({
      ok: false,
      reason: 'not_released',
    })
  })

  it('seals the body at rest', async () => {
    const member = await makeMember('sealed')
    const counselor = await makeCounselor('sealed')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId, 'He agreed to come on Thursday.')

    const row = await prisma.counselorSessionNote.findUnique({
      where: { id: noteId },
      select: { encryptedBody: true, keyVersion: true },
    })
    const raw = Buffer.from(row.encryptedBody).toString('utf8')
    expect(raw).not.toContain('Thursday')
    expect(raw).not.toContain('Emotional distance')
    expect(row.keyVersion).toBeGreaterThanOrEqual(1)
  })

  it('refuses an engagement that is not yours', async () => {
    const mine = await makeMember('mine')
    const theirs = await makeMember('theirs')
    const counselor = await makeCounselor('not-yours')
    const sessionId = await makeSession(theirs.subjectId, counselor)

    expect(
      await draftNote({ actingUserId: mine.userId, counselingSessionId: sessionId })
    ).toEqual({ ok: false, reason: 'not_your_session' })
  })

  it('refuses an engagement that is not active', async () => {
    const member = await makeMember('closed')
    const counselor = await makeCounselor('closed')
    const sessionId = await makeSession(member.subjectId, counselor, 'CLOSED')

    expect(
      await draftNote({ actingUserId: member.userId, counselingSessionId: sessionId })
    ).toEqual({ ok: false, reason: 'not_active' })
  })

  it('refuses when there is no case to summarise', async () => {
    const member = await makeMemberWithoutProfile('noprofile')
    const counselor = await makeCounselor('noprofile')
    const sessionId = await makeSession(member.subjectId, counselor)

    expect(
      await draftNote({ actingUserId: member.userId, counselingSessionId: sessionId })
    ).toEqual({ ok: false, reason: 'no_case_profile' })
  })

  it('allows only one open draft per engagement', async () => {
    const member = await makeMember('one-draft')
    const counselor = await makeCounselor('one-draft')
    const sessionId = await makeSession(member.subjectId, counselor)
    await draftFor(member.userId, sessionId)

    expect(
      await draftNote({ actingUserId: member.userId, counselingSessionId: sessionId })
    ).toEqual({ ok: false, reason: 'draft_already_open' })
  })

  it('tiles the next period onto the end of the last released one', async () => {
    const member = await makeMember('tiling')
    const counselor = await makeCounselor('tiling')
    const sessionId = await makeSession(member.subjectId, counselor)

    const first = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId: first, actingUserId: member.userId })
    const firstRow = await prisma.counselorSessionNote.findUnique({
      where: { id: first },
      select: { periodEnd: true },
    })

    const second = await draftFor(member.userId, sessionId)
    const secondRow = await prisma.counselorSessionNote.findUnique({
      where: { id: second },
      select: { periodStart: true },
    })
    expect(secondRow.periodStart.getTime()).toBe(firstRow.periodEnd.getTime())
  })

  it('starts the first period at the engagement opening', async () => {
    const member = await makeMember('first-period')
    const counselor = await makeCounselor('first-period')
    const sessionId = await makeSession(member.subjectId, counselor)

    const res = await draftNote({ actingUserId: member.userId, counselingSessionId: sessionId })
    expect(res.ok).toBe(true)
    noteIds.push(res.noteId)
    expect(res.periodStart.toISOString()).toBe('2026-09-01T00:00:00.000Z')
  })
})

describe('releaseNote', () => {
  it('makes the note readable, and records the read', async () => {
    const member = await makeMember('release')
    const counselor = await makeCounselor('release')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId, 'Please read before Tuesday.')

    expect(await releaseNote({ noteId, actingUserId: member.userId })).toEqual({ ok: true })

    const listed = await listForCounselor(counselor)
    expect(listed.map((n: { id: string }) => n.id)).toEqual([noteId])

    const read = await readForCounselor({ noteId, counselorId: counselor })
    expect(read.ok).toBe(true)
    expect(read.body).toContain('Please read before Tuesday.')
    expect(read.body).toContain('not a clinical assessment')

    const reads = await prisma.counselorSessionNoteRead.findMany({
      where: { noteId },
      select: { counselorId: true },
    })
    expect(reads).toEqual([{ counselorId: counselor }])
  })

  it('refuses a release by anybody other than the member', async () => {
    const member = await makeMember('rel-owner')
    const other = await makeMember('rel-other')
    const counselor = await makeCounselor('rel-owner')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)

    expect(await releaseNote({ noteId, actingUserId: other.userId })).toEqual({
      ok: false,
      reason: 'not_yours',
    })
    // Still a draft afterwards.
    const row = await prisma.counselorSessionNote.findUnique({
      where: { id: noteId },
      select: { status: true },
    })
    expect(row.status).toBe('DRAFT')
  })

  it('will not release the same note twice', async () => {
    const member = await makeMember('rel-twice')
    const counselor = await makeCounselor('rel-twice')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    expect(await releaseNote({ noteId, actingUserId: member.userId })).toEqual({
      ok: false,
      reason: 'illegal_transition',
    })
  })

  it('refuses to release into an engagement that has since closed', async () => {
    const member = await makeMember('rel-closed')
    const counselor = await makeCounselor('rel-closed')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)

    // The counselor's consent to treat ended between drafting and releasing.
    await prisma.counselingSession.update({
      where: { id: sessionId },
      data: { status: 'CLOSED' },
    })

    expect(await releaseNote({ noteId, actingUserId: member.userId })).toEqual({
      ok: false,
      reason: 'session_not_active',
    })
  })
})

describe('revokeNote', () => {
  it('hides the note on the very next read, after it was already read once', async () => {
    const member = await makeMember('revoke')
    const counselor = await makeCounselor('revoke')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    expect((await readForCounselor({ noteId, counselorId: counselor })).ok).toBe(true)

    expect(await revokeNote({ noteId, actingUserId: member.userId })).toEqual({ ok: true })

    // Access is derived from status on every read, so withdrawal is immediate.
    expect(await readForCounselor({ noteId, counselorId: counselor })).toEqual({
      ok: false,
      reason: 'not_released',
    })
    expect(await listForCounselor(counselor)).toEqual([])
  })

  it('retains the row and the earlier read', async () => {
    const member = await makeMember('revoke-keeps')
    const counselor = await makeCounselor('revoke-keeps')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })
    await readForCounselor({ noteId, counselorId: counselor })
    await revokeNote({ noteId, actingUserId: member.userId })

    const row = await prisma.counselorSessionNote.findUnique({
      where: { id: noteId },
      select: { status: true, releasedAt: true, revokedAt: true },
    })
    expect(row.status).toBe('REVOKED')
    // The release stays on the record after the withdrawal: it happened.
    expect(row.releasedAt).not.toBeNull()
    expect(row.revokedAt).not.toBeNull()

    expect(await prisma.counselorSessionNoteRead.count({ where: { noteId } })).toBe(1)
  })

  it('cannot revoke a draft the counselor never saw', async () => {
    const member = await makeMember('revoke-draft')
    const counselor = await makeCounselor('revoke-draft')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)

    expect(await revokeNote({ noteId, actingUserId: member.userId })).toEqual({
      ok: false,
      reason: 'illegal_transition',
    })
  })

  it('is terminal: a withdrawn note cannot be released again', async () => {
    const member = await makeMember('revoke-final')
    const counselor = await makeCounselor('revoke-final')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })
    await revokeNote({ noteId, actingUserId: member.userId })

    expect(await releaseNote({ noteId, actingUserId: member.userId })).toEqual({
      ok: false,
      reason: 'illegal_transition',
    })
  })

  it('refuses a withdrawal by anybody other than the member', async () => {
    const member = await makeMember('rev-owner')
    const other = await makeMember('rev-other')
    const counselor = await makeCounselor('rev-owner')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    expect(await revokeNote({ noteId, actingUserId: other.userId })).toEqual({
      ok: false,
      reason: 'not_yours',
    })
  })
})

describe('readForCounselor', () => {
  it('refuses a counselor who does not hold the engagement', async () => {
    const member = await makeMember('wrong-c')
    const holder = await makeCounselor('holder')
    const stranger = await makeCounselor('stranger')
    const sessionId = await makeSession(member.subjectId, holder)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    expect(await readForCounselor({ noteId, counselorId: stranger })).toEqual({
      ok: false,
      reason: 'not_your_case',
    })
    // And nothing was logged against them.
    expect(
      await prisma.counselorSessionNoteRead.count({ where: { noteId, counselorId: stranger } })
    ).toBe(0)
  })

  it('logs every separate read', async () => {
    const member = await makeMember('read-twice')
    const counselor = await makeCounselor('read-twice')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    await readForCounselor({ noteId, counselorId: counselor })
    await readForCounselor({ noteId, counselorId: counselor })

    expect(await prisma.counselorSessionNoteRead.count({ where: { noteId } })).toBe(2)
  })

  it('does not log a read when the note is merely listed', async () => {
    const member = await makeMember('list-noread')
    const counselor = await makeCounselor('list-noread')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    await listForCounselor(counselor)
    expect(await prisma.counselorSessionNoteRead.count({ where: { noteId } })).toBe(0)
  })
})

describe('listForMember', () => {
  it('shows the member their own notes with a read receipt', async () => {
    const member = await makeMember('receipt')
    const counselor = await makeCounselor('receipt')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })
    await readForCounselor({ noteId, counselorId: counselor })

    const [note] = await listForMember({
      actingUserId: member.userId,
      counselingSessionId: sessionId,
    })
    expect(note.id).toBe(noteId)
    expect(note.status).toBe('RELEASED')
    expect(note.readCount).toBe(1)
  })

  it("shows nothing for an engagement that is not the member's", async () => {
    const member = await makeMember('list-mine')
    const other = await makeMember('list-other')
    const counselor = await makeCounselor('list-mine')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    expect(
      await listForMember({ actingUserId: other.userId, counselingSessionId: sessionId })
    ).toEqual([])
  })
})

describe('database guarantees', () => {
  it('refuses to edit or delete a read, by trigger', async () => {
    const member = await makeMember('append-only')
    const counselor = await makeCounselor('append-only')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })
    await readForCounselor({ noteId, counselorId: counselor })

    const read = await prisma.counselorSessionNoteRead.findFirst({
      where: { noteId },
      select: { id: true },
    })

    await expect(
      prisma.counselorSessionNoteRead.update({
        where: { id: read.id },
        data: { readAt: new Date('2020-01-01T00:00:00Z') },
      })
    ).rejects.toThrow(/append-only/)

    await expect(
      prisma.counselorSessionNoteRead.delete({ where: { id: read.id } })
    ).rejects.toThrow(/append-only/)
  })

  it('refuses a RELEASED row with no releasedAt, by CHECK', async () => {
    const member = await makeMember('check-status')
    const counselor = await makeCounselor('check-status')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)

    // What a route that set status without its timestamp would attempt.
    await expect(
      prisma.counselorSessionNote.update({
        where: { id: noteId },
        data: { status: 'RELEASED' },
      })
    ).rejects.toThrow(/status_coherent/)
  })

  it('refuses a revocation dated before its release, by CHECK', async () => {
    const member = await makeMember('check-order')
    const counselor = await makeCounselor('check-order')
    const sessionId = await makeSession(member.subjectId, counselor)
    const noteId = await draftFor(member.userId, sessionId)
    await releaseNote({ noteId, actingUserId: member.userId })

    await expect(
      prisma.counselorSessionNote.update({
        where: { id: noteId },
        data: { status: 'REVOKED', revokedAt: new Date('2020-01-01T00:00:00Z') },
      })
    ).rejects.toThrow(/revoked_after_released/)
  })
})
