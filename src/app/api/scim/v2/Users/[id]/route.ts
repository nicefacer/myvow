import type { NextRequest } from 'next/server'
import { guardScim, scimBaseUrl } from '@/lib/scim/route-helpers'
import { scimUser, scimJson, scimError, SCIM_CONTENT_TYPE } from '@/lib/scim/schema'
import { parseScimUser, parsePatchOps } from '@/lib/scim/parse'
import {
  findByMembershipId,
  setMembershipActive,
  updateMemberNames,
} from '@/lib/scim/provision'

export const dynamic = 'force-dynamic'

/** GET /api/scim/v2/Users/{id} -- one provisioned member of this church. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const { id } = await params
  const view = await findByMembershipId(guard.churchId, id)
  if (!view) return scimError(404, 'No such user in this organisation.')
  return scimJson(scimUser(view, scimBaseUrl(request)))
}

/**
 * PUT /api/scim/v2/Users/{id} -- full replace.
 *
 * Applies the resource's `active` and names. Re-activating a removed member
 * consumes a seat and is refused when the plan is full.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const { id } = await params
  const body = await request.json().catch(() => null)
  const input = parseScimUser(body)
  if (!input) return scimError(400, 'A valid user resource is required.', 'invalidValue')

  const active = await setMembershipActive(guard.churchId, id, input.active)
  if (!active.ok) {
    if (active.reason === 'not_found') return scimError(404, 'No such user in this organisation.')
    return scimError(409, 'This church has used all of its member seats.', 'noTarget')
  }
  const view = await updateMemberNames(guard.churchId, id, {
    firstName: input.firstName || undefined,
    lastName: input.lastName || undefined,
  })
  return scimJson(scimUser(view ?? active.view, scimBaseUrl(request)))
}

/**
 * PATCH /api/scim/v2/Users/{id}
 *
 * The operation Entra ID uses to deprovision (active -> false) and to update
 * attributes. Both PATCH shapes -- an op with a path and an op with an object
 * value -- are handled by parsePatchOps.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const { id } = await params
  const body = await request.json().catch(() => null)
  const patch = parsePatchOps(body)

  // A membership must exist first, so an active-less name-only patch still 404s
  // on an unknown id rather than silently doing nothing.
  const current = await findByMembershipId(guard.churchId, id)
  if (!current) return scimError(404, 'No such user in this organisation.')

  if (patch.active !== undefined) {
    const active = await setMembershipActive(guard.churchId, id, patch.active)
    if (!active.ok) {
      if (active.reason === 'not_found') return scimError(404, 'No such user in this organisation.')
      return scimError(409, 'This church has used all of its member seats.', 'noTarget')
    }
  }

  const view = await updateMemberNames(guard.churchId, id, {
    firstName: patch.firstName,
    lastName: patch.lastName,
  })
  const latest = view ?? (await findByMembershipId(guard.churchId, id))
  return scimJson(scimUser(latest!, scimBaseUrl(request)))
}

/**
 * DELETE /api/scim/v2/Users/{id}
 *
 * Deprovisions the member from THIS church -- the membership is set inactive
 * and the seat is freed. The MyVow account is not deleted: the same person may
 * belong to other churches, and their own data is theirs. Returns 204.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const { id } = await params
  const result = await setMembershipActive(guard.churchId, id, false)
  if (!result.ok) return scimError(404, 'No such user in this organisation.')
  return new Response(null, { status: 204, headers: { 'content-type': SCIM_CONTENT_TYPE } })
}
