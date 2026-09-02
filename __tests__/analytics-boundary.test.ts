import fs from 'fs'
import path from 'path'
import {
  READABLE_COLUMNS,
  PHI_NAME_PATTERNS,
  isReadable,
  assertReadable,
} from '@/lib/analytics/readable'
import {
  MIN_COHORT_SIZE,
  suppressSmallCells,
  type Bucket,
} from '@/lib/analytics/suppression'

function schemaText(): string {
  return fs.readFileSync(path.join(process.cwd(), 'prisma', 'schema.prisma'), 'utf8')
}

/** The columns declared inside one model block. */
function columnsOf(model: string): string[] {
  const block = schemaText().match(new RegExp(`^model\\s+${model}\\s*\\{([\\s\\S]*?)^\\}`, 'm'))
  if (!block) return []
  return [...block[1].matchAll(/^\s{2}(\w+)\s+\S/gm)].map((m) => m[1])
}

describe('the allowlist cannot reach PHI', () => {
  // THE test for this subsystem. It fails on a column somebody adds later
  // without thinking, which is the realistic way this boundary gets breached
  // -- not by someone deliberately querying a transcript.
  it('REGRESSION: no readable column matches a PHI-bearing name pattern', () => {
    const offenders: string[] = []
    for (const [model, columns] of Object.entries(READABLE_COLUMNS)) {
      for (const column of columns) {
        if (PHI_NAME_PATTERNS.some((p) => p.test(column))) {
          offenders.push(`${model}.${column}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  // A pseudonymous identifier is still an identifier under Safe Harbor,
  // §164.514(b)(2)(R). It may be grouped on inside a query; it may never be
  // emitted.
  it('REGRESSION: subjectId is never readable as an output column', () => {
    for (const columns of Object.values(READABLE_COLUMNS)) {
      expect(columns).not.toContain('subjectId')
    }
  })

  it('REGRESSION: no encrypted column is readable', () => {
    for (const [model, columns] of Object.entries(READABLE_COLUMNS)) {
      for (const column of columns) {
        expect(`${model}.${column}`).not.toMatch(/encrypted/i)
      }
    }
  })

  it('every allowlisted column actually exists in the schema', () => {
    const missing: string[] = []
    for (const [model, columns] of Object.entries(READABLE_COLUMNS)) {
      const actual = columnsOf(model)
      expect(actual.length).toBeGreaterThan(0)
      for (const column of columns) {
        if (!actual.includes(column)) missing.push(`${model}.${column}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('does not allowlist the models that exist only to hold PHI', () => {
    for (const model of [
      'UserPhi',
      'CounselingMessage',
      'JournalEntry',
      'CaseNote',
      'AiChatMessage',
      'Sermon',
      'SermonChunk',
    ]) {
      expect(READABLE_COLUMNS).not.toHaveProperty(model)
    }
  })
})

describe('isReadable', () => {
  it('permits an allowlisted column', () => {
    expect(isReadable('EscrowTransaction', 'status')).toBe(true)
  })

  it('refuses a column on an allowlisted model that was not listed', () => {
    // Per column, not per model: a new column on a readable model is excluded
    // by default rather than inherited.
    expect(isReadable('EscrowTransaction', 'gatewayPaymentRef')).toBe(false)
  })

  it('refuses every column on a model that is not allowlisted', () => {
    expect(isReadable('CounselingMessage', 'id')).toBe(false)
  })

  it('assertReadable throws, naming what was refused', () => {
    expect(() => assertReadable('CounselingMessage', 'content')).toThrow(/CounselingMessage/)
  })
})

describe('small-cell suppression', () => {
  const big: Bucket = { key: 'big', count: 40 }

  it('uses a defensible floor', () => {
    // HHS uses 11 for its own public releases. Borrowing a threshold someone
    // else already defended beats inventing one.
    expect(MIN_COHORT_SIZE).toBe(11)
  })

  it('passes buckets at or above the floor through unchanged', () => {
    const out = suppressSmallCells([big, { key: 'other', count: MIN_COHORT_SIZE }])
    expect(out.every((b) => !b.suppressed)).toBe(true)
    expect(out.find((b) => b.key === 'big')?.count).toBe(40)
  })

  // A count of one is that person's record with COUNT() wrapped round it.
  it('REGRESSION: a cohort of one is never emitted', () => {
    const out = suppressSmallCells([big, { key: 'alone', count: 1 }, { key: 'third', count: 30 }])
    const alone = out.find((b) => b.key === 'alone')
    expect(alone?.suppressed).toBe(true)
    expect(alone?.count).toBeNull()
  })

  // Suppressing one cell while its siblings and the total remain lets the
  // suppressed value be recovered by subtraction. This is the step naive
  // implementations skip, and it is why they leak.
  it('REGRESSION: suppresses a second bucket, so the first is not recoverable by subtraction', () => {
    const out = suppressSmallCells([
      { key: 'a', count: 100 },
      { key: 'b', count: 50 },
      { key: 'small', count: 2 },
    ])
    expect(out.filter((b) => b.suppressed).length).toBeGreaterThanOrEqual(2)
  })

  it('suppresses everything when too few buckets survive to hide one', () => {
    const out = suppressSmallCells([{ key: 'a', count: 3 }, { key: 'b', count: 4 }])
    expect(out.every((b) => b.suppressed)).toBe(true)
  })

  it('marks suppression visibly rather than dropping the row', () => {
    const out = suppressSmallCells([big, { key: 'small', count: 1 }, { key: 'c', count: 25 }])
    // The reader can see something was withheld; a missing row would read as
    // "none", which is a different and wrong answer.
    expect(out.map((b) => b.key)).toContain('small')
  })

  it('handles an empty input', () => {
    expect(suppressSmallCells([])).toEqual([])
  })
})
