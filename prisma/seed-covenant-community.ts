import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const rooms = [
  {
    name: 'Prayer and Encouragement',
    description: 'A safe space to share prayer requests and encourage one another.',
    privacyLevel: 'PRIVATE',
  },
  {
    name: 'Recently Discovered Infidelity',
    description: 'Support and guidance for the initial shock of discovery.',
    privacyLevel: 'PRIVATE',
  },
  {
    name: 'Husband Still Involved With Another Woman',
    description: 'Navigating the complex emotional and spiritual realities of ongoing betrayal.',
    privacyLevel: 'PRIVATE',
  },
  {
    name: 'Emotional Withdrawal and Separation',
    description: 'Support for those dealing with emotional distance or physical separation.',
    privacyLevel: 'PRIVATE',
  },
  {
    name: 'Reconciliation and Rebuilding Trust',
    description: 'For those actively working towards restoration and rebuilding the marriage covenant.',
    privacyLevel: 'PRIVATE',
  },
  {
    name: 'Daily RESTORE Accountability',
    description: 'Daily check-ins and accountability following the RESTORE pathway.',
    privacyLevel: 'PRIVATE',
  }
]

async function main() {
  console.log('Seeding Covenant Community Rooms...')
  for (const room of rooms) {
    const existingRoom = await prisma.covenantCommunityRoom.findFirst({
      where: { name: room.name }
    })
    
    if (!existingRoom) {
      await prisma.covenantCommunityRoom.create({
        data: room
      })
      console.log(`Created room: ${room.name}`)
    } else {
      console.log(`Room already exists: ${room.name}`)
    }
  }
  console.log('Finished seeding community rooms.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
