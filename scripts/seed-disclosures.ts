/**
 * Seeds version 1 disclosures.
 *
 * Idempotent: an existing (providerType, kind, version) is left alone rather
 * than updated. Editing a document users have already acknowledged would break the
 * evidentiary chain -- their consent points at the hash of what they read.
 * Revising means adding a v2 constant and seeding a new row.
 *
 *   npm run disclosures:seed
 */
import './load-env'
import { PrismaClient, type ProviderType, type DisclosureKind } from '@prisma/client'
import { hashDisclosureBody } from '../src/lib/consent'
import {
  CLINICAL_DISCLOSURE_V1,
  PASTORAL_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V2,
} from '../src/lib/disclosure-text'
import { CLINICAL_NPP_V1 } from '../src/lib/npp-text'

const prisma = new PrismaClient()

const SEEDS: {
  providerType: ProviderType
  kind: DisclosureKind
  version: number
  doc: { title: string; body: string; effectiveFrom?: Date }
}[] = [
  { providerType: 'CLINICAL_THERAPIST', kind: 'ENGAGEMENT', version: 1, doc: CLINICAL_DISCLOSURE_V1 },
  { providerType: 'PASTORAL_COACH', kind: 'ENGAGEMENT', version: 1, doc: PASTORAL_DISCLOSURE_V1 },
  { providerType: 'AI_COMPANION', kind: 'ENGAGEMENT', version: 1, doc: AI_COMPANION_DISCLOSURE_V1 },
  // v2 names the assistant. activeDisclosureFor takes the highest version, so
  // seeding this retires v1 from use without deleting it -- consents already
  // recorded against v1 keep pointing at text that still reconstructs.
  { providerType: 'AI_COMPANION', kind: 'ENGAGEMENT', version: 2, doc: AI_COMPANION_DISCLOSURE_V2 },
  // The NPP is scoped to the clinical lane only. It is a separate kind from the
  // engagement disclosure above, not a replacement for it: a member reads the
  // engagement disclosure before connecting and acknowledges the NPP before a
  // session. Widening its text to the whole platform would pull ChatRestore,
  // coaching, courses and community into HIPAA.
  {
    providerType: 'CLINICAL_THERAPIST',
    kind: 'NOTICE_OF_PRIVACY_PRACTICES',
    version: 1,
    doc: CLINICAL_NPP_V1,
  },
]

async function main() {
  for (const { providerType, kind, version, doc } of SEEDS) {
    const existing = await prisma.disclosureDocument.findUnique({
      where: { providerType_kind_version: { providerType, kind, version } },
    })
    if (existing) {
      const drifted = hashDisclosureBody(existing.bodyMarkdown) !== existing.contentHash
      console.log(
        `${providerType} ${kind} v${version} already seeded, leaving it alone` +
          (drifted ? '  *** WARNING: stored body no longer matches its hash ***' : '')
      )
      continue
    }

    await prisma.disclosureDocument.create({
      data: {
        providerType,
        kind,
        version,
        title: doc.title,
        bodyMarkdown: doc.body,
        contentHash: hashDisclosureBody(doc.body),
        // A document that prints its own effective date has to carry it, or
        // seeding it on a later day puts the text and the column -- which
        // activeDisclosureFor filters on -- out of step. Documents that print
        // no date keep the old seed-time default.
        effectiveFrom: doc.effectiveFrom ?? new Date(),
      },
    })
    console.log(`seeded ${providerType} ${kind} v${version}`)
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
