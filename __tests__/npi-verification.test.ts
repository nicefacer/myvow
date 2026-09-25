/**
 * NPI verification against the national registry.
 *
 * "We verify the credential" is a claim a couple relies on when they pick a
 * therapist, so the verdict logic is pinned hard: a real, matching individual
 * NPI verifies; a real NPI with the wrong name or state is a mismatch, not a
 * pass; an unreachable registry is 'error' (could-not-check), which is NOT the
 * same as 'not_found' (checked, and it is not there) -- a caller must be able
 * to tell "we could not check" from "it failed". The HTTP call is injected, so
 * none of this touches the network.
 */
import { verifyNpi, isWellFormedNpi, type FetchLike } from '@/lib/verification/npi'

const NOW = new Date('2026-09-21T00:00:00Z')

/** A fetch that returns one NPPES payload, and records the URL it was asked for. */
function registry(payload: unknown, opts: { ok?: boolean; status?: number } = {}): {
  fetch: FetchLike
  calls: string[]
} {
  const calls: string[] = []
  const fetch: FetchLike = async (url) => {
    calls.push(url)
    return {
      ok: opts.ok ?? true,
      status: opts.status ?? 200,
      json: async () => payload,
    }
  }
  return { fetch, calls }
}

/** One individual NPPES record. */
function individual(over: Record<string, unknown> = {}) {
  return {
    result_count: 1,
    results: [
      {
        number: '1234567890',
        enumeration_type: 'NPI-1',
        basic: { first_name: 'Dana', last_name: 'Okafor' },
        taxonomies: [{ code: '101YM0800X', desc: 'Counselor', state: 'TX', license: 'TX-55', primary: true }],
        ...over,
      },
    ],
  }
}

const check = { npi: '1234567890', expectedLastName: 'Okafor', expectedState: 'TX' }

describe('isWellFormedNpi', () => {
  it('accepts exactly ten digits and rejects everything else', () => {
    expect(isWellFormedNpi('1234567890')).toBe(true)
    expect(isWellFormedNpi(' 1234567890 ')).toBe(true)
    expect(isWellFormedNpi('123')).toBe(false)
    expect(isWellFormedNpi('12345678901')).toBe(false)
    expect(isWellFormedNpi('123456789X')).toBe(false)
  })
})

describe('verifyNpi', () => {
  it('verifies a real individual NPI whose name and state match', async () => {
    const { fetch, calls } = registry(individual())
    const r = await verifyNpi(check, { fetch, now: () => NOW })
    expect(r.verdict).toBe('verified')
    expect(r.registryName).toBe('Dana Okafor')
    expect(r.licensedStates).toEqual(['TX'])
    expect(r.checkedAt).toBe(NOW)
    // The boundary is always stated on a pass.
    expect(r.detail).toMatch(/state-board standing is not checked/i)
    expect(calls[0]).toContain('number=1234567890')
  })

  it('matches the surname case- and space-insensitively', async () => {
    const { fetch } = registry(individual({ basic: { first_name: 'Dana', last_name: 'OKAFOR' } }))
    const r = await verifyNpi({ ...check, expectedLastName: '  okafor ' }, { fetch })
    expect(r.verdict).toBe('verified')
  })

  it('is a mismatch, not a pass, when the surname differs', async () => {
    const { fetch } = registry(individual())
    const r = await verifyNpi({ ...check, expectedLastName: 'Smith' }, { fetch })
    expect(r.verdict).toBe('mismatch')
    expect(r.detail).toMatch(/surname does not match/i)
  })

  it('is a mismatch when no licence is listed in the claimed state', async () => {
    const { fetch } = registry(individual())
    const r = await verifyNpi({ ...check, expectedState: 'CA' }, { fetch })
    expect(r.verdict).toBe('mismatch')
    expect(r.detail).toMatch(/no licence listed in CA/i)
    expect(r.detail).toMatch(/TX/)
  })

  it('rejects an organisation NPI as a mismatch, never a therapist', async () => {
    const { fetch } = registry(
      individual({ enumeration_type: 'NPI-2', basic: { organization_name: 'A Clinic', last_name: 'Okafor' } })
    )
    const r = await verifyNpi(check, { fetch })
    expect(r.verdict).toBe('mismatch')
    expect(r.detail).toMatch(/organisation record/i)
  })

  it('returns not_found when the registry has no such number', async () => {
    const { fetch } = registry({ result_count: 0, results: [] })
    const r = await verifyNpi(check, { fetch })
    expect(r.verdict).toBe('not_found')
  })

  it('returns not_found for a malformed NPI without calling the registry', async () => {
    const { fetch, calls } = registry(individual())
    const r = await verifyNpi({ ...check, npi: '123' }, { fetch })
    expect(r.verdict).toBe('not_found')
    expect(calls).toHaveLength(0)
  })

  it('distinguishes could-not-check (error) from checked-and-absent (not_found)', async () => {
    const down = registry(null, { ok: false, status: 503 })
    expect((await verifyNpi(check, { fetch: down.fetch })).verdict).toBe('error')

    const threw: FetchLike = async () => {
      throw new Error('network')
    }
    const r = await verifyNpi(check, { fetch: threw })
    expect(r.verdict).toBe('error')
    expect(r.detail).toMatch(/not a failed check/i)
  })

  it('does not treat a record whose number differs as a match', async () => {
    // NPPES echoing a different number would be a bug on their side; we still
    // must not accept it as this NPI.
    const { fetch } = registry(individual({ number: '9999999999' }))
    const r = await verifyNpi(check, { fetch })
    expect(r.verdict).toBe('not_found')
  })
})
