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
      data: { userId, userEmail, action, entity, entityId, changes: changes as any, ipAddress, userAgent },
    })
  } catch (e) {
    console.error('Audit log failed:', e)
  }
}
