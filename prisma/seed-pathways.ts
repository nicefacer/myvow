import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const pathwayModules = [
  // Pathway 1: First 72 Hours After Discovery
  {
    category: 'PATHWAY_DAY',
    title: 'First 72 Hours: Day 1 - Stillness Over Action',
    content: 'When betrayal is first discovered, the immediate instinct is to act, confront, or panic. God calls you to stillness first. Do not make permanent decisions in the storm. "Be still, and know that I am God." Take this day to simply breathe and let the Lord be your refuge. You do not need to figure out tomorrow today.',
    reference: 'Psalm 46:10',
    tags: ['First 72 Hours After Discovery', 'Day 1', 'stillness', 'panic']
  },
  {
    category: 'PATHWAY_DAY',
    title: 'First 72 Hours: Day 2 - Finding Your Anchor',
    content: 'Your identity is not in your marriage, nor is it destroyed by your husband\'s actions. Your anchor is Christ. "We have this hope as an anchor for the soul, firm and secure." Write down three things that are true about you in Christ, regardless of what is happening in your home.',
    reference: 'Hebrews 6:19',
    tags: ['First 72 Hours After Discovery', 'Day 2', 'identity', 'anchor']
  },
  {
    category: 'PATHWAY_DAY',
    title: 'First 72 Hours: Day 3 - Safe Boundaries',
    content: 'Grace does not mean accepting abuse or ongoing betrayal. God establishes boundaries, and you can too. "Above all else, guard your heart, for everything you do flows from it." Today, establish one physical or emotional boundary that protects your peace while the dust settles.',
    reference: 'Proverbs 4:23',
    tags: ['First 72 Hours After Discovery', 'Day 3', 'boundaries', 'protection']
  },
  
  // Pathway 4: Rebuilding Trust
  {
    category: 'PATHWAY_DAY',
    title: 'Rebuilding Trust: Day 1 - The Fruit of Repentance',
    content: 'True repentance is more than an apology; it is a change in direction. "Produce fruit in keeping with repentance." Do not rush to trust words. Look for consistent, verifiable actions. It is biblical to wait and watch for the fruit of change.',
    reference: 'Matthew 3:8',
    tags: ['Rebuilding Trust', 'Day 1', 'repentance', 'trust']
  },
  {
    category: 'PATHWAY_DAY',
    title: 'Rebuilding Trust: Day 2 - Forgiveness vs. Trust',
    content: 'Forgiveness is granted freely by grace, but trust must be earned over time. You can forgive someone while still requiring them to rebuild trust. "Bear with each other and forgive one another." Forgive to free your own soul, but let him do the work of rebuilding the bridge.',
    reference: 'Colossians 3:13',
    tags: ['Rebuilding Trust', 'Day 2', 'forgiveness', 'boundaries']
  }
]

async function main() {
  console.log('Seeding pathway modules...')
  for (const module of pathwayModules) {
    await prisma.knowledgeBaseArticle.create({
      data: module
    })
  }
  console.log('Seed completed successfully.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
