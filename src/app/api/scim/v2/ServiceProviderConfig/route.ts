import type { NextRequest } from 'next/server'
import { guardScim, scimBaseUrl } from '@/lib/scim/route-helpers'
import { scimJson, SCHEMA } from '@/lib/scim/schema'

export const dynamic = 'force-dynamic'

/**
 * GET /api/scim/v2/ServiceProviderConfig
 *
 * What this SCIM implementation supports, so an identity provider configures
 * itself correctly: PATCH and filtering yes; bulk, sort, change-password and
 * ETags no; a bearer token for authentication.
 */
export async function GET(request: NextRequest) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const base = scimBaseUrl(request)
  return scimJson({
    schemas: [SCHEMA.serviceProviderConfig],
    documentationUri: `${request.nextUrl.origin}/church`,
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [
      {
        type: 'oauthbearertoken',
        name: 'OAuth Bearer Token',
        description: 'Authentication using a MyVow SCIM bearer token, scoped to one church.',
        primary: true,
      },
    ],
    meta: { resourceType: 'ServiceProviderConfig', location: `${base}/ServiceProviderConfig` },
  })
}
