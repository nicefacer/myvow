import { prisma } from '@/lib/prisma'

export async function logAudit({
  userId,
  userEmail,
  action,
  entity,
  entityId,
  changes,
  ipAddress,
  userAgent,
}: {
  userId?: string
  userEmail?: string
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'EXPORT' | 'VIEW'
  entity: string
  entityId?: string
  changes?: Record<string, { old?: unknown; new?: unknown }>
  ipAddress?: string
  userAgent?: string
}) {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        userEmail,
        action,
        entity,
        entityId,
        // Serialised, because `AuditLog.changes` is `String?` and always was.
        //
        // This parameter is declared as an object and was handed straight to
        // Prisma behind an `as any`, so every call that passed `changes` was
        // rejected at the client with "Expected String or Null, provided
        // Object" -- and the catch below swallowed it. The audit row was not
        // written at all: not a mangled `changes` column, no row. Coach
        // application decisions have been going unrecorded on that path, and the
        // two review transitions added alongside this would have done the same.
        //
        // JSON rather than a widened column, because nothing reads this field
        // programmatically today and every existing row has it null -- the
        // writes that would have populated it are exactly the ones that failed.
        changes: changes === undefined ? undefined : JSON.stringify(changes),
        ipAddress,
        userAgent,
      },
    })
  } catch (e) {
    // Swallowed on purpose: an audit write must not turn a member's completed
    // action into a 500. It is also why an audit row is an interim record and
    // not a guarantee -- anything that must not be lost needs a row written in
    // the same transaction as the thing it describes.
    console.error('Audit log failed:', e)
  }
}
