/**
 * WebAuthn relying-party settings, resolved from the environment.
 *
 * WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN let deployments override the defaults that
 * are derived from NEXT_PUBLIC_SITE_URL, so nothing about the host is baked
 * into the source.
 */

const DEV_ORIGIN = 'http://localhost:3000'

export const RP_NAME = process.env.WEBAUTHN_RP_NAME ?? 'MyVow'

export function getOrigin(): string {
  return process.env.WEBAUTHN_ORIGIN ?? process.env.NEXT_PUBLIC_SITE_URL ?? DEV_ORIGIN
}

export function getRpId(): string {
  if (process.env.WEBAUTHN_RP_ID) return process.env.WEBAUTHN_RP_ID
  try {
    return new URL(getOrigin()).hostname
  } catch {
    return 'localhost'
  }
}
