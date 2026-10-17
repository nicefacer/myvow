/**
 * Creates or updates the super-admin account.
 *
 * Credentials come from the environment — nothing is hardcoded, and there is
 * no fallback, so the script refuses to run rather than quietly seeding a
 * guessable password:
 *
 *   SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD='…' node create_admin.js
 */
const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcryptjs')

const prisma = new PrismaClient()

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL
  const password = process.env.SEED_ADMIN_PASSWORD

  if (!email || !password) {
    console.error(
      'Refusing to run: set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD.\n' +
        "  e.g. SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD='…' node create_admin.js"
    )
    process.exit(1)
  }

  if (password.length < 12) {
    console.error('Refusing to run: SEED_ADMIN_PASSWORD must be at least 12 characters.')
    process.exit(1)
  }

  const hashedPassword = await bcrypt.hash(password, 12)

  const user = await prisma.user.upsert({
    where: { email },
    update: { password: hashedPassword, role: 'SUPER_ADMIN' },
    create: {
      email,
      password: hashedPassword,
      role: 'SUPER_ADMIN',
      firstName: process.env.SEED_ADMIN_FIRST_NAME || 'System',
      lastName: process.env.SEED_ADMIN_LAST_NAME || 'Admin',
      // First sign-in must enter an emailed verification code before any dashboard is reachable.
      isFirstLogin: true,
    },
  })

  // Deliberately never logs the password.
  console.log(`Admin ready: ${user.email} (${user.role})`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
