/**
 * Entity details used across the legal pages.
 *
 * These are read from the environment so the published policies always carry
 * the real operating entity rather than a value hard-coded at build time.
 * Anything left unset renders as a clearly-marked placeholder and triggers the
 * "not yet finalised" banner on the legal pages — so an incomplete policy can
 * never look like a finished one.
 */

const PLACEHOLDER = '[TO BE COMPLETED]'

function fromEnv(value: string | undefined): { value: string; missing: boolean } {
  const trimmed = value?.trim()
  return trimmed ? { value: trimmed, missing: false } : { value: PLACEHOLDER, missing: true }
}

const fields = {
  legalName: fromEnv(process.env.NEXT_PUBLIC_LEGAL_ENTITY_NAME),
  tradingName: fromEnv(process.env.NEXT_PUBLIC_LEGAL_TRADING_NAME),
  address: fromEnv(process.env.NEXT_PUBLIC_LEGAL_ADDRESS),
  jurisdiction: fromEnv(process.env.NEXT_PUBLIC_LEGAL_JURISDICTION),
  registrationNumber: fromEnv(process.env.NEXT_PUBLIC_LEGAL_REGISTRATION_NUMBER),
  privacyContact: fromEnv(process.env.NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL),
  supportContact: fromEnv(process.env.NEXT_PUBLIC_SUPPORT_CONTACT_EMAIL),
  dpoContact: fromEnv(process.env.NEXT_PUBLIC_DPO_CONTACT_EMAIL),
}

export const LEGAL = {
  legalName: fields.legalName.value,
  tradingName: fields.tradingName.value,
  address: fields.address.value,
  jurisdiction: fields.jurisdiction.value,
  registrationNumber: fields.registrationNumber.value,
  privacyContact: fields.privacyContact.value,
  supportContact: fields.supportContact.value,
  dpoContact: fields.dpoContact.value,

  /** Product name used throughout the policies. */
  product: 'MyVow',

  /**
   * Last substantive revision of the policy text in this repository.
   *
   * Bumped on 31 October 2026, when the Consumer Terms, the Commercial Terms,
   * the US K-12 Terms, the US K-12 Data Processing Agreement, the Usage Policy
   * and the Responsible Disclosure Policy were published, and the /legal hub
   * grew the sections that index them.
   *
   * Before that, on 30 October 2026: the Site Terms, the License, the
   * Responsible AI Policy and the Cookie Preferences notice were published and
   * the Privacy Policy's cookie inventory was corrected.
   */
  lastUpdated: '31 October 2026',

  /** True while any entity detail is still unset. */
  get incomplete() {
    return Object.values(fields).some((f) => f.missing)
  },

  /** Names of the details still missing, for the on-page banner. */
  get missingFields(): string[] {
    return Object.entries(fields)
      .filter(([, f]) => f.missing)
      .map(([key]) => key)
  },
}
