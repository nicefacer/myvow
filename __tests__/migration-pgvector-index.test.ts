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

  it('REGRESSION: no migration drops the index', () => {
    const dropping = migrations()
      .filter(({ sql }) => new RegExp(`DROP\\s+INDEX[^;]*${INDEX}`, 'i').test(sql))
      .map(({ name }) => name)
    expect(dropping).toEqual([])
  })

  it('is created exactly once, as ivfflat with cosine distance', () => {
    const creating = migrations().filter(({ sql }) =>
      new RegExp(`CREATE\\s+INDEX\\s+"${INDEX}"`, 'i').test(sql)
    )
    expect(creating.map(({ name }) => name)).toEqual(['20260909000000_add_sermon_ingestion'])
    expect(creating[0].sql.replace(/\s+/g, ' ')).toContain(
      `CREATE INDEX "${INDEX}" ON "sermon_chunks" USING ivfflat ("embedding" vector_cosine_ops) WITH (lists = 100);`
    )
  })
})
