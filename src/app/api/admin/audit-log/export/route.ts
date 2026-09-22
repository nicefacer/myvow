import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'
import { queryAuditLogs, toCsv, EXPORT_ROW_CAP } from '@/lib/audit-export'

/**
 * GET /api/admin/audit-log/export
 *
 * Streams the audit log as CSV for a compliance reviewer, filtered by the
 * query string. Admin-only, and the export is itself written to the audit log
 * -- taking a copy of the record of who did what is exactly the kind of action
 * an audit trail exists to capture, so it does not get to happen invisibly.
 *
 * The row count is capped in queryAuditLogs, so a broad range cannot pull an
 * unbounded table into memory; the CSV neutralises spreadsheet formula
 * injection, so an exported field cannot execute in the reviewer's spreadsheet.
 */
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

const querySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  entity: z.string().max(100).optional(),
  action: z.enum(['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'EXPORT', 'VIEW']).optional(),
  userEmail: z.string().max(254).optional(),
  limit: z.coerce.number().int().positive().max(EXPORT_ROW_CAP).optional(),
})

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = session ? (session.user as { role?: string }).role : null
  if (!role || !ADMIN_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const params = Object.fromEntries(request.nextUrl.searchParams.entries())
  const parsed = querySchema.safeParse(params)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid export filters.', issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const rows = await queryAuditLogs(parsed.data)
  const csv = toCsv(rows)

  // Record the export before returning it. Logged by filter and row count, not
  // by the exported content: the content is the audit log itself, and it is
  // already stored.
  await logAudit({
    userId: (session!.user as { id?: string }).id,
    userEmail: session!.user?.email ?? undefined,
    action: 'EXPORT',
    entity: 'AuditLog',
    changes: {
      filter: { new: parsed.data },
      rowCount: { new: rows.length },
    },
    ipAddress: clientIpFrom(request.headers) ?? undefined,
    userAgent: userAgentFrom(request.headers) ?? undefined,
  })

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="audit-log-${stamp}.csv"`,
      // A record of who did what is not something to keep in a shared cache.
      'cache-control': 'no-store',
    },
  })
}
