/**
 * Ensures the WEB edition is registered before a suite seeds verses under it.
 *
 * scripture_verses carries a foreign key to scripture_translations, so a verse
 * cannot be stored under an edition nobody registered. The migration inserts
 * the WEB row, which is enough in a fresh database -- but
 * __tests__/analytics-queries.integration.test.ts truncates every table in
 * public to make its aggregate assertions hermetic, and any suite running
 * after it starts from nothing.
 *
 * That truncate already removed the seeded verses; what is new is that it also
 * removes the row those verses point at, so re-seeding now fails outright
 * rather than quietly succeeding. Suites that seed scripture call this first
 * and stop depending on the order jest happens to pick.
 *
 * Deliberately an upsert of exactly the migration's row: the checksum and the
 * approval are what the production registry asserts, and a fixture that
 * registered WEB as something else would be testing a different edition.
 */
export const WEB_CORPUS_SHA256 =
  'b84d223aa6fd5dd242d7ec4b625f67351809743904d70b978b14c8a8b73a9465'

/** Takes the suite's own client, since each repoints DATABASE_URL itself. */
export async function ensureWebEdition(prisma: {
  scriptureTranslation: {
    upsert: (args: Record<string, unknown>) => Promise<unknown>
  }
}): Promise<void> {
  const row = {
    name: 'World English Bible',
    canon: 'PROTESTANT',
    language: 'en',
    isPublicDomain: true,
    licenseNote: 'Public domain. World English Bible, eBible.org.',
    corpusSha256: WEB_CORPUS_SHA256,
    reviewStatus: 'APPROVED',
    isAvailable: true,
  }
  await prisma.scriptureTranslation.upsert({
    where: { code: 'WEB' },
    create: { code: 'WEB', ...row },
    update: row,
  })
}
