/**
 * @jest-environment node
 */

/**
 * The comparison engine's security boundary.
 *
 * MyVow promises a church that its preaching is never pooled with anyone
 * else's. A comparison engine reads ACROSS tenants by design, so that promise
 * now rests entirely on these rules, and this file is where they are actually
 * verified.
 *
 * The important property is not "the rules look right". It is that the three
 * renderings of them -- the plain-TypeScript predicate, the raw-SQL fragment
 * and the Prisma `where` -- agree. Two of them agreeing and the third quietly
 * drifting is how a boundary stops being one, so the last block here walks
 * every combination of band and owner and asserts all three say the same
 * thing.
 */
import {
  resolveComparisonScope,
  sourceIsVisible,
  visibilitySql,
  visibilityWhere,
  parseChurchComparisonScope,
  scopeBands,
  bandIsComparable,
  type VisibilityBand,
} from '@/lib/theology/visibility'
import { Prisma } from '@prisma/client'

const CHURCH_A = '11111111-1111-1111-1111-111111111111'
const CHURCH_B = '22222222-2222-2222-2222-222222222222'

describe('resolveComparisonScope', () => {
  it('gives a signed-out reader the public band and nothing else', () => {
    const scope = resolveComparisonScope({ signedIn: false, churchIds: [CHURCH_A] })
    expect(scope.bands).toEqual(['PUBLIC'])
    // Even a churchId handed in is discarded: there is nobody to attribute a
    // tenancy to, so TENANT material cannot be reached.
    expect(scope.tenantChurchIds).toEqual([])
  })

  it('gives a signed-in member their own tenant plus the shared corpus', () => {
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A] })
    expect(scope.bands).toEqual(['TENANT', 'SHARED_RESEARCH', 'PUBLIC'])
    expect(scope.tenantChurchIds).toEqual([CHURCH_A])
    expect(scope.ownMaterialOnly).toBe(false)
  })

  it('gives a signed-in reader with no church the shared corpus only', () => {
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [] })
    expect(scope.tenantChurchIds).toEqual([])
    // The band is present but reaches nothing, because the per-tenant rule has
    // no tenant to match. Asserted because the two are easy to confuse.
    expect(scope.bands).toContain('TENANT')
    expect(sourceIsVisible({ visibility: 'TENANT', churchId: CHURCH_A }, scope)).toBe(false)
  })

  it('narrows to own material when any of the reader\'s churches asks for it', () => {
    const scope = resolveComparisonScope({
      signedIn: true,
      churchIds: [CHURCH_A, CHURCH_B],
      churchScopes: { [CHURCH_A]: 'OWN_ONLY', [CHURCH_B]: 'SHARED' },
    })
    // OWN_ONLY is contagious on purpose. Letting the widest membership win
    // would let a member of a church that asked to be kept inside its own
    // corpus escape that by joining a second congregation.
    expect(scope.ownMaterialOnly).toBe(true)
    expect(scope.bands).toEqual(['TENANT'])
    expect(scope.tenantChurchIds).toEqual([CHURCH_A, CHURCH_B])
  })

  it('treats a church with no stated preference as SHARED', () => {
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A], churchScopes: {} })
    expect(scope.ownMaterialOnly).toBe(false)
  })

  it('de-duplicates and drops empty church ids', () => {
    const scope = resolveComparisonScope({
      signedIn: true,
      churchIds: [CHURCH_A, CHURCH_A, ''],
    })
    expect(scope.tenantChurchIds).toEqual([CHURCH_A])
  })
})

describe('parseChurchComparisonScope', () => {
  it('reads an unrecognised value as the default rather than throwing', () => {
    // The column is a VARCHAR with a CHECK constraint, so a row written before
    // the constraint existed could carry anything. A typo in one church's
    // settings must not take the research surface down for them.
    expect(parseChurchComparisonScope('nonsense')).toBe('SHARED')
    expect(parseChurchComparisonScope(null)).toBe('SHARED')
    expect(parseChurchComparisonScope(undefined)).toBe('SHARED')
    expect(parseChurchComparisonScope('OWN_ONLY')).toBe('OWN_ONLY')
  })
})

describe('PRIVATE', () => {
  it('is never comparable material, at any scope', () => {
    expect(bandIsComparable('PRIVATE')).toBe(false)

    const widest = resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A] })
    expect(sourceIsVisible({ visibility: 'PRIVATE', churchId: CHURCH_A }, widest)).toBe(false)

    // And it appears in neither rendering of the predicate.
    const sql = visibilitySql(widest, {
      visibility: Prisma.sql`p."visibility"`,
      churchId: Prisma.sql`p."churchId"`,
    }).sql
    expect(sql).not.toContain('PRIVATE')
    expect(JSON.stringify(visibilityWhere(widest))).not.toContain('PRIVATE')
  })
})

describe('sourceIsVisible', () => {
  const scope = resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A] })

  it('refuses another church\'s tenant-visible source', () => {
    expect(sourceIsVisible({ visibility: 'TENANT', churchId: CHURCH_B }, scope)).toBe(false)
  })

  it('allows its own church\'s tenant-visible source', () => {
    expect(sourceIsVisible({ visibility: 'TENANT', churchId: CHURCH_A }, scope)).toBe(true)
  })

  it('refuses a tenant-visible source that belongs to nobody', () => {
    // Unreachable by anybody, which the migration's CHECK constraint refuses
    // to create. Asserted so a row that got in some other way still fails
    // closed rather than becoming readable by everyone.
    expect(sourceIsVisible({ visibility: 'TENANT', churchId: null }, scope)).toBe(false)
  })

  it('allows another church\'s shared-research source', () => {
    expect(sourceIsVisible({ visibility: 'SHARED_RESEARCH', churchId: CHURCH_B }, scope)).toBe(true)
  })

  it('refuses another church\'s shared source when the reader is own-material-only', () => {
    const narrow = resolveComparisonScope({
      signedIn: true,
      churchIds: [CHURCH_A],
      churchScopes: { [CHURCH_A]: 'OWN_ONLY' },
    })
    expect(sourceIsVisible({ visibility: 'SHARED_RESEARCH', churchId: CHURCH_B }, narrow)).toBe(false)
    expect(sourceIsVisible({ visibility: 'PUBLIC', churchId: null }, narrow)).toBe(false)
    expect(sourceIsVisible({ visibility: 'TENANT', churchId: CHURCH_A }, narrow)).toBe(true)
  })
})

describe('visibilitySql', () => {
  it('is FALSE rather than empty when the scope can read nothing', () => {
    // An empty predicate spliced into a WHERE clause is how a filter becomes a
    // no-op, and a no-op here is a cross-tenant leak.
    const nothing = visibilitySql(
      { bands: [], tenantChurchIds: [], ownMaterialOnly: false },
      { visibility: Prisma.sql`p."visibility"`, churchId: Prisma.sql`p."churchId"` }
    )
    expect(nothing.sql.trim()).toBe('FALSE')
  })

  it('parameterises the church ids rather than interpolating them', () => {
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A] })
    const fragment = visibilitySql(scope, {
      visibility: Prisma.sql`p."visibility"`,
      churchId: Prisma.sql`p."churchId"`,
    })
    expect(fragment.sql).not.toContain(CHURCH_A)
    expect(fragment.values).toContainEqual([CHURCH_A])
  })

  it('omits the tenant clause entirely when the reader belongs to no church', () => {
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [] })
    const fragment = visibilitySql(scope, {
      visibility: Prisma.sql`p."visibility"`,
      churchId: Prisma.sql`p."churchId"`,
    })
    // Not `churchId = ANY('{}')`, which would be a clause that can never be
    // true but still costs a scan and reads as a mistake.
    expect(fragment.sql).not.toContain('TENANT')
  })
})

describe('visibilityWhere', () => {
  it('matches nothing when the scope can read nothing', () => {
    const where = visibilityWhere({ bands: [], tenantChurchIds: [], ownMaterialOnly: false })
    // An empty OR matches nothing in Prisma, which is the fail-closed answer.
    // An empty object would match everything.
    expect(where.OR).toEqual([])
  })

  it('scopes the tenant branch to the reader\'s own churches', () => {
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A] })
    expect(visibilityWhere(scope).OR).toEqual([
      { visibility: 'TENANT', churchId: { in: [CHURCH_A] } },
      { visibility: 'SHARED_RESEARCH' },
      { visibility: 'PUBLIC' },
    ])
  })
})

describe('the three renderings agree', () => {
  /**
   * Reads the SQL fragment back as a decision.
   *
   * Crude on purpose: it inspects which band clauses the fragment emitted and
   * applies them to the row by hand. The point is not to parse SQL, it is to
   * catch a band being present in one rendering and absent from another.
   */
  function sqlAllows(
    scope: ReturnType<typeof resolveComparisonScope>,
    source: { visibility: VisibilityBand; churchId: string | null }
  ): boolean {
    const fragment = visibilitySql(scope, {
      visibility: Prisma.sql`p."visibility"`,
      churchId: Prisma.sql`p."churchId"`,
    })
    if (fragment.sql.trim() === 'FALSE') return false

    const tenantClause = fragment.sql.includes(`'TENANT'`)
    const sharedClause = fragment.sql.includes(`'SHARED_RESEARCH'`)
    const publicClause = fragment.sql.includes(`'PUBLIC'`)
    const allowedChurches = (fragment.values.find((v) => Array.isArray(v)) as string[]) ?? []

    switch (source.visibility) {
      case 'PRIVATE':
        return false
      case 'TENANT':
        return tenantClause && source.churchId !== null && allowedChurches.includes(source.churchId)
      case 'SHARED_RESEARCH':
        return sharedClause
      case 'PUBLIC':
        return publicClause
    }
  }

  function whereAllows(
    scope: ReturnType<typeof resolveComparisonScope>,
    source: { visibility: VisibilityBand; churchId: string | null }
  ): boolean {
    return visibilityWhere(scope).OR.some((branch) => {
      if (branch.visibility !== source.visibility) return false
      if (branch.visibility !== 'TENANT') return true
      return source.churchId !== null && branch.churchId.in.includes(source.churchId)
    })
  }

  const scopes = [
    resolveComparisonScope({ signedIn: false, churchIds: [] }),
    resolveComparisonScope({ signedIn: true, churchIds: [] }),
    resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A] }),
    resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A, CHURCH_B] }),
    resolveComparisonScope({
      signedIn: true,
      churchIds: [CHURCH_A],
      churchScopes: { [CHURCH_A]: 'OWN_ONLY' },
    }),
  ]
  const bands: VisibilityBand[] = ['PRIVATE', 'TENANT', 'SHARED_RESEARCH', 'PUBLIC']
  const owners = [null, CHURCH_A, CHURCH_B]

  it.each(scopes.map((s, i) => [i, s] as const))(
    'scope %i decides every band and owner identically in all three renderings',
    (_i, scope) => {
      for (const visibility of bands) {
        for (const churchId of owners) {
          const source = { visibility, churchId }
          const plain = sourceIsVisible(source, scope)
          expect(sqlAllows(scope, source)).toBe(plain)
          expect(whereAllows(scope, source)).toBe(plain)
        }
      }
    }
  )
})

describe('scopeBands', () => {
  it('records the bands for the audit row', () => {
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [CHURCH_A] })
    expect(scopeBands(scope)).toBe('TENANT,SHARED_RESEARCH,PUBLIC')
  })
})
