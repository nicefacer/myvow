/**
 * Shared entry checks for the SCIM routes.
 *
 * Every SCIM route authenticates the same way -- a church bearer token -- and
 * builds resource locations against the same base, so both live here and a
 * route stays a thin mapping from HTTP to the provisioning functions.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { NextRequest } from 'next/server'
import { authenticateScim } from './token'
import { scimError } from './schema'

export const SCIM_BASE_PATH = '/api/scim/v2'

/** The absolute base every SCIM resource location is built against. */
export function scimBaseUrl(request: NextRequest): string {
  return `${request.nextUrl.origin}${SCIM_BASE_PATH}`
}

export type ScimGuard =
  | { ok: true; churchId: string }
  | { ok: false; response: ReturnType<typeof scimError> }

/**
 * Authenticates a SCIM request, or yields a single 401.
 *
 * The 401 is identical for a missing, malformed, unknown or revoked token, so a
 * caller cannot tell them apart. On success the caller has the one churchId the
 * token maps to, and every query it makes is scoped to it.
 */
export async function guardScim(request: NextRequest): Promise<ScimGuard> {
  const auth = await authenticateScim(request.headers)
  if (!auth) {
    return { ok: false, response: scimError(401, 'Authorization required.') }
  }
  return { ok: true, churchId: auth.churchId }
}
