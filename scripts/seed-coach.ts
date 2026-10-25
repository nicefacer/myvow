/**
 * Seed a working COACH account for local testing.
 *
 *   npx ts-node --project scripts/tsconfig.json scripts/seed-coach.ts
 *
 * Mirrors the real registration write-path (src/app/api/auth/register/route.ts):
 * a base User row PLUS a sealed identity in users_phi. Both are required -- the
 * dashboards resolve names through the sealed record, and requireUser() bounces
 * an account that has a User row but no sealed identity straight back to login.
 *
 * The account signs in with email + password. The second factor is a six-digit
 * code, emailed to the account and entered in the browser at the /auth/verify
 * gate; there is no way to pre-satisfy it from a script, and that is by design.
 *
 * Idempotent: re-running upserts the account and re-seals the identity.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { initEncryption } from '@/lib/crypto/data-key'
import { sealIdentity } from '@/lib/identity'
import { regionForCountry } from '@/lib/residency/regions'

const prisma = new PrismaClient()

async function main() {
  await initEncryption()

  const email = 'testcoach@myvow.online'
  const rawPassword = 'CoachTest123!'
  const firstName = 'Test'
  const lastName = 'Coach'
  const password = await bcrypt.hash(rawPassword, 12)

  const user = await prisma.user.upsert({
    where: { email },
    // Promote an existing account and reset the password, so a rerun always
    // yields a known-good COACH login.
    update: { role: 'COACH', password, isActive: true },
    create: {
      email,
      firstName,
      lastName,
      displayName: `${firstName} ${lastName}`,
      password,
      role: 'COACH',
      isActive: true,
      isFirstLogin: true,
      residencyCountry: 'US',
      dataRegion: regionForCountry('US'),
    },
  })

  await sealIdentity({ userId: user.id, firstName, lastName, email })

  console.log('\nCoach account ready:')
  console.log('  Email:    ', email)
  console.log('  Password: ', rawPassword)
  console.log('  Role:     ', user.role)
  console.log('  Login at: ', 'http://coach.localhost:3000/auth/o/login')
  console.log('\nFirst login will ask for a six-digit code emailed to this account.\n')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
