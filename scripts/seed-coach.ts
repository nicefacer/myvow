import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const email = 'testcoach@myvow.app'
  const password = await bcrypt.hash('Password123!', 12)

  // 1. Create base User
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      firstName: 'Test',
      lastName: 'Coach',
      password,
      role: 'MEMBER',
    }
  })

  // 2. Create CoachUser
  const coachUser = await prisma.coachUser.upsert({
    where: { email },
    update: {},
    create: {
      email,
      firstName: 'Test',
      lastName: 'Coach',
      passwordHash: password,
      xp: 450,
      currentStreak: 3,
      currentStage: 'Healing'
    }
  })

  console.log('Successfully created test coach user:')
  console.log('Email:', email)
  console.log('Password:', 'Password123!')
}

main().catch(console.error).finally(() => prisma.$disconnect())
