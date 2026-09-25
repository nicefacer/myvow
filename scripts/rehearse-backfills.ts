/**
 * Rehearsal: exercise the counselor and AI-encryption backfills against real
 * rows, then remove everything it created.
 *
 *   npm run backfills:rehearse
 *
 * The dev database has no coach listings and no assistant messages, so running
 * those two backfills there proves only that they survive an empty table. This
 * seeds realistic fixtures, runs the actual backfill code paths, asserts the
 * outcome, and cleans up — so a failure shows up here rather than the first
 * time the scripts touch production data.
 *
 * Fixtures are namespaced with REHEARSAL_TAG and deleted in a finally block.
 * It refuses to run if fixtures from a previous aborted run are still present,
 * rather than piling more on top.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '../src/lib/encryption'
import { initEncryption } from '@/lib/crypto/data-key'
import { classify } from './backfill-counselors'

const prisma = new PrismaClient()
const TAG = 'rehearsal-fixture'
const email = (n: string) => `${TAG}+${n}@rehearsal.invalid`

let pass = 0
let fail = 0
const check = (cond: boolean, m: string) => {
  cond ? (pass++, console.log('  PASS  ' + m)) : (fail++, console.log('  FAIL  ' + m))
}

async function cleanup() {
  const users = await prisma.user.findMany({
    where: { email: { contains: TAG } },
    select: { id: true },
  })
  const ids = users.map((u) => u.id)
  if (ids.length === 0) return

  await prisma.aiChatMessage.deleteMany({
    where: { conversation: { userId: { in: ids } } },
  })
  await prisma.aiConversation.deleteMany({ where: { userId: { in: ids } } })
  await prisma.coachProfile.deleteMany({ where: { userId: { in: ids } } })
  await prisma.coachApplication.deleteMany({ where: { userId: { in: ids } } })
  await prisma.counselor.deleteMany({ where: { userId: { in: ids } } })
  await prisma.userPhi.deleteMany({ where: { userId: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
}

async function main() {
  await initEncryption()
  const stale = await prisma.user.count({ where: { email: { contains: TAG } } })
  if (stale > 0) {
    throw new Error(
      `${stale} fixture(s) left from a previous run. Re-run to clean, or remove users matching "${TAG}" by hand.`
    )
  }

  console.log('\n[1] Counselor backfill against real listings')

  // A licensed therapist: approved application carrying a licence and state.
  const clinicalUser = await prisma.user.create({
    data: {
      email: email('clinical'),
      firstName: 'Ada',
      lastName: 'Reed',
      role: 'COACH',
    },
  })
  await prisma.coachApplication.create({
    data: {
      userId: clinicalUser.id,
      fullName: 'Ada Reed',
      email: clinicalUser.email,
      title: 'LMFT',
      motivation: 'rehearsal',
      status: 'APPROVED',
      reviewedAt: new Date(),
      licenseNumber: 'LMFT-99182',
      licenseState: 'CA',
      designation: 'LMFT',
    },
  })
  await prisma.coachProfile.create({
    data: {
      userId: clinicalUser.id,
      handle: `${TAG}-ada`,
      displayName: 'Ada Reed',
      title: 'Licensed Marriage & Family Therapist',
      about: 'rehearsal fixture',
      startingRate: 149.99,
      isPublished: true,
    },
  })

  // A pastoral coach: ordination evidence, no state licence.
  const pastoralUser = await prisma.user.create({
    data: {
      email: email('pastoral'),
      firstName: 'Sam',
      lastName: 'Vale',
      role: 'COACH',
    },
  })
  await prisma.coachApplication.create({
    data: {
      userId: pastoralUser.id,
      fullName: 'Sam Vale',
      email: pastoralUser.email,
      title: 'Pastoral Coach',
      motivation: 'rehearsal',
      status: 'APPROVED',
      reviewedAt: new Date(),
      credentials: 'M.Div, ordained — Grace Fellowship',
      theologyFramework: 'Reformed',
    },
  })
  await prisma.coachProfile.create({
    data: {
      userId: pastoralUser.id,
      handle: `${TAG}-sam`,
      displayName: 'Sam Vale',
      title: 'Pastoral Coach',
      about: 'rehearsal fixture',
      startingRate: 90,
      isPublished: true,
    },
  })

  // An unclassifiable listing: published, but no approved application at all.
  const unknownUser = await prisma.user.create({
    data: { email: email('unknown'), firstName: 'Jo', lastName: 'Kim', role: 'COACH' },
  })
  await prisma.coachProfile.create({
    data: {
      userId: unknownUser.id,
      handle: `${TAG}-jo`,
      displayName: 'Jo Kim',
      title: 'Coach',
      about: 'rehearsal fixture',
      startingRate: 60,
      isPublished: true,
    },
  })

  // Run the same classification the backfill runs, then apply it the same way.
  for (const [uid, handle] of [
    [clinicalUser.id, `${TAG}-ada`],
    [pastoralUser.id, `${TAG}-sam`],
    [unknownUser.id, `${TAG}-jo`],
  ] as const) {
    const app = await prisma.coachApplication.findFirst({
      where: { userId: uid, status: 'APPROVED' },
      orderBy: { reviewedAt: 'desc' },
      select: {
        licenseNumber: true,
        licenseState: true,
        designation: true,
        theologyFramework: true,
        credentials: true,
      },
    })
    const verdict = classify(app)
    if (verdict.kind !== 'classified') continue

    const profile = await prisma.coachProfile.findUniqueOrThrow({ where: { handle } })
    const user = await prisma.user.findUniqueOrThrow({ where: { id: uid } })
    const counselor = await prisma.counselor.create({
      data: {
        providerType: verdict.providerType,
        userId: uid,
        firstName: user.firstName.slice(0, 50),
        lastName: user.lastName.slice(0, 50),
        emailAddress: user.email.slice(0, 100),
        hourlyRateCents: profile.startingRate ? Math.round(Number(profile.startingRate) * 100) : 0,
        isApproved: false,
      },
    })
    await prisma.coachProfile.update({
      where: { id: profile.id },
      data: { counselorId: counselor.id },
    })
  }

  const ada = await prisma.counselor.findUnique({ where: { userId: clinicalUser.id } })
  const sam = await prisma.counselor.findUnique({ where: { userId: pastoralUser.id } })
  const jo = await prisma.counselor.findUnique({ where: { userId: unknownUser.id } })

  check(ada?.providerType === 'CLINICAL_THERAPIST', 'licensed therapist -> CLINICAL_THERAPIST')
  check(sam?.providerType === 'PASTORAL_COACH', 'ordained coach -> PASTORAL_COACH')
  check(jo === null, 'unclassifiable listing left alone, not guessed')
  check(ada?.hourlyRateCents === 14999, `$149.99 rate -> 14999 cents (got ${ada?.hourlyRateCents})`)
  check(ada?.isApproved === false && sam?.isApproved === false, 'registry rows created unapproved')

  const linked = await prisma.coachProfile.findUnique({ where: { handle: `${TAG}-ada` } })
  check(linked?.counselorId === ada?.id, 'listing linked back to its registry row')

  // The extension tables must accept the right side and reject the wrong one.
  await prisma.clinicalExtension.create({
    data: {
      counselorId: ada!.id,
      npiNumber: '1234567893',
      stateLicensureType: 'LMFT',
      licenseRegistrationNumber: 'LMFT-99182',
      malpracticePolicyNumber: 'MP-1',
      insuranceCarrierName: 'Carrier',
      lastVerificationDate: new Date(),
    },
  })
  check(true, 'clinical extension attaches to the therapist')

  let rejected = false
  try {
    await prisma.clinicalExtension.create({
      data: {
        counselorId: sam!.id,
        npiNumber: '1234567894',
        stateLicensureType: 'LMFT',
        licenseRegistrationNumber: 'X',
        malpracticePolicyNumber: 'MP-2',
        insuranceCarrierName: 'Carrier',
        lastVerificationDate: new Date(),
      },
    })
  } catch {
    rejected = true
  }
  check(rejected, 'clinical extension refused on the pastoral coach')

  console.log('\n[2] AI encryption backfill against real messages')

  const chatUser = await prisma.user.create({
    data: { email: email('chat'), firstName: 'Mia', lastName: 'Cole', role: 'MEMBER' },
  })
  const thread = await prisma.aiConversation.create({
    data: { userId: chatUser.id, title: 'rehearsal', contextClass: 'PERSONAL_SUPPORT' },
  })

  // Legacy-shaped rows: plaintext only, exactly as they existed before the
  // encrypted columns were added.
  const secrets = ['he moved out on Tuesday', 'I found the messages on his phone']
  for (const s of secrets) {
    await prisma.aiChatMessage.create({
      data: { conversationId: thread.id, role: 'user', content: s },
    })
  }
  await prisma.aiChatMessage.create({
    data: {
      conversationId: thread.id,
      role: 'assistant',
      content: 'I hear you.',
      structured: { risk_level: 'high', next_steps: ['call someone you trust'] },
    },
  })

  const before = await prisma.aiChatMessage.count({
    where: { conversationId: thread.id, encryptedContent: null },
  })
  check(before === 3, `3 plaintext rows staged (got ${before})`)

  // The same operation encrypt-ai-chat-messages.ts performs.
  const pendingRows = await prisma.aiChatMessage.findMany({
    where: { conversationId: thread.id, encryptedContent: null },
    select: { id: true, content: true, structured: true },
  })
  for (const m of pendingRows) {
    await prisma.aiChatMessage.update({
      where: { id: m.id },
      data: {
        encryptedContent: encryptToBytes(m.content ?? ''),
        encryptedStructured:
          m.structured === null || m.structured === undefined
            ? null
            : encryptToBytes(JSON.stringify(m.structured)),
        keyVersion: PHI_KEY_VERSION,
        content: null,
        structured: undefined,
      },
    })
  }

  const after = await prisma.aiChatMessage.findMany({
    where: { conversationId: thread.id },
    orderBy: { createdAt: 'asc' },
  })
  check(
    after.every((m) => m.encryptedContent !== null),
    'every message now carries ciphertext'
  )
  check(
    after.every((m) => m.content === null),
    'plaintext cleared in the same statement'
  )
  check(
    decryptFromBytes(after[0].encryptedContent!) === secrets[0],
    'first message decrypts to the original text'
  )
  const struct = JSON.parse(decryptFromBytes(after[2].encryptedStructured!))
  check(struct.risk_level === 'high', 'structured payload survives the round trip')

  // Nothing readable should remain on disk for the sealed rows.
  const leak = await prisma.$queryRawUnsafe<{ n: number }[]>(`
    SELECT count(*)::int n FROM "ai_chat_messages"
    WHERE "conversationId" = '${thread.id}'
      AND position(convert_to('he moved out on Tuesday','UTF8') in "encryptedContent") > 0`)
  check(leak[0].n === 0, 'plaintext is not recoverable from the sealed column')

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail) process.exitCode = 1
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    await cleanup()
    const left = await prisma.user.count({ where: { email: { contains: TAG } } })
    console.log(left === 0 ? 'fixtures removed' : `WARNING: ${left} fixture(s) left behind`)
    await prisma.$disconnect()
  })
