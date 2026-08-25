import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function run() {
  // Create an admin user for testing
  const admin = await prisma.user.upsert({
    where: { email: 'admin@test.com' },
    update: { role: 'ADMIN' },
    create: {
      email: 'admin@test.com',
      firstName: 'Admin',
      lastName: 'User',
      role: 'ADMIN',
    }
  })

  // Create a user who triggered an escalation
  const user1 = await prisma.user.upsert({
    where: { email: 'escalated@test.com' },
    update: {},
    create: {
      email: 'escalated@test.com',
      firstName: 'Jane',
      lastName: 'Doe',
    }
  })

  const profile1 = await prisma.covenantCaseProfile.upsert({
    where: { userId: user1.id },
    update: {
      escalationStatus: 'PENDING',
      escalationReason: 'User expressed urgent danger and severe distress.'
    },
    create: {
      userId: user1.id,
      escalationStatus: 'PENDING',
      escalationReason: 'User expressed urgent danger and severe distress.'
    }
  })

  // Create a user who requested a human review
  const user2 = await prisma.user.upsert({
    where: { email: 'review@test.com' },
    update: {},
    create: {
      email: 'review@test.com',
      firstName: 'Sarah',
      lastName: 'Smith',
    }
  })

  const profile2 = await prisma.covenantCaseProfile.upsert({
    where: { userId: user2.id },
    update: {},
    create: {
      userId: user2.id,
    }
  })

  await prisma.humanReview.create({
    data: {
      caseProfileId: profile2.id,
      submittedSummary: 'I am struggling with the boundary step and need a coach to read my AI conversation and give me personal advice.',
      status: 'PENDING'
    }
  })

  console.log("✅ Seeded Admin test data:")
  console.log(`Admin User: ${admin.email}`)
  console.log(`Created 1 Pending Escalation for ${user1.email}`)
  console.log(`Created 1 Pending Human Review for ${user2.email}`)
}

run().catch(console.error).finally(() => prisma.$disconnect())
