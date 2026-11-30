import fs from 'fs'
import path from 'path'

/**
 * The pgvector index on sermon_chunks lives only in a migration: Prisma's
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
const INDEX = 'sermon_chunks_embedding_idx'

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

describe('sermon_chunks pgvector index', () => {
  it('finds the migration history', () => {
    // Guards the tests below against passing because nothing was read.
    expect(migrations().length).toBeGreaterThan(40)
  })

  const DROP = new RegExp(`DROP\\s+INDEX[^;]*${INDEX}`, 'i')
  const CREATE = new RegExp(`CREATE\\s+INDEX\\s+"${INDEX}"`, 'i')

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

  /** The text of each CREATE INDEX statement for this index, up to its semicolon. */
  const createStatements = (sql: string): string[] =>
    (sql.match(new RegExp(`CREATE\\s+INDEX\\s+"${INDEX}"[^;]*;`, 'gi')) ?? []).map((s) =>
      s.replace(/\s+/g, ' ')
    )

  it('is always created with cosine distance, and now as HNSW', () => {
    const creating = migrations().filter(({ sql }) => CREATE.test(sql))
    expect(creating.map(({ name }) => name)).toContain('20260909000000_add_sermon_ingestion')

    // Every create statement, at any point in the history, uses the cosine
    // opclass, so stored and query vectors are always compared the same way.
    // Scoped to the statement itself, not the file.
    for (const { name, sql } of creating) {
      const statements = createStatements(sql)
      expect({ name, count: statements.length > 0 }).toEqual({ name, count: true })
      for (const statement of statements) {
        expect({ name, statement, cosine: /vector_cosine_ops/i.test(statement) }).toEqual({
          name,
          statement,
          cosine: true,
        })
      }
    }

    // The live index is the last statement created, and it is HNSW: ivfflat at
    // the default probes = 1 scanned a single list of 100, which capped
    // first-stage recall and therefore capped reranking.
    const live = createStatements(creating[creating.length - 1].sql).pop() as string
    expect(live).toMatch(/USING hnsw \("embedding" vector_cosine_ops\)/i)
  })
})
