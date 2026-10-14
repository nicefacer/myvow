/**
 * The admin check for the shop admin routes. /api/admin is already gated to
 * admins by middleware; this is the second layer, read from the database.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { HttpError, requireActor } from '@/lib/coach-storefront/http'

export async function requireShopAdmin() {
  const actor = await requireActor()
  if (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Forbidden')
  return actor
}
