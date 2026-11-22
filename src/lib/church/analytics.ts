/**
 * What a church may learn about its congregation's use of MyVow, and the
 * daily rollup of it.
 *
 * The dashboard promises a church that it never learns what an individual
 * member does. Everything here is built so that promise stays true:
 *
 * - Members are resolved to their pseudonymous User.subjectId, and engagement
 *   is matched on subjectId -- the key the course tables use. User.id never
 *   reaches an engagement query.
 *
 * - Only engagement with courses explicitly marked shownInChurchAggregates is
 *   counted: preparation and learning. Nothing here reads counseling, pastoral
 *   care, the AI assistant, journals, safety events or escalations to a human.
 *   Those are not withheld below a threshold; they are never computed for a
 *   church at all. In a congregation of forty, "2 members in counseling" is a
 *   pastor's cue to work out who, which is the harm the promise exists to
 *   prevent, and suppression cannot help once the count is large enough to
 *   show.
 *
 * - Every member-derived figure except the active-member total goes through
 *   src/lib/analytics/suppression.ts, as a partition (engaged / not engaged)
 *   so its complementary pass applies. The total is not suppressed because
 *   the church already sees its full named roster on the same page; the count
 *   adds nothing to that. It is exactly why the partition must be suppressed
 *   as a pair: with the total visible, one withheld cell is the total minus
 *   the other.
 *
 * - A withheld value is { suppressed: true, value: null }, never 0. Zero reads
 *   as "nobody", which is a different and false answer.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { MIN_COHORT_SIZE, suppressSmallCells } from '@/lib/analytics/suppression'

/** The engagement window, in days, ending at the moment measured. */
export const ENGAGEMENT_WINDOW_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Postgres caps a statement at 65535 bind parameters. Chunking the subject
 * list well below that keeps a very large congregation from failing the
 * dashboard outright.
 */
const SUBJECT_CHUNK = 5000

/** A figure shown to a church: a number, or plainly withheld. */
export interface ShownFigure {
  value: number | null
  suppressed: boolean
}

export interface ChurchEngagementView {
  /** ACTIVE members on the roster (not suppressed; see the module comment). */
  activeMembers: number
  /** Active members who used a preparation or learning course in the window. */
  usingCourses: ShownFigure
  /** Sermons the church uploaded that are indexed and not taken down. */
  sermonsIndexed: number
  windowDays: number
  suppressionFloor: number
}

/**
 * Raw, unsuppressed counts. Internal: exported for the rollup and for tests,
 * never for a page. The view below is the only thing a church may be shown.
 */
export interface ChurchEngagementCounts {
  activeMembers: number
  usingCourses: number
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/**
 * Subject tokens of the church's active members.
 *
 * acceptedAt bounds the roster for a historical rollup: someone who joined
 * after the day being measured was not a member that day. Removals carry no
 * timestamp, so a person removed since is already absent -- the rollup runs
 * for the day just ended, which keeps that gap to hours.
 */
async function activeMemberSubjectIds(churchId: string, asOf: Date): Promise<string[]> {
  const rows = await prisma.churchMembership.findMany({
    where: {
      churchId,
      status: 'ACTIVE',
      OR: [{ acceptedAt: null }, { acceptedAt: { lt: asOf } }],
      user: { deletedAt: null },
    },
    select: { user: { select: { subjectId: true } } },
  })
  return rows.map((r) => r.user.subjectId)
}

/** The one definition of a course a church may see engagement with. */
const CHURCH_VISIBLE_COURSE: Prisma.CourseWhereInput = {
  audience: 'CLIENT',
  shownInChurchAggregates: true,
}

async function subjectsUsingCourses(subjectIds: string[], from: Date, to: Date): Promise<number> {
  const engaged = new Set<string>()
  for (const ids of chunk(subjectIds, SUBJECT_CHUNK)) {
    const [progress, answers] = await Promise.all([
      prisma.courseProgress.findMany({
        where: {
          subjectId: { in: ids },
          completedAt: { gte: from, lt: to },
          enrollment: { course: CHURCH_VISIBLE_COURSE },
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      }),
      prisma.courseAnswer.findMany({
        where: {
          subjectId: { in: ids },
          answeredAt: { gte: from, lt: to },
          enrollment: { course: CHURCH_VISIBLE_COURSE },
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      }),
    ])
    for (const r of progress) engaged.add(r.subjectId)
    for (const r of answers) engaged.add(r.subjectId)
  }
  return engaged.size
}

/** Unsuppressed counts for one church over the window ending at `asOf`. */
export async function churchEngagementCounts(
  churchId: string,
  asOf: Date
): Promise<ChurchEngagementCounts> {
  const subjectIds = await activeMemberSubjectIds(churchId, asOf)
  const from = new Date(asOf.getTime() - ENGAGEMENT_WINDOW_DAYS * DAY_MS)
  const usingCourses =
    subjectIds.length === 0 ? 0 : await subjectsUsingCourses(subjectIds, from, asOf)
  return { activeMembers: subjectIds.length, usingCourses }
}

/**
 * Applies suppression to the counts.
 *
 * Pure, so the rule can be tested without a database. The two cells
 * partition the active members, which is what lets suppressSmallCells'
 * complementary pass see that withholding one alone would not be enough.
 */
export function suppressEngagement(counts: ChurchEngagementCounts): {
  usingCourses: ShownFigure
} {
  const buckets = suppressSmallCells([
    { key: 'using', count: counts.usingCourses },
    { key: 'not-using', count: counts.activeMembers - counts.usingCourses },
  ])
  const using = buckets.find((b) => b.key === 'using')!
  return { usingCourses: { value: using.count, suppressed: using.suppressed } }
}

/** Sermons are the church's own uploads, not member data: no suppression. */
async function sermonsIndexed(churchId: string): Promise<number> {
  return prisma.knowledgeDocument.count({ where: { churchId, status: 'READY', takedownAt: null } })
}

/** Everything the church dashboard may show about engagement, live. */
export async function churchEngagementView(
  churchId: string,
  asOf: Date = new Date()
): Promise<ChurchEngagementView> {
  const [counts, sermons] = await Promise.all([
    churchEngagementCounts(churchId, asOf),
    sermonsIndexed(churchId),
  ])
  return {
    activeMembers: counts.activeMembers,
    ...suppressEngagement(counts),
    sermonsIndexed: sermons,
    windowDays: ENGAGEMENT_WINDOW_DAYS,
    suppressionFloor: MIN_COHORT_SIZE,
  }
}

/** Midnight UTC of the given day, which is what a @db.Date column stores. */
export function utcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

/**
 * Writes one church's row for one day. Idempotent: a rerun overwrites the
 * same (churchId, trackingDate) row rather than adding another.
 *
 * The day is measured through its end, so the window is the 30 days that
 * finished at midnight UTC after `trackingDate`.
 *
 * The restoration, conflict and escalation columns are not written, and stay
 * NULL. See the ChurchDashboardMetric model comment.
 */
export async function rollupChurchDay(churchId: string, trackingDate: Date): Promise<void> {
  const day = utcDay(trackingDate)
  const endOfDay = new Date(day.getTime() + DAY_MS)
  const counts = await churchEngagementCounts(churchId, endOfDay)
  const data = {
    activeUsersCount: counts.activeMembers,
    preMaritalSessionsCount: counts.usingCourses,
  }
  await prisma.churchDashboardMetric.upsert({
    where: { churchId_trackingDate: { churchId, trackingDate: day } },
    create: { churchId, trackingDate: day, ...data },
    update: data,
  })
}

export interface RollupResult {
  trackingDate: string
  churches: number
  written: number
  failed: number
}

/**
 * The daily rollup across every active church.
 *
 * One church failing does not stop the rest, and is counted, so a monitor can
 * see a partial run rather than mistaking it for a clean one.
 */
export async function rollupChurchDashboardMetrics(trackingDate: Date): Promise<RollupResult> {
  const day = utcDay(trackingDate)
  const churches = await prisma.church.findMany({
    where: { isActive: true },
    select: { id: true },
    orderBy: { id: 'asc' },
  })
  let written = 0
  let failed = 0
  for (const church of churches) {
    try {
      await rollupChurchDay(church.id, day)
      written++
    } catch (err) {
      console.error('[church-rollup] failed', church.id, err)
      failed++
    }
  }
  return {
    trackingDate: day.toISOString().slice(0, 10),
    churches: churches.length,
    written,
    failed,
  }
}
