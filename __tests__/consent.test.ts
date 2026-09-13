import { hashDisclosureBody } from '@/lib/consent'
import {
  CLINICAL_DISCLOSURE_V1,
  PASTORAL_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V2,
} from '@/lib/disclosure-text'
import { CLINICAL_NPP_V1 } from '@/lib/npp-text'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    disclosureDocument: { findFirst: jest.fn() },
    engagementConsent: { findFirst: jest.fn(), create: jest.fn() },
    counselor: { findUnique: jest.fn() },
    counselingSession: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}))

import { prisma } from '@/lib/prisma'
import { activeDisclosureFor, openSessionWithConsent } from '@/lib/consent'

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
  }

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

    // Both the pre-transaction gate and the transaction body read the
    // counselor, so one implementation serves both.
    const findCounselor = async ({ where }: { where: { id: string } }) =>
      COUNSELORS[where.id] ?? null
    ;(prisma.counselor.findUnique as jest.Mock).mockImplementation(findCounselor)
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where: { providerType: string; kind: string } }) =>
        where.kind === 'NOTICE_OF_PRIVACY_PRACTICES' ? NPP_DOC : engagementDoc(where.providerType)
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
    expect(prisma.$transaction).not.toHaveBeenCalled()
    // $transaction not running is necessary but not sufficient: pin the write
    // itself so a future restructuring that moves the create() outside the
    // transaction cannot re-open this lane without failing here too.
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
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
})
