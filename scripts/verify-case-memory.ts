import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function run() {
  const testUserId = "test-user-" + Date.now()
  
  // 1. Create a dummy user
  const user = await prisma.user.create({
    data: {
      id: testUserId,
      email: testUserId + "@test.com",
      firstName: "Test",
      lastName: "User",
    }
  })

  // 2. Create the initial CovenantCaseProfile with empty assessmentData
  let profile = await prisma.covenantCaseProfile.create({
    data: {
      userId: testUserId,
      assessmentData: {}
    }
  })
  console.log("Initial profile assessmentData:", profile.assessmentData)

  // 3. Simulate first chat message where AI detects infidelity
  const firstExtractedFacts = {
    infidelity_status: {
      value: "Husband admitted to affair",
      confidenceScore: 90,
      sourceMessage: "He just told me he has been seeing another woman for 3 months."
    }
  }

  // Simulate route.ts onFinish merge logic
  let mergedData = { ...(profile.assessmentData as object) } as any
  for (const key in firstExtractedFacts) {
    if ((firstExtractedFacts as any)[key] && (firstExtractedFacts as any)[key].value !== null) {
      mergedData[key] = {
        ...(firstExtractedFacts as any)[key],
        dateRecorded: new Date().toISOString(),
        userConfirmation: false,
        lastUpdated: new Date().toISOString()
      }
    }
  }

  await prisma.covenantCaseProfile.update({
    where: { userId: testUserId },
    data: { assessmentData: mergedData }
  })
  
  profile = await prisma.covenantCaseProfile.findUniqueOrThrow({ where: { userId: testUserId } })
  console.log("After Chat 1:", profile.assessmentData)

  // 4. Simulate second chat message where AI detects separation
  const secondExtractedFacts = {
    living_arrangement: {
      value: "Living separately",
      confidenceScore: 100,
      sourceMessage: "He packed his bags and moved to a hotel yesterday."
    }
  }

  mergedData = { ...(profile.assessmentData as object) } as any
  for (const key in secondExtractedFacts) {
    if ((secondExtractedFacts as any)[key] && (secondExtractedFacts as any)[key].value !== null) {
      mergedData[key] = {
        ...(secondExtractedFacts as any)[key],
        dateRecorded: new Date().toISOString(),
        userConfirmation: false,
        lastUpdated: new Date().toISOString()
      }
    }
  }

  await prisma.covenantCaseProfile.update({
    where: { userId: testUserId },
    data: { assessmentData: mergedData }
  })

  profile = await prisma.covenantCaseProfile.findUniqueOrThrow({ where: { userId: testUserId } })
  console.log("After Chat 2:", profile.assessmentData)

  // 5. Cleanup
  await prisma.covenantCaseProfile.delete({ where: { userId: testUserId } })
  await prisma.user.delete({ where: { id: testUserId } })
  
  const finalData = profile.assessmentData as any
  if (finalData.infidelity_status && finalData.living_arrangement) {
    console.log("✅ SUCCESS: Database properly stores and merges memory fields.")
  } else {
    console.error("❌ FAILED: Memory fields were overwritten or not saved.")
  }
}

run().catch(console.error).finally(() => prisma.$disconnect())
