import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

// Free tier: 200 messages/month counting both directions (user + AI).
// Each API call counts as 2 messages, so 100 calls hits the cap and call 101 must be blocked.
const FREE_TIER_LIMIT = 200
const MESSAGES_PER_EXCHANGE = 2
const CALLS_TO_CAP = FREE_TIER_LIMIT / MESSAGES_PER_EXCHANGE // 100
const CALLS_TO_ATTEMPT = CALLS_TO_CAP + 1                    // 101

async function run() {
  const testUserId = 'limit-test-user-' + Date.now()

  await prisma.user.create({
    data: { id: testUserId, email: testUserId + '@test.com', firstName: 'Test', lastName: 'User' },
  })

  console.log(`Simulating ${CALLS_TO_ATTEMPT} API calls to /api/chatrestore/chat (cap = ${FREE_TIER_LIMIT} msgs)...`)

  let upgradeTriggered = false

  for (let i = 1; i <= CALLS_TO_ATTEMPT; i++) {
    const res = await fetch('http://localhost:3000/api/chatrestore/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: `Message ${i}: I need help.` }],
        userId: testUserId,
      }),
    })

    if (res.status === 403) {
      const data = await res.json()
      if (data.upgrade_required) {
        console.log(`✅ Call ${i} blocked successfully! Upgrade UI triggered.`)
        upgradeTriggered = true
        break
      }
    } else {
      // Silent per-call log — 100 lines is too noisy
      if (i % 10 === 0) console.log(`  ...call ${i} allowed`)
    }
  }

  await prisma.covenantSubscription.deleteMany({ where: { userId: testUserId } })
  await prisma.covenantCaseProfile.deleteMany({ where: { userId: testUserId } })
  await prisma.user.delete({ where: { id: testUserId } })

  if (!upgradeTriggered) {
    console.error(`❌ FAILED: API did not block the user after ${CALLS_TO_CAP} calls (${FREE_TIER_LIMIT} messages).`)
    process.exit(1)
  }
}

run()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
