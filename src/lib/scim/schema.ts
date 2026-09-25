/**
 * SCIM 2.0 wire shapes: the schema URNs, the User resource, list and error
 * envelopes.
 *
 * Kept in one place so every route emits the same shapes an identity provider
 * (Entra ID, Okta) expects, and so a change to how a MyVow membership maps to a
 * SCIM user happens once. Nothing here reaches the database.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'

export const SCIM_CONTENT_TYPE = 'application/scim+json'

export const SCHEMA = {
  user: 'urn:ietf:params:scim:schemas:core:2.0:User',
  listResponse: 'urn:ietf:params:scim:api:messages:2.0:ListResponse',
  patchOp: 'urn:ietf:params:scim:api:messages:2.0:PatchOp',
  error: 'urn:ietf:params:scim:api:messages:2.0:Error',
  serviceProviderConfig: 'urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig',
  resourceType: 'urn:ietf:params:scim:schemas:core:2.0:ResourceType',
} as const

/** What a provisioned membership looks like to an IdP. */
export interface ScimUserView {
  membershipId: string
  email: string
  firstName: string
  lastName: string
  active: boolean
  createdAt: Date
  updatedAt: Date
}

/** A SCIM User resource. `id` is the ChurchMembership id -- the user in THIS church. */
export function scimUser(view: ScimUserView, baseUrl: string) {
  const displayName = [view.firstName, view.lastName].filter(Boolean).join(' ').trim()
  return {
    schemas: [SCHEMA.user],
    id: view.membershipId,
    userName: view.email,
    name: {
      givenName: view.firstName,
      familyName: view.lastName,
      formatted: displayName || view.email,
    },
    displayName: displayName || view.email,
    emails: [{ value: view.email, type: 'work', primary: true }],
    active: view.active,
    meta: {
      resourceType: 'User',
      created: view.createdAt.toISOString(),
      lastModified: view.updatedAt.toISOString(),
      location: `${baseUrl}/Users/${view.membershipId}`,
    },
  }
}

/** A SCIM ListResponse envelope. */
export function scimList(resources: unknown[], totalResults: number, startIndex = 1) {
  return {
    schemas: [SCHEMA.listResponse],
    totalResults,
    startIndex,
    itemsPerPage: resources.length,
    Resources: resources,
  }
}

const CONTENT_HEADERS = { 'content-type': SCIM_CONTENT_TYPE }

/** A SCIM JSON response with the SCIM media type. */
export function scimJson(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...CONTENT_HEADERS, ...extraHeaders } })
}

/**
 * A SCIM error envelope. `scimType` is set for the cases an IdP branches on --
 * uniqueness in particular, which tells Entra "this user already exists" so it
 * does a GET-then-PATCH instead of retrying the POST.
 */
export function scimError(status: number, detail: string, scimType?: string) {
  return scimJson(
    {
      schemas: [SCHEMA.error],
      detail,
      status: String(status),
      ...(scimType ? { scimType } : {}),
    },
    status
  )
}
