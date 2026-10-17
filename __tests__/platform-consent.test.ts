import { hashDisclosureBody } from '@/lib/consent'
import { AI_COMPANION_DISCLOSURE_V1 } from '@/lib/disclosure-text'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    disclosureDocument: { findFirst: jest.fn() },
    engagementConsent: { create: jest.fn(), findFirst: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { recordPlatformConsent, hasActivePlatformConsent } from '@/lib/consent'

const body = AI_COMPANION_DISCLOSURE_V1.body
const doc = {
  id: 'doc-1',
  providerType: 'AI_COMPANION',
  version: 1,
  title: AI_COMPANION_DISCLOSURE_V1.title,
  bodyMarkdown: body,
  contentHash: hashDisclosureBody(body),
}

beforeEach(() => jest.clearAllMocks())

describe('recordPlatformConsent', () => {
  it('writes a consent row with no counselor', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.create as jest.Mock).mockResolvedValue({ id: 'c1' })

    await recordPlatformConsent({ subjectId: 'subj-1' })

    const arg = (prisma.engagementConsent.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.counselorId).toBeNull()
    expect(arg.data.providerTypeAtConsent).toBe('AI_COMPANION')
    expect(arg.data.disclosureContentHash).toBe(doc.contentHash)
    expect(arg.data.subjectId).toBe('subj-1')
  })

  it('retains the ip and user agent as evidence', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.create as jest.Mock).mockResolvedValue({ id: 'c1' })

    await recordPlatformConsent({ subjectId: 'subj-1', ipAddress: '1.2.3.4', userAgent: 'jest' })

    const arg = (prisma.engagementConsent.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.ipAddress).toBe('1.2.3.4')
    expect(arg.data.userAgent).toBe('jest')
  })

  it('refuses when the stored body no longer matches its hash', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' tampered',
    })

    await expect(recordPlatformConsent({ subjectId: 'subj-1' })).rejects.toThrow(/altered/i)
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
  })

  it('refuses when no disclosure is active', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(recordPlatformConsent({ subjectId: 'subj-1' })).rejects.toThrow(/No active/i)
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
  })
})

describe('hasActivePlatformConsent', () => {
  it('is false when the subject has not acknowledged the current version', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue(null)
    expect(await hasActivePlatformConsent('subj-1')).toBe(false)
  })

  it('is true when a matching acknowledgement exists', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue({ id: 'c1' })
    expect(await hasActivePlatformConsent('subj-1')).toBe(true)
  })

  // A gate that throws fails the request with a 500 instead of showing the
  // user the document they need to read.
  it('is false, not throwing, when no disclosure is seeded', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    expect(await hasActivePlatformConsent('subj-1')).toBe(false)
  })

  // The stored hash is what the member read. If the document's body has been
  // edited since, an id match alone would bind her to words she never saw.
  it('asks for the hash of the text as it stands now, so an edited body asks again', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue(null)
    await hasActivePlatformConsent('subj-1')
    const arg = (prisma.engagementConsent.findFirst as jest.Mock).mock.calls[0][0]
    expect(arg.where.disclosureContentHash).toBe(hashDisclosureBody(doc.bodyMarkdown))

    // Same row id, body edited in place: the hash asked for moves with it.
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockClear()
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' and one more sentence',
    })
    await hasActivePlatformConsent('subj-1')
    const edited = (prisma.engagementConsent.findFirst as jest.Mock).mock.calls[0][0]
    expect(edited.where.disclosureContentHash).not.toBe(arg.where.disclosureContentHash)
    expect(edited.where.disclosureContentHash).toBe(hashDisclosureBody(body + ' and one more sentence'))
  })

  // The same thing, behaviourally: a consent stored against the original text
  // stops counting the moment the body behind the same row id is edited.
  it('stops counting a consent once the body it was given against has been edited', async () => {
    const stored = { documentId: doc.id, hash: hashDisclosureBody(body) }
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockImplementation(async ({ where }) =>
      where.disclosureDocumentId === stored.documentId && where.disclosureContentHash === stored.hash
        ? { id: 'c1' }
        : null
    )

    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    expect(await hasActivePlatformConsent('subj-1')).toBe(true)

    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' (edited in place)',
    })
    expect(await hasActivePlatformConsent('subj-1')).toBe(false)
  })

  it('looks for consent against the current document, not any document', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue(null)
    await hasActivePlatformConsent('subj-1')
    const arg = (prisma.engagementConsent.findFirst as jest.Mock).mock.calls[0][0]
    expect(arg.where.disclosureDocumentId).toBe('doc-1')
    expect(arg.where.subjectId).toBe('subj-1')
  })
})
