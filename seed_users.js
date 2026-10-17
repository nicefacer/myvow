/**
 * Seeds one account per role for local development.
 *
 * The shared password comes from the environment — nothing is hardcoded, and
 * there is no fallback, so this cannot quietly create guessable accounts:
 *
 *   SEED_USER_PASSWORD='…' SEED_EMAIL_DOMAIN=myvow.test node seed_users.js
 *
 * Refuses to run against a production database.
 */
const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcryptjs')

const prisma = new PrismaClient()

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed test users with NODE_ENV=production.')
    process.exit(1)
  }

  const password = process.env.SEED_USER_PASSWORD
  const domain = process.env.SEED_EMAIL_DOMAIN

  if (!password || !domain) {
    console.error(
      'Refusing to run: set SEED_USER_PASSWORD and SEED_EMAIL_DOMAIN.\n' +
        "  e.g. SEED_USER_PASSWORD='…' SEED_EMAIL_DOMAIN=myvow.test node seed_users.js"
    )
    process.exit(1)
  }

  if (password.length < 12) {
    console.error('Refusing to run: SEED_USER_PASSWORD must be at least 12 characters.')
    process.exit(1)
  }

  const hashedPassword = await bcrypt.hash(password, 12)

  const users = [
    { local: 'admin', role: 'SUPER_ADMIN', firstName: 'System', lastName: 'Admin' },
    { local: 'user', role: 'MEMBER', firstName: 'Regular', lastName: 'User' },
    { local: 'staff', role: 'STAFF', firstName: 'System', lastName: 'Staff' },
    { local: 'coach', role: 'COACH', firstName: 'Life', lastName: 'Coach' },
    { local: 'ambassador', role: 'VOLUNTEER', firstName: 'Brand', lastName: 'Ambassador' },
  ]

  for (const u of users) {
    const email = `${u.local}@${domain}`
    await prisma.user.upsert({
      where: { email },
      update: { password: hashedPassword, role: u.role },
      create: {
        email,
        password: hashedPassword,
        role: u.role,
        firstName: u.firstName,
        lastName: u.lastName,
        // First sign-in must enter an emailed verification code before any dashboard is reachable.
        isFirstLogin: true,
      },
    })
    // Deliberately never logs the password.
    console.log(`Seeded ${email} (${u.role})`)
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
