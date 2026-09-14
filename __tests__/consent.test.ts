import { hashDisclosureBody } from '@/lib/consent'
import {
  CLINICAL_DISCLOSURE_V1,
  PASTORAL_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V2,
} from '@/lib/disclosure-text'
import { CLINICAL_NPP_V1 } from '@/lib/npp-text'
import { MYVOW_BAA_V1 } from '@/lib/baa-text'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    disclosureDocument: { findFirst: jest.fn() },
    engagementConsent: { findFirst: jest.fn(), create: jest.fn() },
    counselor: { findUnique: jest.fn() },
    counselingSession: { create: jest.fn() },
    // Read by hasLiveBaa, which the clinical branch of openSessionWithConsent
    // now consults. Mocked here rather than in the gate's own describe so the
    // whole file shares one prisma double.
    businessAssociateAgreement: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}))

import { prisma } from '@/lib/prisma'
import { activeDisclosureFor, openSessionWithConsent, requireClinicalGates } from '@/lib/consent'

describe('hashDisclosureBody', () => {
  it('is stable for the same input', () => {
    expect(hashDisclosureBody('hello')).toBe(hashDisclosureBody('hello'))
  })

  it('changes when a single character changes', () => {
    expect(hashDisclosureBody('hello')).not.toBe(hashDisclosureBody('hellO'))
  })

  it('produces a 64-character hex digest', () => {
    expect(hashDisclosureBody('hello')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('detects a softened word inside a real disclosure', () => {
    const tampered = PASTORAL_DISCLOSURE_V1.body.replace(
      'cannot promise you that privilege applies',
      'cannot always promise that privilege applies'
    )
    expect(hashDisclosureBody(tampered)).not.toBe(hashDisclosureBody(PASTORAL_DISCLOSURE_V1.body))
  })
})

// These are the specific claims the disclosures exist to make. If a future
// edit softens one of them, the protection the user was promised has silently
// changed, and that must fail loudly here.
describe('clinical disclosure', () => {
  const body = CLINICAL_DISCLOSURE_V1.body

  it('denies that clergy privilege applies', () => {
    expect(body).toMatch(/clergy-penitent privilege does not apply/i)
  })

  it('names mandated reporting', () => {
    expect(body).toMatch(/mandated reporter/i)
  })

  it('states the engagement is HIPAA-covered', () => {
    expect(body).toMatch(/HIPAA/)
  })

  it('warns that records may be subpoenaed', () => {
    expect(body).toMatch(/subpoena/i)
  })
})

describe('pastoral disclosure', () => {
  const body = PASTORAL_DISCLOSURE_V1.body

  it('refuses to guarantee privilege', () => {
    expect(body).toMatch(/cannot promise you that privilege applies/i)
  })

  it('states the coach is not a licensed therapist', () => {
    expect(body).toMatch(/not a licensed mental health professional/i)
  })

  it('states HIPAA does not cover it', () => {
    expect(body).toMatch(/not covered by HIPAA/i)
  })

  it('says mandatory reporting still applies', () => {
    expect(body).toMatch(/mandated reporters/i)
  })

  it('offers a route to clinical care', () => {
    expect(body).toMatch(/licensed therapist/i)
  })
})

describe('both disclosures', () => {
  const docs = [CLINICAL_DISCLOSURE_V1, PASTORAL_DISCLOSURE_V1]

  it.each(docs)('carries the DV hotline ($title)', (doc) => {
    expect(doc.body).toContain('1-800-799-7233')
  })

  it.each(docs)('says MyVow is not an emergency service ($title)', (doc) => {
    expect(doc.body).toMatch(/not an emergency service/i)
  })

  it('describes the two lanes differently', () => {
    expect(CLINICAL_DISCLOSURE_V1.body).not.toBe(PASTORAL_DISCLOSURE_V1.body)
  })
})

// The specific claims Part 3 exists to make. Softening any of these changes
// what the user was told, so it must fail loudly here.
describe('AI companion disclosure', () => {
  const body = AI_COMPANION_DISCLOSURE_V1.body

  it('states the user is talking to an AI', () => {
    expect(body).toMatch(/artificial intelligence/i)
  })

  it('denies any patient-therapist relationship', () => {
    expect(body).toMatch(/does not establish a patient-therapist\s+relationship/i)
  })

  it('denies diagnosis', () => {
    expect(body).toMatch(/diagnos/i)
  })

  it('separates clinical therapists from pastoral coaches', () => {
    expect(body).toMatch(/mandated\s+reporter/i)
    expect(body).toMatch(/pastoral coach/i)
    expect(body).toMatch(/clergy-penitent/i)
  })

  it('refuses to guarantee clergy privilege', () => {
    expect(body).toMatch(/cannot promise/i)
  })

  it('states it is not an emergency service', () => {
    expect(body).toMatch(/not an emergency/i)
  })

  it('names the crisis numbers', () => {
    expect(body).toMatch(/988/)
    expect(body).toMatch(/1-800-799-7233/)
    expect(body).toMatch(/911/)
  })

  it('describes the automated crisis lock', () => {
    expect(body).toMatch(/freeze/i)
  })

  it('admits the safety lock is imperfect', () => {
    expect(body).toMatch(/can miss things/i)
  })

  it('states conversations are not used for training or advertising', () => {
    expect(body).toMatch(/not used to train/i)
    expect(body).toMatch(/advertising/i)
  })
})

// The rename went into a NEW version. Editing a seeded body in place would
// break the hash every recorded consent points at, which is the one thing this
// subsystem exists to prevent.
describe('AI companion disclosure v2 (ChatRestore)', () => {
  const body = AI_COMPANION_DISCLOSURE_V2.body

  it('names the assistant', () => {
    expect(AI_COMPANION_DISCLOSURE_V2.title).toMatch(/ChatRestore/)
    expect(body).toMatch(/ChatRestore/)
  })

  it('still states it is not an emergency service', () => {
    expect(body).toMatch(/not an emergency service/i)
  })

  it('keeps every claim v1 made', () => {
    expect(body).toMatch(/artificial intelligence/i)
    expect(body).toMatch(/does not establish a patient-therapist\s+relationship/i)
    expect(body).toMatch(/clergy-penitent/i)
    expect(body).toMatch(/mandated\s+reporter/i)
    expect(body).toMatch(/988/)
    expect(body).toMatch(/1-800-799-7233/)
    expect(body).toMatch(/freeze/i)
  })

  it('is a different document from v1, not an edit of it', () => {
    expect(hashDisclosureBody(body)).not.toBe(hashDisclosureBody(AI_COMPANION_DISCLOSURE_V1.body))
  })

  // v1 must keep reconstructing, or consents recorded against it become
  // unverifiable.
  it('leaves v1 intact', () => {
    expect(AI_COMPANION_DISCLOSURE_V1.body).toMatch(/MyVow is \*\*not an emergency service\*\*/)
    expect(AI_COMPANION_DISCLOSURE_V1.title).toBe('Using the AI companion')
  })
})

describe('activeDisclosureFor kinds', () => {
  beforeEach(() => jest.clearAllMocks())

  it('defaults to the engagement disclosure', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({ id: 'd1' })
    await activeDisclosureFor('CLINICAL_THERAPIST')
    const where = (prisma.disclosureDocument.findFirst as jest.Mock).mock.calls[0][0].where
    expect(where.kind).toBe('ENGAGEMENT')
  })

  it('asks for the kind it was given', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({ id: 'd2' })
    await activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
    const where = (prisma.disclosureDocument.findFirst as jest.Mock).mock.calls[0][0].where
    expect(where.kind).toBe('NOTICE_OF_PRIVACY_PRACTICES')
  })

  it('names the kind when nothing is seeded, so the operator knows what to seed', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(
      activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
    ).rejects.toThrow(/NOTICE_OF_PRIVACY_PRACTICES/)
  })
})

describe('openSessionWithConsent and the privacy notice', () => {
  const COUNSELORS: Record<string, { id: string; providerType: string; isApproved: boolean }> = {
    'coun-clinical': {
      id: 'coun-clinical',
      providerType: 'CLINICAL_THERAPIST',
      isApproved: true,
    },
    'coun-pastoral': { id: 'coun-pastoral', providerType: 'PASTORAL_COACH', isApproved: true },
    // Approved, credentialed, and has never signed the business associate
    // agreement. Approval and a signed BAA are separate facts, and this
    // counselor exists to keep them separate in the tests too.
    'coun-unsigned': { id: 'coun-unsigned', providerType: 'CLINICAL_THERAPIST', isApproved: true },
  }

  /** Which counselors hold a live signature against the agreement in force. */
  const SIGNED_COUNSELORS = new Set(['coun-clinical'])

  const ENGAGEMENT_BODY: Record<string, string> = {
    CLINICAL_THERAPIST: CLINICAL_DISCLOSURE_V1.body,
    PASTORAL_COACH: PASTORAL_DISCLOSURE_V1.body,
  }

  const NPP_DOC = {
    id: 'npp-1',
    providerType: 'CLINICAL_THERAPIST',
    kind: 'NOTICE_OF_PRIVACY_PRACTICES',
    version: 1,
    title: CLINICAL_NPP_V1.title,
    bodyMarkdown: CLINICAL_NPP_V1.body,
    contentHash: hashDisclosureBody(CLINICAL_NPP_V1.body),
  }

  const BAA_DOC = {
    id: 'baa-doc-1',
    providerType: 'CLINICAL_THERAPIST',
    kind: 'BUSINESS_ASSOCIATE_AGREEMENT',
    version: 1,
    title: MYVOW_BAA_V1.title,
    bodyMarkdown: MYVOW_BAA_V1.body,
    contentHash: hashDisclosureBody(MYVOW_BAA_V1.body),
  }

  function engagementDoc(providerType: string) {
    const body = ENGAGEMENT_BODY[providerType]
    return {
      id: `eng-${providerType}`,
      providerType,
      kind: 'ENGAGEMENT',
      version: 1,
      title: 'Engagement disclosure',
      bodyMarkdown: body,
      contentHash: hashDisclosureBody(body),
    }
  }

  beforeEach(() => {
    jest.clearAllMocks()

    // The transaction body reads the counselor, and so does the gate whenever
    // a caller has no row to hand it, so one implementation serves both.
    const findCounselor = async ({ where }: { where: { id: string } }) =>
      COUNSELORS[where.id] ?? null
    ;(prisma.counselor.findUnique as jest.Mock).mockImplementation(findCounselor)
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where: { providerType: string; kind: string } }) => {
        if (where.kind === 'NOTICE_OF_PRIVACY_PRACTICES') return NPP_DOC
        if (where.kind === 'BUSINESS_ASSOCIATE_AGREEMENT') return BAA_DOC
        return engagementDoc(where.providerType)
      }
    )
    // A signature exists only for the counselors who actually signed. The
    // lookup reads the counterparty out of the where clause rather than
    // answering true for everyone, because answering true for everyone is the
    // exact bug hasLiveBaa's sole-counterparty guard was added to prevent.
    ;(prisma.businessAssociateAgreement.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where: { counselorId?: string } }) =>
        where.counselorId && SIGNED_COUNSELORS.has(where.counselorId) ? { id: 'baa-1' } : null
    )
    // No acknowledgement on file for anyone. This is what makes the pastoral
    // case a real test: if the gate ran unconditionally it would find nothing
    // here and refuse a lane HIPAA does not reach.
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue(null)
    ;(prisma.engagementConsent.create as jest.Mock).mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({ id: 'consent-1', ...data })
    )
    ;(prisma.counselingSession.create as jest.Mock).mockResolvedValue({ id: 'sess-1' })
    ;(prisma.$transaction as jest.Mock).mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          counselor: { findUnique: jest.fn(findCounselor) },
          engagementConsent: prisma.engagementConsent,
          counselingSession: prisma.counselingSession,
        })
    )
  })

  it('refuses a clinical engagement when the notice was never acknowledged', async () => {
    await expect(
      openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-clinical' })
    ).rejects.toMatchObject({ name: 'NppRequiredError' })
    // The gate runs inside the transaction now, on the counselor row the
    // transaction already fetched, so $transaction having been entered proves
    // nothing. What has to hold is that it wrote nothing before aborting --
    // and that stays true however the function is restructured.
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
    expect(prisma.counselingSession.create).not.toHaveBeenCalled()
  })

  // Mirror of the refusal test above: the gate must not only fire when there
  // is nothing to find, it must also get out of the way once an
  // acknowledgement exists. Without this, deleting the gate entirely (or
  // breaking hasActiveNppAcknowledgement so it always returns false) leaves
  // every test in this file green while clinical sessions are refused
  // forever in production.
  it('opens a clinical session once the notice has been acknowledged', async () => {
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where: { disclosureKind?: string } }) =>
        where.disclosureKind === 'NOTICE_OF_PRIVACY_PRACTICES' ? { id: 'npp-ack-1' } : null
    )

    await expect(
      openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-clinical' })
    ).resolves.toMatchObject({
      sessionId: 'sess-1',
      consent: expect.objectContaining({
        subjectId: 'subj-1',
        counselorId: 'coun-clinical',
        providerTypeAtConsent: 'CLINICAL_THERAPIST',
      }),
    })
  })

  // Pastoral coaching is not a covered-entity relationship. Gating it on a
  // HIPAA notice would misstate the law to the member and stop a lane that
  // has no business being stopped.
  it('does not ask a pastoral engagement for the notice', async () => {
    await expect(
      openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-pastoral' })
    ).resolves.toMatchObject({
      sessionId: 'sess-1',
      consent: expect.objectContaining({
        subjectId: 'subj-1',
        counselorId: 'coun-pastoral',
        providerTypeAtConsent: 'PASTORAL_COACH',
      }),
    })
  })

  // A therapist with no agreement on file is not lawfully able to receive PHI
  // through us. Matching them anyway is the moment the exposure is created, so
  // the refusal belongs here rather than in a nightly report.
  //
  // The acknowledgement is put on file first so this test can only fail for
  // the reason it names: with nothing acknowledged the notice gate fires
  // first, and a green assertion would say nothing about the BAA at all.
  it('refuses to open a clinical session with an unsigned counselor', async () => {
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where: { disclosureKind?: string } }) =>
        where.disclosureKind === 'NOTICE_OF_PRIVACY_PRACTICES' ? { id: 'npp-ack-1' } : null
    )

    await expect(
      openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-unsigned' })
    ).rejects.toMatchObject({ name: 'BaaRequiredError' })

    // Same as the notice refusal above: the transaction is entered, and it
    // must abort having written nothing.
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
    expect(prisma.counselingSession.create).not.toHaveBeenCalled()
  })

  // The member's own missing step is the one to report when both are missing.
  // Telling someone their therapist has paperwork outstanding, when what they
  // actually have to do is read a notice, sends them to a page they cannot act
  // on.
  it('reports the notice first when neither the notice nor the agreement is on file', async () => {
    await expect(
      openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-unsigned' })
    ).rejects.toMatchObject({ name: 'NppRequiredError' })
  })

  // Asking the gate about nobody matches the first live agreement in the table
  // and answers true for a party that never signed -- Prisma drops an
  // undefined key from a where clause rather than matching nothing. hasLiveBaa
  // throws on that, so the only thing keeping this lane safe is the gate
  // naming exactly one counterparty.
  it('asks about the counselor being matched, and only that counselor', async () => {
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where: { disclosureKind?: string } }) =>
        where.disclosureKind === 'NOTICE_OF_PRIVACY_PRACTICES' ? { id: 'npp-ack-1' } : null
    )

    await openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-clinical' })

    const where = (prisma.businessAssociateAgreement.findFirst as jest.Mock).mock.calls[0][0].where
    expect(where.counselorId).toBe('coun-clinical')
    expect(where.churchId).toBeUndefined()
    expect(where.revokedAt).toBeNull()
    expect(where.disclosureDocumentId).toBe(BAA_DOC.id)
  })

  // Pastoral coaching is not a covered-entity relationship, so there is no PHI
  // to put under an agreement and nothing to gate. Asking at all would block a
  // lane HIPAA never reaches.
  it('does not ask a pastoral engagement for an agreement', async () => {
    await openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-pastoral' })
    expect(prisma.businessAssociateAgreement.findFirst).not.toHaveBeenCalled()
  })

  // The gate used to SELECT the counselor itself, immediately before the
  // transaction SELECTed the same row with a strict superset of columns. It
  // now reads the row the transaction already has: the tx double has its own
  // findUnique, so the module-level client seeing no call at all is what says
  // the second query is gone.
  it('does not re-query the counselor for the gate', async () => {
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where: { disclosureKind?: string } }) =>
        where.disclosureKind === 'NOTICE_OF_PRIVACY_PRACTICES' ? { id: 'npp-ack-1' } : null
    )

    await openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-clinical' })

    expect(prisma.counselor.findUnique).not.toHaveBeenCalled()
  })
})

/**
 * The gate on its own, for the callers that have no counselor row to hand it.
 *
 * The four payment routes reach it this way, and an id from a request body can
 * name a counselor that does not exist.
 */
describe('requireClinicalGates without a counselor row', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ;(prisma.counselor.findUnique as jest.Mock).mockResolvedValue(null)
  })

  // It used to read providerType off an optional chain, so an id matching
  // nothing was silently "not clinical" and skipped both gates. In
  // openSessionWithConsent the transaction's own !counselor throw hid that; a
  // route calling the gate directly has no such backstop.
  it('refuses an id that resolves to no counselor rather than skipping itself', async () => {
    await expect(
      requireClinicalGates({ counselorId: 'coun-ghost', subjectId: 'subj-1' })
    ).rejects.toThrow(/Unknown counselor/)
  })
})
