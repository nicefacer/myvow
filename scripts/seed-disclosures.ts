/**
 * Seeds the disclosure documents.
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
  AI_COMPANION_DISCLOSURE_VERSIONS,
} from '../src/lib/disclosure-text'
import { CLINICAL_NPP_VERSIONS } from '../src/lib/npp-text'
import { MYVOW_BAA_VERSIONS } from '../src/lib/baa-text'

const prisma = new PrismaClient()

const SEEDS: {
  providerType: ProviderType
  kind: DisclosureKind
  version: number
  doc: { title: string; body: string; effectiveFrom?: Date }
}[] = [
  { providerType: 'CLINICAL_THERAPIST', kind: 'ENGAGEMENT', version: 1, doc: CLINICAL_DISCLOSURE_V1 },
  { providerType: 'PASTORAL_COACH', kind: 'ENGAGEMENT', version: 1, doc: PASTORAL_DISCLOSURE_V1 },
  // Every AI-companion version, from the registry. activeDisclosureFor takes
  // the highest version, so seeding a later one retires the earlier from use
  // without deleting it -- consents already recorded against v1 or v2 keep
  // pointing at text that still reconstructs. v2 named the assistant; v3
  // corrected the marketplace and safety sections.
  //
  // Derived rather than named, for the same reason as the NPP and BAA below:
  // consent.test.ts pins a hash for every registry entry, so a version seeded
  // from here cannot escape the pin, and an in-place edit to v3 fails it.
  ...AI_COMPANION_DISCLOSURE_VERSIONS.map((doc) => ({
    providerType: 'AI_COMPANION' as ProviderType,
    kind: 'ENGAGEMENT' as DisclosureKind,
    version: doc.version,
    doc,
  })),
  // The NPP is scoped to the clinical lane only. It is a separate kind from the
  // engagement disclosure above, not a replacement for it: a member reads the
  // engagement disclosure before connecting and acknowledges the NPP before a
  // session. Widening its text to the whole platform would pull ChatRestore,
  // coaching, courses and community into HIPAA.
  //
  // Derived from the registry rather than naming a version constant, so that a
  // new version cannot be seeded without also being picked up by the test suite
  // that iterates the same registry. Naming CLINICAL_NPP_V1 here was the gap: a
  // widened v2 could be added to this list and shipped while every assertion in
  // the suite still described v1.
  ...CLINICAL_NPP_VERSIONS.map((doc) => ({
    providerType: 'CLINICAL_THERAPIST' as ProviderType,
    kind: 'NOTICE_OF_PRIVACY_PRACTICES' as DisclosureKind,
    version: doc.version,
    doc,
  })),
  // The BAA faces the other way from everything above it. The other documents
  // are shown to a member before they receive a service; this one is signed by
  // the provider before they deliver one, and signBaa refuses to record a
  // signature when it is missing. Nothing here is member-facing, which is why
  // it is a separate kind rather than another clinical engagement version.
  //
  // Derived from the registry for the same reason the NPP is: a version that
  // could be seeded by name would be a version the suite iterating that
  // registry never sees.
  ...MYVOW_BAA_VERSIONS.map((doc) => ({
    providerType: 'CLINICAL_THERAPIST' as ProviderType,
    kind: 'BUSINESS_ASSOCIATE_AGREEMENT' as DisclosureKind,
    version: doc.version,
    doc,
  })),
]

async function main() {
  let drift = false

  for (const { providerType, kind, version, doc } of SEEDS) {
    const existing = await prisma.disclosureDocument.findUnique({
      where: { providerType_kind_version: { providerType, kind, version } },
    })
    if (existing) {
      const storedHash = hashDisclosureBody(existing.bodyMarkdown)
      const sourceHash = hashDisclosureBody(doc.body)
      console.log(`${providerType} ${kind} v${version} already seeded, leaving it alone`)

      // Three different failures, and only the first was ever checked.
      //
      // Stored-body drift means the row was edited straight in the database and
      // no longer reconstructs to its own hash; openSessionWithConsent
      // refuses to bind anyone to it.
      //
      // Source drift means the constant was edited in place instead of a v2
      // being added -- one line, and nothing else in the repo objects, because
      // the only other guard is a hash literal in the test suite that the same
      // developer would update to make the build green again. This script is the
      // one place holding both the constant and the sealed row, so it is the
      // only place that can catch it, and it stayed silent while the database
      // served text no constant reproduced.
      if (storedHash !== existing.contentHash) {
        drift = true
        console.error(
          `  *** DRIFT: stored body no longer matches its own hash (row says ${existing.contentHash}, body hashes to ${storedHash}). The row was edited in the database. ***`
        )
      }
      if (sourceHash !== existing.contentHash) {
        drift = true
        console.error(
          `  *** DRIFT: the source constant no longer matches the sealed row (row says ${existing.contentHash}, constant hashes to ${sourceHash}). A sealed body was edited in place; the fix is a new version, never an edit. ***`
        )
      }
      // Title drift is invisible to both checks above, because contentHash
      // covers the body only. A retitled sealed document passed silently:
      // "Notice of Privacy Practices" quietly becoming something else is a
      // different document to the member reading it and to anyone later asked
      // what they were shown, even with every word of the body identical.
      if (doc.title !== existing.title) {
        drift = true
        console.error(
          `  *** DRIFT: the source title no longer matches the sealed row (row says "${existing.title}", constant says "${doc.title}"). A sealed title was edited in place; the fix is a new version, never an edit. ***`
        )
      }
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

  // Exit non-zero so drift fails a pipeline that runs the seed, rather than
  // scrolling past in a log nobody reads.
  if (drift) {
    console.error('\nDrift detected. Members may be acknowledging text that no constant reproduces.')
    process.exitCode = 1
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
