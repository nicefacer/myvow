/**
 * Makes a document indexable, the way a real upload does.
 *
 * Task 10 put two gates in front of indexing, both enforced by a trigger on
 * the chunk table: the uploader's rights grant must permit AI processing and
 * be live, and an administrator must have approved the document. A fixture
 * that creates a document and then writes a chunk now has to satisfy both --
 * which is the gate working, not a nuisance, and is why this helper exists
 * rather than the gate being relaxed for tests.
 *
 * Suites call it after creating a document. It is deliberately the smallest
 * thing that makes a document indexable: anything a test wants to vary about
 * the grant, it sets itself.
 */
export async function makeIndexable(
  prisma: {
    knowledgeDocument: { update: (args: Record<string, unknown>) => Promise<unknown> }
    documentRightsGrant: { upsert: (args: Record<string, unknown>) => Promise<unknown> }
  },
  documentId: string
): Promise<void> {
  await prisma.knowledgeDocument.update({
    where: { id: documentId },
    data: { reviewStatus: 'APPROVED' },
  })
  const grant = {
    grantedByUserId: 'usr_fixture',
    termsText: 'fixture terms',
    termsSha256: 'f'.repeat(64),
    termsVersion: 1,
    aiProcessingPermitted: true,
  }
  await prisma.documentRightsGrant.upsert({
    where: { documentId },
    create: { documentId, ...grant },
    update: grant,
  })
}
