import type { NextRequest } from 'next/server'
import { guardScim, scimBaseUrl } from '@/lib/scim/route-helpers'
import { scimUser, scimList, scimJson, scimError } from '@/lib/scim/schema'
import { parseScimUser, parseUserNameFilter } from '@/lib/scim/parse'
import { findByUserName, listMemberships, provisionActiveMember } from '@/lib/scim/provision'

export const dynamic = 'force-dynamic'

/**
 * GET /api/scim/v2/Users
 *
 * Lists a church's provisioned members, or -- with `filter=userName eq "..."`,
 * which is how Entra ID checks whether a user already exists before creating
 * one -- returns the single match. The result is always scoped to the church
 * the token maps to.
 */
export async function GET(request: NextRequest) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const base = scimBaseUrl(request)
  const params = request.nextUrl.searchParams
  const email = parseUserNameFilter(params.get('filter'))

  if (email) {
    const view = await findByUserName(guard.churchId, email)
    const resources = view ? [scimUser(view, base)] : []
    return scimJson(scimList(resources, resources.length, 1))
  }

  const startIndex = Math.max(1, Number(params.get('startIndex')) || 1)
  const count = Math.min(200, Math.max(0, Number(params.get('count')) || 100))
  const { views, total } = await listMemberships(guard.churchId, startIndex, count)
  return scimJson(scimList(views.map((v) => scimUser(v, base)), total, startIndex))
}

/**
 * POST /api/scim/v2/Users
 *
 * Provisions a member. An account already active in this church is a SCIM
 * uniqueness conflict (409), which tells the IdP to update instead. A church at
 * its seat limit is refused, so provisioning cannot push a congregation past
 * its plan.
 */
export async function POST(request: NextRequest) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const body = await request.json().catch(() => null)
  const input = parseScimUser(body)
  if (!input) {
    return scimError(400, 'A userName (or a primary email) is required.', 'invalidValue')
  }

  const result = await provisionActiveMember(guard.churchId, input)
  if (!result.ok) {
    if (result.reason === 'conflict') {
      return scimError(409, 'A user with this userName already exists.', 'uniqueness')
    }
    return scimError(
      409,
      'This church has used all of its member seats. Free a seat or raise the plan.',
      'noTarget'
    )
  }

  return scimJson(scimUser(result.view, scimBaseUrl(request)), result.created ? 201 : 200)
}
