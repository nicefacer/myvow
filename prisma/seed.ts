import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { seedDefaultCommunityRooms } from '../src/lib/community/seed-rooms'
import { seedCircle100Badge } from '../src/lib/prayer/seed-badge'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Seeding database...')

  // Create default admin user
  const adminPassword = await bcrypt.hash('Admin123!', 12)
  
  const admin = await prisma.user.upsert({
    where: { email: 'admin@myvow.app' },
    update: {},
    create: {
      email: 'admin@myvow.app',
      firstName: 'Admin',
      lastName: 'User',
      password: adminPassword,
      role: 'SUPER_ADMIN',
      emailVerified: new Date(),
    },
  })
  console.log(`✅ Admin user created: ${admin.email}`)

  // Create a test staff member
  const staffPassword = await bcrypt.hash('Staff123!', 12)
  
  const staff = await prisma.user.upsert({
    where: { email: 'staff@myvow.app' },
    update: {},
    create: {
      email: 'staff@myvow.app',
      firstName: 'Staff',
      lastName: 'Member',
      password: staffPassword,
      role: 'STAFF',
      emailVerified: new Date(),
    },
  })
  console.log(`✅ Staff user created: ${staff.email}`)

  // Create a test member
  const memberPassword = await bcrypt.hash('Member123!', 12)
  
  const member = await prisma.user.upsert({
    where: { email: 'member@myvow.app' },
    update: {},
    create: {
      email: 'member@myvow.app',
      firstName: 'Test',
      lastName: 'Member',
      password: memberPassword,
      role: 'MEMBER',
      emailVerified: new Date(),
    },
  })
  console.log(`✅ Member user created: ${member.email}`)

  await seedDefaultCommunityRooms(prisma)
  console.log('✅ Default community rooms seeded')

  await seedCircle100Badge(prisma)
  console.log('100 Circle badge seeded')

  console.log('')
  console.log('🎉 Seeding complete!')
  console.log('')
  console.log('📋 Default Credentials:')
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log('SUPER_ADMIN: admin@myvow.app / Admin123!')
  console.log('STAFF:       staff@myvow.app / Staff123!')
  console.log('MEMBER:      member@myvow.app / Member123!')
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
