/**
 * Generates the production cryptographic material for the PHI layer.
 *
 *   npm run keys:generate
 *
 * Writes to .env.production.local, which .gitignore already covers via
 * `.env.*`. The file is a transport medium, not a store: copy the values into
 * your secret manager and delete it.
 *
 * Refuses to overwrite an existing file. Regenerating ENCRYPTION_KEY after data
 * has been sealed with the old one makes every users_phi row permanently
 * unreadable, so clobbering is not something to do by accident.
 *
 * Why the keys must differ from each other
 * ---------------------------------------
 *   ENCRYPTION_KEY   opens the ciphertext in users_phi and ai_chat_messages.
 *   BLIND_INDEX_KEY  computes the deterministic lookup hash for emailHmac.
 *
 * Held separately, whoever can compute a blind index can confirm that a guessed
 * email is present but cannot decrypt anything, and whoever holds the
 * encryption key cannot search. Using one value for both collapses that into a
 * single point of compromise and throws away the whole benefit.
 *
 * PHI_KEK / WRAPPED_DEK
 * ---------------------
 * The envelope layer: PHI_KEK is the 32-byte key-encryption-key for the env
 * KEK provider, and WRAPPED_DEK is a fresh data-encryption-key generated here
 * and wrapped under that same PHI_KEK, at activeVersion 2. They are generated
 * as a matched pair -- WRAPPED_DEK is only ever readable with this PHI_KEK --
 * so they must travel to the secret manager together and never be recombined
 * with a PHI_KEK or WRAPPED_DEK from a different run.
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { EnvKekProvider } from '../src/lib/crypto/env-kek'

const OUT = path.resolve(process.cwd(), '.env.production.local')

const keys = {
  // 32 bytes = AES-256. Consumed as hex by src/lib/encryption.ts.
  ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  // 32 bytes for HMAC-SHA256.
  BLIND_INDEX_KEY: crypto.randomBytes(32).toString('hex'),
  // Legacy hashData() pepper.
  HASH_SALT: crypto.randomBytes(16).toString('hex'),
  // 32-byte KEK for the env provider, and a fresh wrapped DEK envelope.
  PHI_KEK: crypto.randomBytes(32).toString('hex'),
}

async function main() {
  if (fs.existsSync(OUT)) {
    console.error(`${OUT} already exists.`)
    console.error('Refusing to overwrite: regenerating ENCRYPTION_KEY after data has')
    console.error('been sealed makes every existing users_phi row unreadable forever.')
    console.error('Delete the file by hand if you are certain you want new keys.')
    process.exitCode = 1
    return
  }

  const distinct = new Set(Object.values(keys))
  if (distinct.size !== Object.keys(keys).length) {
    throw new Error('generated keys collided — refusing to write')
  }

  // Generate a fresh DEK and wrap it under PHI_KEK, at activeVersion 2 --
  // matching PHI_KEY_VERSION in src/lib/encryption.ts.
  const dek = crypto.randomBytes(32)
  const wrapped = await new EnvKekProvider(keys.PHI_KEK).wrapDek(dek)
  const wrappedDek = Buffer.from(
    JSON.stringify({ activeVersion: 2, keys: { '2': wrapped.toString('base64') } })
  ).toString('base64')

  const body = [
    '# MyVow production cryptographic material.',
    `# Generated ${new Date().toISOString()}.`,
    '#',
    '# TRANSPORT ONLY. Copy each value into your secret manager, verify it is',
    '# there, then delete this file. Do not commit it, paste it into a ticket,',
    '# or email it.',
    '#',
    '# ENCRYPTION_KEY and BLIND_INDEX_KEY must stay DIFFERENT from each other and',
    '# should ideally be readable by different sets of people. That split is what',
    '# stops one leaked secret from both locating and decrypting an identity.',
    '#',
    '# Losing ENCRYPTION_KEY after prisma/migrations/DROP_PLAINTEXT_PII.sql has',
    '# run means losing every identity on the platform permanently. Back it up',
    '# before that migration, not after.',
    '#',
    '# PHI_KEK and WRAPPED_DEK are a matched pair from this same run -- do not',
    '# mix WRAPPED_DEK from one generation with PHI_KEK from another.',
    '',
    ...Object.entries(keys).map(([k, v]) => `${k}=${v}`),
    `WRAPPED_DEK=${wrappedDek}`,
    '',
  ].join('\n')

  fs.writeFileSync(OUT, body, { mode: 0o600 })

  console.log(`Wrote ${path.basename(OUT)} (gitignored via .env.*)\n`)
  console.log('  ENCRYPTION_KEY    32 bytes, AES-256-GCM')
  console.log('  BLIND_INDEX_KEY   32 bytes, HMAC-SHA256 pepper — distinct from the above')
  console.log('  HASH_SALT         16 bytes')
  console.log('  PHI_KEK           32 bytes, wraps the DEK below')
  console.log('  WRAPPED_DEK       envelope: fresh DEK wrapped under PHI_KEK, v2 active\n')
  console.log('Values are deliberately not printed here. Next:')
  console.log('  1. Copy all five into the production secret manager.')
  console.log('  2. Back up ENCRYPTION_KEY and BLIND_INDEX_KEY somewhere recoverable.')
  console.log('  3. PHI_KEK and WRAPPED_DEK must be stored together -- WRAPPED_DEK is')
  console.log('     unreadable without this exact PHI_KEK.')
  console.log('  4. Confirm they are readable by the production runtime.')
  console.log(`  5. Delete ${path.basename(OUT)}.`)
  console.log('\nDo NOT reuse the dev keys in .env — they were generated on a')
  console.log('workstation and should never protect real people.')
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
