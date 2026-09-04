import { cookies } from 'next/headers'
import { prisma } from '@/lib/prisma'
import {
  activeGrantIdFromCookie,
  grantIsUsable,
  grantCoversScope,
  SCOPE_COOKIES,
  type AccessScope,
} from '@/lib/access-grants'

/**
 * Resolves the grant behind the current request, or null.
 *
 * The row is re-read every time rather than trusted from the cookie, which is
 * what makes a revocation take effect on the viewer's next page load instead
 * of whenever a self-describing token happens to expire. The scope is checked
 * here too, so a milestones cookie cannot be replayed at the roadmap.
 */
export async function activeGrantFor(
  scope: AccessScope
): Promise<{ id: string; label: string } | null> {
  const store = await cookies()
  const grantId = activeGrantIdFromCookie(store.get(SCOPE_COOKIES[scope].name)?.value)
  if (!grantId) return null

  const grant = await prisma.contentAccessGrant.findUnique({ where: { id: grantId } })
  if (!grant) return null
  if (!grantIsUsable(grant)) return null
  if (!grantCoversScope(grant, scope)) return null

  return { id: grant.id, label: grant.label }
}
