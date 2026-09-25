/**
 * Verifying a clinical provider's NPI against the national registry.
 *
 * "We verify the credential" has to mean something a couple can rely on when
 * they pick a therapist to trust with their marriage. This checks the NPI a
 * provider gives against NPPES -- the National Plan and Provider Enumeration
 * System, the CMS registry every US healthcare provider is enumerated in. The
 * API is public, free and unauthenticated (https://npiregistry.cms.hhs.gov/api).
 *
 * What this DOES establish: the NPI is real and active, it belongs to an
 * individual (not an organisation), the surname on record matches the one the
 * provider gave, and the registry lists a licence for them in the state they
 * claim. What it does NOT establish: that the state licence is currently in
 * good standing -- NPPES records a licence number, not its live status, so a
 * board suspension would not show here. verifyNpi() is explicit about that
 * boundary in its result, so no caller can present a registry match as a
 * clean-standing check it is not.
 *
 * The HTTP call is injectable so the verdict logic can be tested without the
 * network, and it is bounded by a timeout so a slow registry cannot wedge an
 * admin action.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** Where a verification landed. Ordered from strongest to weakest. */
export type NpiVerdict =
  /** NPI active, individual, surname matches, licence listed in the claimed state. */
  | 'verified'
  /** NPI is real and active, but the name or the state does not match the claim. */
  | 'mismatch'
  /** No active individual NPI with this number. */
  | 'not_found'
  /** The registry could not be reached or returned something unreadable. */
  | 'error'

export interface NpiCheck {
  npi: string
  expectedLastName: string
  /** Two-letter state code the provider claims to be licensed in. */
  expectedState: string
}

export interface NpiResult {
  verdict: NpiVerdict
  /** The name NPPES holds, when a record was found. For an admin to eyeball. */
  registryName: string | null
  /** States NPPES lists a licence in, when a record was found. */
  licensedStates: string[]
  /** One human-readable line, safe to store and to show an admin. */
  detail: string
  /** When the check ran. */
  checkedAt: Date
}

const NPPES_ENDPOINT = 'https://npiregistry.cms.hhs.gov/api/'
const DEFAULT_TIMEOUT_MS = 6000

/** A 10-digit NPI, the only shape NPPES accepts. */
export function isWellFormedNpi(npi: string): boolean {
  return /^\d{10}$/.test(npi.trim())
}

interface NppesTaxonomy {
  state?: string | null
  license?: string | null
  primary?: boolean
}

interface NppesResult {
  number?: string | number
  enumeration_type?: string
  basic?: { first_name?: string; last_name?: string; name?: string; organization_name?: string }
  taxonomies?: NppesTaxonomy[]
}

/** The fetch seam, so tests can supply a registry response without the network. */
export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean
  status: number
  json: () => Promise<unknown>
}>

function normalise(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

/**
 * Checks one NPI. Never throws: a registry outage is an 'error' verdict, not an
 * exception an admin action has to catch, because "could not check" is a real
 * outcome a reviewer needs to see, distinct from "checked and it failed".
 */
export async function verifyNpi(
  check: NpiCheck,
  deps: { fetch?: FetchLike; timeoutMs?: number; now?: () => Date } = {}
): Promise<NpiResult> {
  const now = deps.now ?? (() => new Date())
  const checkedAt = now()
  const npi = check.npi.trim()
  const expectedState = check.expectedState.trim().toUpperCase()

  if (!isWellFormedNpi(npi)) {
    return {
      verdict: 'not_found',
      registryName: null,
      licensedStates: [],
      detail: `"${npi}" is not a 10-digit NPI.`,
      checkedAt,
    }
  }

  const doFetch = deps.fetch ?? (globalThis.fetch as unknown as FetchLike)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)

  let payload: { result_count?: number; results?: NppesResult[] }
  try {
    const url = `${NPPES_ENDPOINT}?version=2.1&number=${encodeURIComponent(npi)}`
    const res = await doFetch(url, { signal: controller.signal })
    if (!res.ok) {
      return {
        verdict: 'error',
        registryName: null,
        licensedStates: [],
        detail: `The registry returned HTTP ${res.status}. Try again; do not treat this as a failed check.`,
        checkedAt,
      }
    }
    payload = (await res.json()) as { result_count?: number; results?: NppesResult[] }
  } catch {
    return {
      verdict: 'error',
      registryName: null,
      licensedStates: [],
      detail: 'The registry could not be reached. Try again; this is not a failed check.',
      checkedAt,
    }
  } finally {
    clearTimeout(timer)
  }

  const record = payload.results?.[0]
  if (!payload.result_count || !record || String(record.number ?? '') !== npi) {
    return {
      verdict: 'not_found',
      registryName: null,
      licensedStates: [],
      detail: 'No NPI with this number is enumerated in NPPES.',
      checkedAt,
    }
  }

  const registryName =
    [record.basic?.first_name, record.basic?.last_name].filter(Boolean).join(' ').trim() ||
    record.basic?.name ||
    record.basic?.organization_name ||
    null

  const licensedStates = Array.from(
    new Set(
      (record.taxonomies ?? [])
        .map((t) => (t.state ?? '').trim().toUpperCase())
        .filter((s) => s.length > 0)
    )
  )

  // An organisation NPI (NPI-2) is never an individual therapist.
  if (record.enumeration_type && record.enumeration_type !== 'NPI-1') {
    return {
      verdict: 'mismatch',
      registryName,
      licensedStates,
      detail: `NPI ${npi} is an organisation record, not an individual provider.`,
      checkedAt,
    }
  }

  const surnameMatches =
    normalise(record.basic?.last_name) !== '' &&
    normalise(record.basic?.last_name) === normalise(check.expectedLastName)
  const stateMatches = licensedStates.includes(expectedState)

  if (surnameMatches && stateMatches) {
    return {
      verdict: 'verified',
      registryName,
      licensedStates,
      detail: `NPI ${npi} is active for ${registryName}, licensed in ${expectedState}. Registry match only; state-board standing is not checked here.`,
      checkedAt,
    }
  }

  const reasons: string[] = []
  if (!surnameMatches) reasons.push(`surname does not match "${check.expectedLastName}"`)
  if (!stateMatches) {
    reasons.push(
      licensedStates.length > 0
        ? `no licence listed in ${expectedState} (registry lists: ${licensedStates.join(', ')})`
        : `no licensed state on record`
    )
  }
  return {
    verdict: 'mismatch',
    registryName,
    licensedStates,
    detail: `NPI ${npi} is real, but ${reasons.join('; ')}.`,
    checkedAt,
  }
}
