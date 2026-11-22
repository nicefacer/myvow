/**
 * Which contributed libraries one member's assistant may draw on.
 *
 * The product decision, in one function, so that no call site decides it for
 * itself. Stated plainly:
 *
 *     reach = (the member's church's fellowship, unless they switched it off)
 *           U (every fellowship the member switched on)
 *
 * Both halves matter and the union is deliberate.
 *
 * The church half is the default because a congregation's own fellowship is
 * the library its members are likeliest to want and the one its contributors
 * most plainly consented to serve -- the grant terms name a corpus ("the
 * Churches of Christ knowledge library"), not the platform.
 *
 * The chosen half exists because keying reach to the church ALONE would leave
 * every member without a congregation -- every individual, every ChatRestore
 * app user -- with no retrieval at all, which is the gap this corpus was built
 * to close.
 *
 * It is a union rather than "explicit rows win outright" to avoid a surprising
 * subtraction: a member who switches on a second library must not silently
 * lose their own congregation's. Losing it has to be the thing they asked for,
 * which is what the `enabled: false` row is.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export interface ReachedLibrary {
  denominationId: string
  name: string
  shortName: string | null
  /** True when this library is in reach because of their congregation. */
  viaChurch: boolean
}

/**
 * The libraries this subject's assistant may search, resolved from scratch.
 *
 * Returns an empty list for a member with no church and no choices, which is
 * the common case on day one and is not an error: the answer path treats an
 * empty reach as "no contributed grounding this turn" and carries on.
 *
 * Only ACTIVE denominations are returned. A tenant switched off platform-side
 * disappears from every member's reach without anyone editing a preference.
 */
export async function reachFor(subjectId: string | null): Promise<ReachedLibrary[]> {
  if (!subjectId) return []

  const [churchDenominationIds, preferences] = await Promise.all([
    churchDenominationsFor(subjectId),
    prisma.memberCorpusPreference.findMany({
      where: { subjectId },
      select: { denominationId: true, enabled: true },
    }),
  ])

  const explicit = new Map(preferences.map((p) => [p.denominationId, p.enabled]))

  const reached = new Set<string>()
  for (const id of churchDenominationIds) {
    // The default, unless they said otherwise.
    if (explicit.get(id) !== false) reached.add(id)
  }
  for (const [id, enabled] of explicit) {
    if (enabled) reached.add(id)
  }
  if (reached.size === 0) return []

  const denominations = await prisma.denomination.findMany({
    where: { id: { in: [...reached] }, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, shortName: true },
  })

  const viaChurch = new Set(churchDenominationIds)
  return denominations.map((d) => ({
    denominationId: d.id,
    name: d.name,
    shortName: d.shortName,
    viaChurch: viaChurch.has(d.id),
  }))
}

/**
 * The fellowships of the churches this subject actually belongs to.
 *
 * Resolves the pseudonymous subject to the user, then to ACTIVE memberships,
 * then to each church's denomination -- the same walk
 * activeChurchIdsForSubject makes, extended by one hop. An invitation nobody
 * accepted confers nothing here either.
 */
async function churchDenominationsFor(subjectId: string): Promise<string[]> {
  const user = await prisma.user.findFirst({ where: { subjectId }, select: { id: true } })
  if (!user) return []

  const memberships = await prisma.churchMembership.findMany({
    where: { userId: user.id, status: 'ACTIVE' },
    select: { church: { select: { denominationId: true } } },
  })
  return memberships
    .map((m) => m.church.denominationId)
    .filter((id): id is string => Boolean(id))
}

export interface LibraryChoice extends ReachedLibrary {
  /** Whether it is currently in reach. */
  inReach: boolean
  /** Whether the member has said something explicit about it. */
  chosen: boolean
}

/**
 * Every library a member could choose, with where each one currently stands.
 *
 * Built for the settings surface, which has to show three different states
 * honestly: on because of your congregation, on because you asked, and off.
 * A screen that showed only a ticked box could not distinguish the first two,
 * and a member who left their congregation would not understand why their
 * library went away.
 */
export async function libraryChoicesFor(subjectId: string | null): Promise<LibraryChoice[]> {
  const [all, reached, churchDenominationIds, preferences] = await Promise.all([
    prisma.denomination.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, shortName: true },
    }),
    reachFor(subjectId),
    subjectId ? churchDenominationsFor(subjectId) : Promise.resolve([]),
    subjectId
      ? prisma.memberCorpusPreference.findMany({
          where: { subjectId },
          select: { denominationId: true },
        })
      : Promise.resolve([] as { denominationId: string }[]),
  ])

  const inReach = new Set(reached.map((r) => r.denominationId))
  const viaChurch = new Set(churchDenominationIds)
  const chosen = new Set(preferences.map((p) => p.denominationId))

  return all.map((d) => ({
    denominationId: d.id,
    name: d.name,
    shortName: d.shortName,
    viaChurch: viaChurch.has(d.id),
    inReach: inReach.has(d.id),
    chosen: chosen.has(d.id),
  }))
}

/**
 * Records a member's choice about one library.
 *
 * An upsert rather than a create-or-delete, because the OFF state has to
 * persist: deleting the row would hand their congregation's default straight
 * back, which is the one thing a member switching it off was asking not to
 * happen.
 */
export async function setLibraryChoice(input: {
  subjectId: string
  denominationId: string
  enabled: boolean
}): Promise<{ ok: boolean }> {
  // Refuse a library that does not exist or is switched off platform-side,
  // rather than storing a preference that names nothing.
  const denomination = await prisma.denomination.findFirst({
    where: { id: input.denominationId, isActive: true },
    select: { id: true },
  })
  if (!denomination) return { ok: false }

  await prisma.memberCorpusPreference.upsert({
    where: {
      subjectId_denominationId: {
        subjectId: input.subjectId,
        denominationId: input.denominationId,
      },
    },
    create: {
      subjectId: input.subjectId,
      denominationId: input.denominationId,
      enabled: input.enabled,
    },
    update: { enabled: input.enabled },
  })
  return { ok: true }
}
