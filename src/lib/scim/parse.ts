/**
 * Reading the parts of SCIM request bodies MyVow acts on.
 *
 * SCIM is permissive and identity providers differ in exactly what they send,
 * so this is deliberately lenient: it extracts the few attributes the roster
 * cares about (userName/email, given and family name, active) and ignores the
 * rest, and it accepts the two PATCH shapes Entra ID uses interchangeably --
 * an operation with a `path`, and one whose `value` is an object.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { ScimUserInput } from './provision'

type Json = Record<string, unknown>

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

/** SCIM sends booleans as true/false or as the strings "True"/"False". */
function bool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') {
    if (/^true$/i.test(v)) return true
    if (/^false$/i.test(v)) return false
  }
  return undefined
}

/** The primary email from a SCIM `emails` array, or the first with a value. */
function primaryEmail(emails: unknown): string | undefined {
  if (!Array.isArray(emails)) return undefined
  const entries = emails.filter((e): e is Json => typeof e === 'object' && e !== null)
  const primary = entries.find((e) => e.primary === true)
  return str(primary?.value) ?? str(entries[0]?.value)
}

/**
 * A SCIM User body to the fields MyVow provisions on, or null if there is no
 * usable identifier. userName is the identifier; emails is a fallback for its
 * value. `active` defaults to true, which is what a create means.
 */
export function parseScimUser(body: unknown): ScimUserInput | null {
  if (typeof body !== 'object' || body === null) return null
  const b = body as Json
  const name = (typeof b.name === 'object' && b.name !== null ? b.name : {}) as Json

  const email = str(b.userName) ?? primaryEmail(b.emails)
  if (!email) return null

  return {
    email,
    firstName: str(name.givenName) ?? '',
    lastName: str(name.familyName) ?? '',
    active: bool(b.active) ?? true,
  }
}

/** Parses `userName eq "value"` from a SCIM filter, or null. */
export function parseUserNameFilter(filter: string | null): string | undefined {
  if (!filter) return undefined
  const match = /userName\s+eq\s+"([^"]+)"/i.exec(filter)
  return match ? match[1] : undefined
}

export interface ScimPatch {
  active?: boolean
  firstName?: string
  lastName?: string
}

/** Reads a path like `name.givenName` or `active` into a patch, from one value. */
function applyPathed(patch: ScimPatch, path: string, value: unknown) {
  const p = path.toLowerCase()
  if (p === 'active') {
    const b = bool(value)
    if (b !== undefined) patch.active = b
  } else if (p === 'name.givenname') {
    const s = str(value)
    if (s !== undefined) patch.firstName = s
  } else if (p === 'name.familyname') {
    const s = str(value)
    if (s !== undefined) patch.lastName = s
  }
}

/** Reads an object value (no path) into a patch: {active, name:{givenName,familyName}}. */
function applyObject(patch: ScimPatch, value: Json) {
  const b = bool(value.active)
  if (b !== undefined) patch.active = b
  const name = (typeof value.name === 'object' && value.name !== null ? value.name : {}) as Json
  const g = str(name.givenName)
  if (g !== undefined) patch.firstName = g
  const f = str(name.familyName)
  if (f !== undefined) patch.lastName = f
}

/**
 * The net effect of a SCIM PatchOp body on the fields MyVow tracks.
 *
 * Only replace and add change anything here; a remove of `active` is ignored
 * (there is nothing to remove it to). Later operations win over earlier ones,
 * which is the order the array defines.
 */
export function parsePatchOps(body: unknown): ScimPatch {
  const patch: ScimPatch = {}
  if (typeof body !== 'object' || body === null) return patch
  const ops = (body as Json).Operations ?? (body as Json).operations
  if (!Array.isArray(ops)) return patch

  for (const raw of ops) {
    if (typeof raw !== 'object' || raw === null) continue
    const op = raw as Json
    const kind = str(op.op)?.toLowerCase()
    if (kind !== 'replace' && kind !== 'add') continue

    const path = str(op.path)
    if (path) {
      applyPathed(patch, path, op.value)
    } else if (typeof op.value === 'object' && op.value !== null) {
      applyObject(patch, op.value as Json)
    }
  }
  return patch
}
