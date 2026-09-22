import type { NextRequest } from 'next/server'
import { guardScim, scimBaseUrl } from '@/lib/scim/route-helpers'
import { scimJson, scimList, SCHEMA } from '@/lib/scim/schema'

export const dynamic = 'force-dynamic'

/**
 * GET /api/scim/v2/ResourceTypes
 *
 * The resource types this endpoint serves. MyVow provisions members only, so
 * the single type is User; there is no Group provisioning.
 */
export async function GET(request: NextRequest) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const base = scimBaseUrl(request)
  const user = {
    schemas: [SCHEMA.resourceType],
    id: 'User',
    name: 'User',
    endpoint: '/Users',
    description: 'A member of a church, provisioned from your identity provider.',
    schema: SCHEMA.user,
    meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/User` },
  }
  return scimJson(scimList([user], 1, 1))
}
