import fs from 'fs'
import path from 'path'

/**
 * The pgvector index on document_chunks lives only in a migration: Prisma's
 * @@index cannot express ivfflat, so `prisma migrate diff` proposes dropping it
 * on every run and the drop has to be removed from each generated file by hand.
 *
 * `npm run db:check` ignores that statement on purpose (it is expected in a
 * diff), which means it can never notice one left inside a migration file.
 * One was: 20260915183425_add_b2b_analytics shipped with the drop, was applied,
 * and the dev database lost the index with nothing failing. Semantic search
 * over sermons then fell back to a sequential scan, silently.
 *
 * This reads the migration files themselves, which is the only place the
 * mistake is visible before deploy.
 *
 * A DROP is only wrong when it is UNPAIRED. 20260921140000_embedding_dim_384
 * legitimately drops the index and recreates it in the same file, to move the
 * column from vector(1536) to vector(384) for the self-hosted embedding model.
 * The invariant these tests protect is therefore not "never drop it" but "no
 * migration may leave it dropped": every DROP of this index must be followed by
 * a CREATE of it within the same migration, and the history must create it at
 * least once. That still catches the original bug -- a stray DROP with no
 * matching CREATE -- while allowing a deliberate re-index.
 */

const MIGRATIONS_DIR = path.join(process.cwd(), 'prisma', 'migrations')
/**
 * The index has had two names.
 *
 * 20261122140000 renamed sermon_chunks to document_chunks and the index with
 * it, so every migration before that point names it the old way and every one
 * after names it the new way. Both are the same index, and the invariant
 * below -- no migration may leave it dropped -- has to hold across the rename.
 *
 * The migrations themselves are untouched: a migration describes the schema
 * at ITS point in history, and rewriting one to use a name that did not exist
 * yet would make the history a lie.
 */
const INDEX_NAMES = ['sermon_chunks_embedding_idx', 'document_chunks_embedding_idx'] as const
const INDEX = 'document_chunks_embedding_idx'
const ANY_INDEX = `(?:${INDEX_NAMES.join('|')})`

/** Every migration.sql, with SQL line comments removed. */
function migrations(): { name: string; sql: string }[] {
  return fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const raw = fs.readFileSync(path.join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8')
      // Header comments in several migrations quote the stripped statement to
      // explain why it is absent; only executable SQL counts.
      const sql = raw
        .split(/\r?\n/)
        .map((line) => line.replace(/--.*$/, ''))
        .join('\n')
      return { name, sql }
    })
}

describe('document_chunks pgvector index', () => {
  it('finds the migration history', () => {
    // Guards the tests below against passing because nothing was read.
    expect(migrations().length).toBeGreaterThan(40)
  })

  const DROP = new RegExp(`DROP\\s+INDEX[^;]*${ANY_INDEX}`, 'i')
  const CREATE = new RegExp(`CREATE\\s+INDEX\\s+"${ANY_INDEX}"`, 'i')

  it('REGRESSION: no migration leaves the index dropped', () => {
    // A migration that drops the index must recreate it in the same file. An
    // unpaired drop -- the original bug -- fails here; a drop-then-recreate does
    // not, because it never leaves the database without the index.
    const unpaired = migrations()
      .filter(({ sql }) => DROP.test(sql) && !CREATE.test(sql))
      .map(({ name }) => name)
    expect(unpaired).toEqual([])
  })

  it('ends the history with the index present', () => {
    // Whatever the last migration to touch the index does, it must be a CREATE,
    // not a DROP -- otherwise the deployed database has no index.
    const touching = migrations().filter(({ sql }) => DROP.test(sql) || CREATE.test(sql))
    expect(touching.length).toBeGreaterThan(0)
    const last = touching[touching.length - 1]
    expect(CREATE.test(last.sql)).toBe(true)
  })

  it('is always created as ivfflat with cosine distance', () => {
    const creating = migrations().filter(({ sql }) => CREATE.test(sql))
    // Created at least once (the original ingestion migration), and every
    // create -- including a re-index -- uses the same method and opclass, so
    // retrieval behaves identically at any vector width.
    expect(creating.map(({ name }) => name)).toContain('20260909000000_add_sermon_ingestion')
    // Matched as a pattern rather than a literal because the index and its
    // table were renamed partway through the history. The method, the opclass
    // and the list count are what must not vary: they are what make retrieval
    // behave identically at any vector width.
    const SHAPE = new RegExp(
      `CREATE INDEX "${ANY_INDEX}" ON "(?:sermon_chunks|document_chunks)" ` +
        `USING ivfflat \\("embedding" vector_cosine_ops\\) WITH \\(lists = 100\\);`,
      'i'
    )
    for (const { name, sql } of creating) {
      expect({ name, shaped: SHAPE.test(sql.replace(/\s+/g, ' ')) }).toEqual({ name, shaped: true })
    }
  })
})
