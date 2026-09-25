import { hashDisclosureBody } from '@/lib/consent'
import { CLINICAL_NPP_V1 } from '@/lib/npp-text'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    disclosureDocument: { findFirst: jest.fn() },
    engagementConsent: { create: jest.fn(), findFirst: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { recordNppAcknowledgement, hasActiveNppAcknowledgement } from '@/lib/consent'

const body = CLINICAL_NPP_V1.body
const doc = {
  id: 'npp-1',
  providerType: 'CLINICAL_THERAPIST',
  kind: 'NOTICE_OF_PRIVACY_PRACTICES',
  version: 1,
  title: CLINICAL_NPP_V1.title,
  bodyMarkdown: body,
  contentHash: hashDisclosureBody(body),
}

beforeEach(() => jest.clearAllMocks())

describe('recordNppAcknowledgement', () => {
  it('writes a notice acknowledgement with no counselor', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.create as jest.Mock).mockResolvedValue({ id: 'a1' })

    await recordNppAcknowledgement({ subjectId: 'subj-1', ipAddress: '1.2.3.4', userAgent: 'jest' })

    const arg = (prisma.engagementConsent.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.counselorId).toBeNull()
    expect(arg.data.disclosureKind).toBe('NOTICE_OF_PRIVACY_PRACTICES')
    expect(arg.data.providerTypeAtConsent).toBe('CLINICAL_THERAPIST')
    expect(arg.data.disclosureContentHash).toBe(doc.contentHash)
    expect(arg.data.ipAddress).toBe('1.2.3.4')
  })

  // An altered body means the text a member would be bound to can no longer be
  // reconstructed. Writing the row anyway would create evidence of nothing.
  it('refuses when the sealed body no longer matches its hash', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' tampered',
    })
    await expect(recordNppAcknowledgement({ subjectId: 'subj-1' })).rejects.toThrow(/altered/)
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
  })
})

describe('hasActiveNppAcknowledgement', () => {
  it('is true only for the version that is active now', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue({ id: 'a1' })
    await expect(hasActiveNppAcknowledgement('subj-1')).resolves.toBe(true)

    const where = (prisma.engagementConsent.findFirst as jest.Mock).mock.calls[0][0].where
    expect(where.disclosureDocumentId).toBe('npp-1')
  })

  it('is false when nothing has been acknowledged', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(hasActiveNppAcknowledgement('subj-1')).resolves.toBe(false)
  })

  // A gate that throws fails the request with a 500 instead of showing the
  // member the notice they need to read.
  it('is false rather than throwing when nothing is seeded', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(hasActiveNppAcknowledgement('subj-1')).resolves.toBe(false)
  })
})
