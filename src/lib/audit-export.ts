/**
 * Reading and exporting the audit log.
 *
 * Enterprise and compliance reviewers need the audit trail out of the database
 * and into a file they can hand to an auditor. This is the query behind that,
 * and the CSV serialisation, kept apart from the route so both are testable
 * without HTTP.
 *
 * Two safety properties live here. A hard row cap, so an export can never try
 * to pull an unbounded table into memory. And CSV-injection defence: an audit
 * field is attacker-influenced (a userEmail, a userAgent, the JSON of a
 * change), and a cell that begins with =, +, -, @ is run as a formula when the
 * file is opened in a spreadsheet. Every such cell is neutralised, so exporting
 * the audit log cannot turn it into a payload against the person reading it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

/** The most rows one export returns. A larger range is narrowed by filters. */
export const EXPORT_ROW_CAP = 50_000

const ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'EXPORT', 'VIEW'] as const
export type AuditAction = (typeof ACTIONS)[number]

export interface AuditQuery {
  /** Inclusive lower bound on createdAt. */
  from?: Date
  /** Inclusive upper bound on createdAt. */
  to?: Date
  entity?: string
  action?: AuditAction
  userEmail?: string
  /** Defaults to EXPORT_ROW_CAP; clamped to it. */
  limit?: number
}

export interface AuditRow {
  id: string
  createdAt: Date
  action: string
  entity: string
  entityId: string | null
  userEmail: string | null
  userId: string | null
  ipAddress: string | null
  userAgent: string | null
  changes: string | null
}

/** Builds the Prisma where-clause from a query, ignoring blank filters. */
export function auditWhere(q: AuditQuery) {
  const where: Record<string, unknown> = {}
  if (q.from || q.to) {
    where.createdAt = {
      ...(q.from ? { gte: q.from } : {}),
      ...(q.to ? { lte: q.to } : {}),
    }
  }
  if (q.entity) where.entity = q.entity
  if (q.action) where.action = q.action
  // Case-insensitive match on the actor's email, so a reviewer need not know
  // its exact casing.
  if (q.userEmail) where.userEmail = { equals: q.userEmail, mode: 'insensitive' }
  return where
}

/** Newest first, capped. */
export async function queryAuditLogs(q: AuditQuery): Promise<AuditRow[]> {
  const take = Math.min(Math.max(1, q.limit ?? EXPORT_ROW_CAP), EXPORT_ROW_CAP)
  return prisma.auditLog.findMany({
    where: auditWhere(q),
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      createdAt: true,
      action: true,
      entity: true,
      entityId: true,
      userEmail: true,
      userId: true,
      ipAddress: true,
      userAgent: true,
      changes: true,
    },
  })
}

const COLUMNS: Array<[header: string, get: (r: AuditRow) => unknown]> = [
  ['id', (r) => r.id],
  ['createdAt', (r) => r.createdAt.toISOString()],
  ['action', (r) => r.action],
  ['entity', (r) => r.entity],
  ['entityId', (r) => r.entityId],
  ['userEmail', (r) => r.userEmail],
  ['userId', (r) => r.userId],
  ['ipAddress', (r) => r.ipAddress],
  ['userAgent', (r) => r.userAgent],
  ['changes', (r) => r.changes],
]

/**
 * One CSV cell: quoted per RFC 4180 when it must be, and neutralised against
 * spreadsheet formula injection.
 *
 * A cell whose text begins with =, +, -, @, or a tab/carriage return is
 * prefixed with a single quote so a spreadsheet treats it as text, never as a
 * formula. The prefix is applied before quoting, so it survives inside the
 * quotes; a reviewer sees a leading quote on exactly the cells that would
 * otherwise have executed.
 */
export function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The rows as a CSV document, header first, CRLF line endings. */
export function toCsv(rows: AuditRow[]): string {
  const lines = [COLUMNS.map(([h]) => csvCell(h)).join(',')]
  for (const row of rows) {
    lines.push(COLUMNS.map(([, get]) => csvCell(get(row))).join(','))
  }
  return lines.join('\r\n')
}
