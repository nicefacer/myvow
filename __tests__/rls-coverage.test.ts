/**
 * @jest-environment node
 */
export {} // force module scope: sibling tests declare their own top-level
// names and this file would otherwise collide with them at the
// `tsc --noEmit` global scope.

/**
 * The RLS contract, checked without a database.
 *
 * `npm run db:rls` checks a live database. This checks the things that can go
 * wrong in the contract itself -- a table in two lists at once, a migration
 * that enables a table nobody wrote down, a table in the contract that no
 * migration actually enables -- and the gap-detection logic.
 *
 * The claim being defended: every table in the public schema has row security
 * ENABLEd and FORCEd, and every table that is supposed to carry a policy
 * actually has one. "RLS is on" and "the right rule is enforced" are separate
 * claims, and only the second is worth anything.
 */
import {
  RLS_COVERED_TABLES,
  RLS_ELEVATED_ONLY,
  RLS_EXEMPT_TABLES,
  RLS_POLICY_OWNER,
  RLS_POLICY_PARENT,
  RLS_POLICY_PHASE1,
  RLS_POLICY_SELF,
  RLS_TABLES_WITH_POLICY,
  rlsGaps,
  unaccountedTables,
  type RlsTableState,
} from '@/lib/security/rls-coverage'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const MIGRATIONS_DIR = join(process.cwd(), 'prisma', 'migrations')

/**
 * Replays the migration history and reports the state it leaves behind.
 *
 * Following ALTER TABLE ... RENAME TO is the point. Row security and policies
 * are table metadata, so a rename carries them to the new name and nothing
 * re-enables them afterwards. A scanner that only collected ENABLE lines would
 * go on reporting the dead name, which is what happened when sermons became
 * knowledge_documents: this contract had to keep naming a table the database no
 * longer has in order to stay green, while npm run db:rls went looking for that
 * table and failed. Two checks disagreeing about the same claim is the bug, and
 * replaying the renames is what removes it.
 */
function replayMigrations(): { enabled: Set<string>; withPolicy: Set<string> } {
  const enabled = new Set<string>()
  const withPolicy = new Set<string>()

  // Sorted, because the directory names are timestamp-prefixed and that is the
  // order Prisma applies them in. A rename has to be read after the ENABLE it
  // moves, or it moves nothing.
  const migrations = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

  const carry = (set: Set<string>, from: string, to: string) => {
    if (set.delete(from)) set.add(to)
  }

  for (const name of migrations) {
    let sql: string
    try {
      sql = readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8')
    } catch {
      continue
    }
    // Only real statements, never the prose above them.
    for (const line of sql.split('\n')) {
      const enables = /^\s*ALTER TABLE\s+"([^"]+)"\s+ENABLE\s+ROW LEVEL SECURITY/i.exec(line)
      if (enables) {
        enabled.add(enables[1])
        continue
      }
      const policy = /^\s*CREATE POLICY\s+\S+\s+ON\s+"([^"]+)"/i.exec(line)
      if (policy) {
        withPolicy.add(policy[1])
        continue
      }
      const rename = /^\s*ALTER TABLE\s+"([^"]+)"\s+RENAME TO\s+"([^"]+)"/i.exec(line)
      if (rename) {
        carry(enabled, rename[1], rename[2])
        carry(withPolicy, rename[1], rename[2])
      }
    }
  }

  return { enabled, withPolicy }
}

/** Every table row security is on for once every migration has run. */
function tablesEnabledByMigrations(): Set<string> {
  return replayMigrations().enabled
}

/** Every table that carries a policy once every migration has run. */
function tablesWithPolicyInMigrations(): Set<string> {
  return replayMigrations().withPolicy
}

function state(partial: Partial<RlsTableState> & { table: string }): RlsTableState {
  return { enabled: true, forced: true, policies: 1, ...partial }
}

const GROUPS: Array<[string, readonly string[]]> = [
  ['PHASE1', RLS_POLICY_PHASE1],
  ['SELF', RLS_POLICY_SELF],
  ['OWNER', RLS_POLICY_OWNER],
  ['PARENT', RLS_POLICY_PARENT],
  ['ELEVATED_ONLY', RLS_ELEVATED_ONLY],
]

describe('RLS coverage contract', () => {
  it('puts every table in exactly one group', () => {
    const seen = new Map<string, string>()
    const duplicates: string[] = []
    for (const [name, tables] of GROUPS) {
      for (const t of tables) {
        if (seen.has(t)) duplicates.push(`${t} (in ${seen.get(t)} and ${name})`)
        else seen.set(t, name)
      }
    }
    expect(duplicates).toEqual([])
  })

  it('never lists an exempt table as covered', () => {
    const both = RLS_COVERED_TABLES.filter((t) =>
      (RLS_EXEMPT_TABLES as readonly string[]).includes(t)
    )
    expect(both).toEqual([])
  })

  it('covers exactly the tables the migrations enable', () => {
    const enabled = tablesEnabledByMigrations()

    // A migration enabled something the contract does not know about.
    const missingFromContract = [...enabled].filter(
      (t) => !(RLS_COVERED_TABLES as readonly string[]).includes(t)
    )
    expect(missingFromContract).toEqual([])

    // The contract claims a table no migration enables.
    const claimedButNeverEnabled = RLS_COVERED_TABLES.filter((t) => !enabled.has(t))
    expect(claimedButNeverEnabled).toEqual([])
  })

  it('gives a policy to every table that is supposed to have one', () => {
    const withPolicy = tablesWithPolicyInMigrations()
    const promisedButBare = RLS_TABLES_WITH_POLICY.filter((t) => !withPolicy.has(t))
    expect(promisedButBare).toEqual([])
  })

  it('creates no policy for a table listed as elevated-only', () => {
    // An elevated-only table denies the restricted role precisely BECAUSE it
    // has no permissive policy. A policy appearing here would quietly undo
    // that, so the lists and the SQL have to agree.
    const withPolicy = tablesWithPolicyInMigrations()
    const unexpected = RLS_ELEVATED_ONLY.filter((t) => withPolicy.has(t))
    expect(unexpected).toEqual([])
  })

  it('covers all 237 application tables', () => {
    // A hard number on purpose. A new table reaching the database without a
    // decision about row security fails here, and this line is the only thing
    // that catches it.
    //
    // 212, then the knowledge acquisition network added fifteen, the member
    // corpus preference that wired it into the answer path added one, and
    // 20261118120000_theological_source_comparison added nine.
    //
    // This line has now conflicted on every merge between those features, and
    // each time for the same reason: each side counted its own tables and not
    // the other's. That is the assertion working, not failing. Anyone adding a
    // table has to come here and do the arithmetic by hand, which is cheaper
    // than finding out later that a table shipped with no row security.
    expect(RLS_COVERED_TABLES.length).toBe(237)
  })
})

describe('rlsGaps', () => {
  it('is silent when every covered table is enabled, forced and policed', () => {
    const rows = RLS_COVERED_TABLES.map((table) => state({ table }))
    expect(rlsGaps(rows)).toEqual([])
  })

  it('reports a table missing from the schema', () => {
    expect(rlsGaps([], ['journal_entries'], [])).toEqual([
      { table: 'journal_entries', problem: 'table not found in the public schema' },
    ])
  })

  it('reports row security switched off', () => {
    const rows = [state({ table: 'journal_entries', enabled: false, forced: false })]
    expect(rlsGaps(rows, ['journal_entries'], [])).toEqual([
      { table: 'journal_entries', problem: 'row level security is not ENABLEd' },
    ])
  })

  it('reports ENABLE without FORCE, which leaves the table owner exempt', () => {
    const rows = [state({ table: 'wallets', forced: false })]
    expect(rlsGaps(rows, ['wallets'], [])).toEqual([
      { table: 'wallets', problem: 'row level security is ENABLEd but not FORCEd' },
    ])
  })

  it('reports a table that should carry a policy but has none', () => {
    const rows = [state({ table: 'wallets', policies: 0 })]
    expect(rlsGaps(rows, ['wallets'], ['wallets'])).toEqual([
      { table: 'wallets', problem: 'has row security but no policy, so it denies everyone' },
    ])
  })

  it('accepts a policy-less table that is meant to be elevated-only', () => {
    const rows = [state({ table: 'scripture_verses', policies: 0 })]
    expect(rlsGaps(rows, ['scripture_verses'], [])).toEqual([])
  })
})

describe('unaccountedTables', () => {
  it('flags a table the contract says nothing about', () => {
    const rows = [state({ table: 'brand_new_table', enabled: false })]
    expect(unaccountedTables(rows, [], [])).toEqual(['brand_new_table'])
  })

  it('ignores the exempt migration bookkeeping table', () => {
    const rows = [state({ table: '_prisma_migrations', enabled: false })]
    expect(unaccountedTables(rows, [], RLS_EXEMPT_TABLES)).toEqual([])
  })

  it('ignores a covered table', () => {
    const rows = [state({ table: 'wallets' })]
    expect(unaccountedTables(rows)).toEqual([])
  })
})
