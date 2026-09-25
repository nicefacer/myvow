import {
  parseContactAddress,
  isValidContactAddress,
  ContactAddressError,
} from '@/lib/contact-address'

const valid = {
  houseNumber: '12',
  street: 'Maple Avenue',
  city: 'Austin',
  zip: '78701',
  state: 'TX',
  country: 'US',
}

describe('parseContactAddress', () => {
  it('accepts a complete address and normalises the country to upper case', () => {
    const parsed = parseContactAddress({ ...valid, country: 'us' })
    expect(parsed).toEqual(valid)
  })

  it('trims every field', () => {
    const parsed = parseContactAddress({
      houseNumber: '  12 ',
      street: ' Maple Avenue ',
      city: ' Austin',
      zip: '78701 ',
      state: ' TX ',
      country: ' us ',
    })
    expect(parsed).toEqual(valid)
  })

  it.each(['houseNumber', 'street', 'city', 'zip', 'state', 'country'] as const)(
    'requires %s',
    (field) => {
      const missing = { ...valid, [field]: '   ' }
      expect(() => parseContactAddress(missing)).toThrow(ContactAddressError)
    }
  )

  it.each([
    { houseNumber: '12', street: 'PO Box 55' },
    { houseNumber: '12', street: 'P.O. Box 9' },
    { houseNumber: '12', street: 'post office box 3' },
    { houseNumber: 'POB 7', street: 'Maple Avenue' },
  ])('refuses a PO box (%o)', (override) => {
    expect(() => parseContactAddress({ ...valid, ...override })).toThrow(/PO box/i)
  })

  it('does not mistake an ordinary street that contains "box" for a PO box', () => {
    expect(() =>
      parseContactAddress({ ...valid, street: 'Boxwood Lane' })
    ).not.toThrow()
  })

  it('rejects a country that is not a two-letter code', () => {
    expect(() => parseContactAddress({ ...valid, country: 'United States' })).toThrow(
      ContactAddressError
    )
  })

  it('rejects a non-object', () => {
    expect(() => parseContactAddress(null)).toThrow(ContactAddressError)
    expect(() => parseContactAddress('123 Main St')).toThrow(ContactAddressError)
  })
})

describe('isValidContactAddress', () => {
  it('is true for a complete address and false otherwise', () => {
    expect(isValidContactAddress(valid)).toBe(true)
    expect(isValidContactAddress({ ...valid, street: 'PO Box 1' })).toBe(false)
    expect(isValidContactAddress({})).toBe(false)
  })
})

export {}
