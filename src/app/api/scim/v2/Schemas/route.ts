import type { NextRequest } from 'next/server'
import { guardScim, scimBaseUrl } from '@/lib/scim/route-helpers'
import { scimJson, scimList, SCHEMA } from '@/lib/scim/schema'

export const dynamic = 'force-dynamic'

function attr(
  name: string,
  type: string,
  extra: Record<string, unknown> = {}
) {
  return {
    name,
    type,
    multiValued: false,
    required: false,
    caseExact: false,
    mutability: 'readWrite',
    returned: 'default',
    uniqueness: 'none',
    ...extra,
  }
}

/**
 * GET /api/scim/v2/Schemas
 *
 * The User schema, listing the attributes MyVow reads. Deliberately the core
 * subset the roster uses -- userName, name, emails, active -- rather than the
 * full SCIM User, so the schema describes what actually happens.
 */
export async function GET(request: NextRequest) {
  const guard = await guardScim(request)
  if (!guard.ok) return guard.response

  const base = scimBaseUrl(request)
  const userSchema = {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:Schema'],
    id: SCHEMA.user,
    name: 'User',
    description: 'A church member provisioned from an identity provider.',
    attributes: [
      attr('userName', 'string', { required: true, uniqueness: 'server' }),
      attr('name', 'complex', {
        subAttributes: [attr('givenName', 'string'), attr('familyName', 'string'), attr('formatted', 'string')],
      }),
      attr('emails', 'complex', {
        multiValued: true,
        subAttributes: [attr('value', 'string'), attr('type', 'string'), attr('primary', 'boolean')],
      }),
      attr('active', 'boolean'),
    ],
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${SCHEMA.user}` },
  }
  return scimJson(scimList([userSchema], 1, 1))
}
