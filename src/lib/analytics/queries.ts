/**
 * The named analytics queries.
 *
 * A fixed registry, each query written and reviewed once. There is no
 * free-text SQL surface and no parameter that names a column or a table,
 * because a general query interface cannot be safely allowlisted -- the next
 * query nobody reviewed is the one that joins to a transcript.
 *
 * Every query here is a count over enums and months. None of them needs a
 * name, an email, or an identifier of any kind, which is what makes the
 * de-identification claim true rather than aspirational.
 *
 * Dates are truncated to month. HIPAA Safe Harbor at §164.514(b)(2)(C)
 * permits year only for dates; month is stricter than required and avoids
 * arguing about it. A full timestamp would be a violation on its own.
 */
import { PrismaClient, Prisma } from '@prisma/client'
import { suppressSmallCells, suppressionSummary, type SuppressedBucket } from '@/lib/analytics/suppression'

const prisma = new PrismaClient()

export interface QueryResult {
  query: string
  description: string
  buckets: SuppressedBucket[]
  suppression: { total: number; withheld: number }
}

interface RawBucket {
  key: string | null
  count: bigint | number
}

/**
 * Each entry is a complete, reviewed statement.
 *
 * Written as Prisma.sql rather than string concatenation so nothing can be
 * interpolated into them at call time -- these take no parameters at all,
 * which is the strongest form of that guarantee.
 */
const REGISTRY: Record<string, { description: string; sql: Prisma.Sql }> = {
  escrow_outcomes_by_month: {
    description: 'Escrow outcomes per month, by status.',
    sql: Prisma.sql`
      SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') || ' ' || "status"::text AS key,
             count(*) AS count
      FROM "escrow_transactions"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  engagements_by_provider_type: {
    description: 'Counseling sessions opened per month, by provider type.',
    sql: Prisma.sql`
      SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') || ' ' || "providerTypeAtMatch"::text AS key,
             count(*) AS count
      FROM "counseling_sessions"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  dispute_outcomes_by_month: {
    description: 'Dispute claims per month, by status.',
    sql: Prisma.sql`
      SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') || ' ' || "status"::text AS key,
             count(*) AS count
      FROM "dispute_claims"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  course_enrollment_by_month: {
    description: 'Course enrolments per month, by status.',
    sql: Prisma.sql`
      SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') || ' ' || "status"::text AS key,
             count(*) AS count
      FROM "course_enrollments"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  firewall_verdicts_by_rule: {
    description:
      'Firewall verdicts per month, by rule. Counts only -- never the text that tripped the rule.',
    sql: Prisma.sql`
      SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') || ' ' || "verdictKind" || '/' || "ruleId" AS key,
             count(*) AS count
      FROM "firewall_events"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  chat_volume_by_tier: {
    description: 'Chat subscriptions by tier and status.',
    sql: Prisma.sql`
      SELECT "tier" || '/' || "status" AS key,
             count(*) AS count
      FROM "covenant_subscriptions"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  church_roster_growth: {
    description: 'Church memberships per month, by status.',
    sql: Prisma.sql`
      SELECT to_char(date_trunc('month', "invitedAt"), 'YYYY-MM') || ' ' || "status"::text AS key,
             count(*) AS count
      FROM "church_memberships"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  counselor_approvals_by_month: {
    description: 'Counselors approved per month, by provider type.',
    sql: Prisma.sql`
      SELECT to_char(date_trunc('month', "approvedAt"), 'YYYY-MM') || ' ' || "providerType"::text AS key,
             count(*) AS count
      FROM "counselors"
      WHERE "approvedAt" IS NOT NULL
      GROUP BY 1
      ORDER BY 1
    `,
  },
}

export function listQueries(): string[] {
  return Object.keys(REGISTRY).sort()
}

export function describeQuery(name: string): string {
  const entry = REGISTRY[name]
  if (!entry) throw new Error(`Unknown analytics query: ${name}`)
  return entry.description
}

export async function runQuery(name: string): Promise<QueryResult> {
  const entry = REGISTRY[name]
  if (!entry) {
    throw new Error(
      `Unknown analytics query: ${name}. Queries are a fixed reviewed set; add one to the registry rather than passing SQL.`
    )
  }

  const rows = await prisma.$queryRaw<RawBucket[]>(entry.sql)

  const buckets = suppressSmallCells(
    rows
      // A null grouping key means a null date or enum; it carries no
      // information and would render as "null" in a report.
      .filter((r) => r.key !== null)
      .map((r) => ({ key: String(r.key), count: Number(r.count) }))
  )

  return {
    query: name,
    description: entry.description,
    buckets,
    suppression: suppressionSummary(buckets),
  }
}
