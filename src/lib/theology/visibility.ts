/**
 * Who may compare what.
 *
 * This is the security boundary of the comparison engine, and it is one file
 * for the same reason sermon retrieval filters on a denormalised churchId: a
 * boundary that depends on every call site writing the same clause correctly
 * is not a boundary. Every read of comparable material -- the vector search,
 * the question list, the brief assembly -- builds its predicate here.
 *
 * The rule the whole feature rests on
 * ===================================
 * MyVow already promises a church that its preaching is never pooled with
 * anyone else's. A comparison engine that quietly broke that promise to make
 * itself more useful would be worse than no engine. So nothing is comparable
 * by default:
 *
 *   PRIVATE          never leaves the owner's own management views. Not
 *                    comparable material at all, at any scope.
 *   TENANT           the owning church's own members, and nobody else. This
 *                    is what an uploaded sermon is unless somebody changes it.
 *   SHARED_RESEARCH  every signed-in researcher, always attributed. A church
 *                    opts a source in deliberately, with a rights attestation.
 *   PUBLIC           readable without an account.
 *
 * And a church may narrow what its own members read, independently of what it
 * contributes: theologyComparisonScope OWN_ONLY keeps a congregation studying
 * its own material. Contributing and reading are separate decisions because
 * they are separately motivated -- a church can be glad to share its preaching
 * and still want its members hearing its own first.
 *
 * Pure. No database, no network, no clock. It takes a described viewer and
 * returns the bands they may read plus the SQL predicate that enforces it, so
 * the rules can be exhaustively tested without a database and the predicate
 * cannot drift from the rules it is derived from.
 */
import { Prisma } from '@prisma/client'

/** The visibility bands, narrowest first. */
export type VisibilityBand = 'PRIVATE' | 'TENANT' | 'SHARED_RESEARCH' | 'PUBLIC'

/** A church's choice about how wide its own members' briefs reach. */
export type ChurchComparisonScope = 'SHARED' | 'OWN_ONLY'

export const DEFAULT_CHURCH_COMPARISON_SCOPE: ChurchComparisonScope = 'SHARED'

/**
 * Who is asking.
 *
 * churchIds are the churches the viewer is an ACTIVE member of -- resolved by
 * the caller through membershipFor/activeChurchIdsForSubject, never read from
 * a request. An empty list with signedIn true is a member of no congregation,
 * which is a real and common case: they read the shared and public corpus.
 */
export interface ComparisonViewer {
  signedIn: boolean
  churchIds: string[]
  /**
   * Each of the viewer's churches' scope choice, by church id. A church
   * missing from the map is treated as the default, SHARED: a church that
   * never expressed a preference gets the product's behaviour, not the
   * narrowest possible one.
   */
  churchScopes?: Record<string, ChurchComparisonScope>
}

/**
 * What a viewer may read.
 *
 * `tenantChurchIds` is separate from `bands` on purpose. TENANT material is
 * not readable "if you have the TENANT band"; it is readable only when the
 * source's own churchId is one of these. Collapsing the two would turn a
 * per-tenant rule into a global one, which is exactly the leak this file
 * exists to prevent.
 */
export interface ComparisonScope {
  bands: VisibilityBand[]
  tenantChurchIds: string[]
  /** True when the viewer reads only their own churches' material. */
  ownMaterialOnly: boolean
}

/**
 * Resolves a viewer to the scope they read at.
 *
 * Signed out gets PUBLIC alone. That is not a courtesy to anonymous readers;
 * it is the only band that survives having nobody to attribute a tenancy to.
 *
 * OWN_ONLY is contagious on purpose: a viewer who belongs to one OWN_ONLY
 * church and one SHARED church reads own-material-only. The alternative --
 * the widest of their memberships wins -- would let a member of a church that
 * asked to be kept inside its own corpus escape that by joining a second
 * congregation, which makes the setting worthless. A church asking for this is
 * asking for its members, not for its rows.
 */
export function resolveComparisonScope(viewer: ComparisonViewer): ComparisonScope {
  if (!viewer.signedIn) {
    return { bands: ['PUBLIC'], tenantChurchIds: [], ownMaterialOnly: false }
  }

  const churchIds = Array.from(new Set(viewer.churchIds.filter((id) => id.length > 0)))
  const scopes = viewer.churchScopes ?? {}
  const ownMaterialOnly = churchIds.some(
    (id) => (scopes[id] ?? DEFAULT_CHURCH_COMPARISON_SCOPE) === 'OWN_ONLY'
  )

  if (ownMaterialOnly) {
    // Their own congregations' material, and nothing wider. Not even PUBLIC:
    // "only our own teaching" would be a strange promise to keep for one band
    // and break for another.
    return { bands: ['TENANT'], tenantChurchIds: churchIds, ownMaterialOnly: true }
  }

  return {
    bands: ['TENANT', 'SHARED_RESEARCH', 'PUBLIC'],
    tenantChurchIds: churchIds,
    ownMaterialOnly: false,
  }
}

/** Whether PRIVATE is reachable. It never is; the function says so by name. */
export function bandIsComparable(band: VisibilityBand): boolean {
  return band !== 'PRIVATE'
}

/**
 * Whether one source is readable at a scope.
 *
 * The plain-TypeScript statement of the rule. The SQL predicate below must
 * agree with it, and a test asserts they do over every combination rather than
 * trusting two readings of the same paragraph.
 */
export function sourceIsVisible(
  source: { visibility: VisibilityBand; churchId: string | null },
  scope: ComparisonScope
): boolean {
  if (!bandIsComparable(source.visibility)) return false
  if (!scope.bands.includes(source.visibility)) return false

  // TENANT is the per-tenant rule: the owning church must be one of the
  // viewer's own. A TENANT source with no owning church is unreachable by
  // anybody, which the migration's CHECK constraint already refuses to create.
  if (source.visibility === 'TENANT') {
    return source.churchId !== null && scope.tenantChurchIds.includes(source.churchId)
  }

  return true
}

/**
 * The same rule as SQL, over a table alias.
 *
 * Takes the alias rather than hard-coding one so the UNION in search.ts can
 * apply it to the sermon half and the passage half of the corpus with the same
 * call. The predicate is always parenthesised and always parameterised; no
 * identifier and no value is interpolated as text.
 *
 * Returns a predicate that is FALSE for every row when the scope can read
 * nothing, rather than TRUE or an empty string. An empty predicate spliced
 * into a WHERE clause is how a filter becomes a no-op, and a no-op here is a
 * cross-tenant leak.
 */
export function visibilitySql(
  scope: ComparisonScope,
  alias: {
    /** The column holding the row's visibility band. */
    visibility: Prisma.Sql
    /** The column holding the row's owning church, nullable. */
    churchId: Prisma.Sql
  }
): Prisma.Sql {
  const clauses: Prisma.Sql[] = []

  if (scope.bands.includes('TENANT') && scope.tenantChurchIds.length > 0) {
    clauses.push(Prisma.sql`(
      ${alias.visibility} = 'TENANT'::"SourceVisibility"
      AND ${alias.churchId} = ANY(${scope.tenantChurchIds}::uuid[])
    )`)
  }
  if (scope.bands.includes('SHARED_RESEARCH')) {
    clauses.push(Prisma.sql`${alias.visibility} = 'SHARED_RESEARCH'::"SourceVisibility"`)
  }
  if (scope.bands.includes('PUBLIC')) {
    clauses.push(Prisma.sql`${alias.visibility} = 'PUBLIC'::"SourceVisibility"`)
  }

  if (clauses.length === 0) return Prisma.sql`FALSE`

  return Prisma.sql`(${Prisma.join(clauses, ' OR ')})`
}

/**
 * The same rule as a Prisma `where` fragment, for the non-vector reads.
 *
 * questions, sources and organisations are read through Prisma rather than raw
 * SQL, and they need the identical rule. Deriving both from the same
 * ComparisonScope is what keeps them identical.
 *
 * `{ id: { in: [] } }` is the deliberate "nothing" case: Prisma renders it as
 * a predicate no row satisfies, where an empty object would match everything.
 */
export function visibilityWhere(scope: ComparisonScope): {
  OR: Array<
    | { visibility: 'TENANT'; churchId: { in: string[] } }
    | { visibility: 'SHARED_RESEARCH' }
    | { visibility: 'PUBLIC' }
  >
} {
  const or: Array<
    | { visibility: 'TENANT'; churchId: { in: string[] } }
    | { visibility: 'SHARED_RESEARCH' }
    | { visibility: 'PUBLIC' }
  > = []

  if (scope.bands.includes('TENANT') && scope.tenantChurchIds.length > 0) {
    or.push({ visibility: 'TENANT', churchId: { in: scope.tenantChurchIds } })
  }
  if (scope.bands.includes('SHARED_RESEARCH')) or.push({ visibility: 'SHARED_RESEARCH' })
  if (scope.bands.includes('PUBLIC')) or.push({ visibility: 'PUBLIC' })

  // An empty OR matches nothing in Prisma, which is the fail-closed answer and
  // the one we want. Stated here so nobody "fixes" it later.
  return { OR: or }
}

/** For the audit row: which bands a brief was assembled under. */
export function scopeBands(scope: ComparisonScope): string {
  return scope.bands.join(',')
}

/**
 * Validates a church's stored scope string.
 *
 * The column is a VARCHAR with a CHECK constraint rather than an enum, so a
 * row written before the constraint existed, or by hand, could carry anything.
 * An unrecognised value reads as the default rather than throwing: a typo in
 * one church's settings row should not take the research surface down for
 * them, and SHARED is what every church that never chose has.
 */
export function parseChurchComparisonScope(raw: string | null | undefined): ChurchComparisonScope {
  return raw === 'OWN_ONLY' ? 'OWN_ONLY' : DEFAULT_CHURCH_COMPARISON_SCOPE
}
