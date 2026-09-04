/**
 * Seeds version 1 disclosures.
 *
 * Idempotent: an existing (providerType, version) is left alone rather than
 * updated. Editing a document users have already acknowledged would break the
 * evidentiary chain -- their consent points at the hash of what they read.
 * Revising means adding a v2 constant and seeding a new row.
 *
 *   npm run disclosures:seed
 */
import './load-env'
import { PrismaClient, type ProviderType } from '@prisma/client'
import { hashDisclosureBody } from '../src/lib/consent'
import {
  CLINICAL_DISCLOSURE_V1,
  PASTORAL_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V1,
} from '../src/lib/disclosure-text'

const prisma = new PrismaClient()

const SEEDS: { providerType: ProviderType; doc: { title: string; body: string } }[] = [
  { providerType: 'CLINICAL_THERAPIST', doc: CLINICAL_DISCLOSURE_V1 },
  { providerType: 'PASTORAL_COACH', doc: PASTORAL_DISCLOSURE_V1 },
  { providerType: 'AI_COMPANION', doc: AI_COMPANION_DISCLOSURE_V1 },
]

async function main() {
  for (const { providerType, doc } of SEEDS) {
    const existing = await prisma.disclosureDocument.findUnique({
      where: { providerType_version: { providerType, version: 1 } },
    })
    if (existing) {
      const drifted = hashDisclosureBody(existing.bodyMarkdown) !== existing.contentHash
      console.log(
        `${providerType} v1 already seeded, leaving it alone` +
          (drifted ? '  *** WARNING: stored body no longer matches its hash ***' : '')
      )
      continue
    }

    await prisma.disclosureDocument.create({
      data: {
        providerType,
        version: 1,
        title: doc.title,
        bodyMarkdown: doc.body,
        contentHash: hashDisclosureBody(doc.body),
        effectiveFrom: new Date(),
      },
    })
    console.log(`seeded ${providerType} v1`)
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
