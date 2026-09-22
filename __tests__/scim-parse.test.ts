/**
 * Reading SCIM request bodies.
 *
 * Identity providers differ in exactly what they send, and Entra ID in
 * particular uses two PATCH shapes interchangeably -- an op with a path, and an
 * op whose value is an object -- and sends booleans as the strings "True" /
 * "False". These pin that MyVow reads both, and coerces those strings, so a
 * deprovision (active -> false) is never silently dropped.
 */
import { parseScimUser, parseUserNameFilter, parsePatchOps } from '@/lib/scim/parse'

describe('parseScimUser', () => {
  it('reads userName, names and active from a create body', () => {
    expect(
      parseScimUser({
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
        userName: 'dana@example.test',
        name: { givenName: 'Dana', familyName: 'Okafor' },
        active: true,
      })
    ).toEqual({ email: 'dana@example.test', firstName: 'Dana', lastName: 'Okafor', active: true })
  })

  it('falls back to the primary email when userName is absent', () => {
    const parsed = parseScimUser({
      emails: [
        { value: 'secondary@example.test', primary: false },
        { value: 'primary@example.test', primary: true },
      ],
    })
    expect(parsed?.email).toBe('primary@example.test')
  })

  it('defaults active to true (a create means active)', () => {
    expect(parseScimUser({ userName: 'x@y.z' })?.active).toBe(true)
  })

  it('coerces the string "False" to boolean false', () => {
    expect(parseScimUser({ userName: 'x@y.z', active: 'False' })?.active).toBe(false)
  })

  it('is null without any usable identifier', () => {
    expect(parseScimUser({ name: { givenName: 'Nobody' } })).toBeNull()
    expect(parseScimUser(null)).toBeNull()
  })
})

describe('parseUserNameFilter', () => {
  it('extracts the value from userName eq "..."', () => {
    expect(parseUserNameFilter('userName eq "dana@example.test"')).toBe('dana@example.test')
    expect(parseUserNameFilter('userName Eq "X@Y.Z"')).toBe('X@Y.Z')
  })

  it('is undefined for an unrelated or empty filter', () => {
    expect(parseUserNameFilter('displayName eq "Dana"')).toBeUndefined()
    expect(parseUserNameFilter(null)).toBeUndefined()
  })
})

describe('parsePatchOps', () => {
  it('reads active from a pathed replace op, coercing the string form', () => {
    expect(
      parsePatchOps({
        schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
        Operations: [{ op: 'Replace', path: 'active', value: 'False' }],
      })
    ).toEqual({ active: false })
  })

  it('reads active from an object-valued op with no path (Entra style)', () => {
    expect(
      parsePatchOps({ Operations: [{ op: 'replace', value: { active: false } }] })
    ).toEqual({ active: false })
  })

  it('reads names from pathed and object ops', () => {
    expect(
      parsePatchOps({
        Operations: [
          { op: 'replace', path: 'name.givenName', value: 'New' },
          { op: 'add', value: { name: { familyName: 'Name' } } },
        ],
      })
    ).toEqual({ firstName: 'New', lastName: 'Name' })
  })

  it('lets a later op win over an earlier one', () => {
    expect(
      parsePatchOps({
        Operations: [
          { op: 'replace', path: 'active', value: true },
          { op: 'replace', path: 'active', value: false },
        ],
      })
    ).toEqual({ active: false })
  })

  it('ignores remove and unknown ops, and a non-array body', () => {
    expect(parsePatchOps({ Operations: [{ op: 'remove', path: 'active' }] })).toEqual({})
    expect(parsePatchOps({})).toEqual({})
    expect(parsePatchOps(null)).toEqual({})
  })
})
