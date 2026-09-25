/**
 * End-to-end check of the identity / clinical separation.
 *
 *   npm run phi:verify
 *
 * Proves the guarantees against the real database rather than asserting them
 * in prose. Everything that writes runs inside a transaction that is rolled
 * back, so this is safe against a populated database.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { blindIndex, decryptFromBytes } from '../src/lib/encryption'
import { initEncryption } from '@/lib/crypto/data-key'
import {
  canUseContextClass,
  defaultContextClassFor,
  openMessageContent,
  openMessageStructured,
  permitsClinicalArtifacts,
  sealMessage,
} from '../src/lib/ai-chat-crypto'
import { classify } from './backfill-counselors'

const prisma = new PrismaClient()
let pass = 0
let fail = 0
const ok = (m: string) => { pass++; console.log('  PASS  ' + m) }
const bad = (m: string) => { fail++; console.log('  FAIL  ' + m) }
const check = (cond: boolean, m: string) => (cond ? ok(m) : bad(m))

// Each expected rejection runs in its own savepoint: a failed statement aborts
// the surrounding Postgres transaction, so without this only the first
// rejection would prove anything.
let sp = 0
async function rejects(tx: any, label: string, sql: string) {
  const name = 'sp' + ++sp
  await tx.$executeRawUnsafe(`SAVEPOINT ${name}`)
  try {
    await tx.$executeRawUnsafe(sql)
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`)
    bad(label + ' -- WAS ACCEPTED (should have been rejected)')
  } catch (e) {
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`)
    const m = String((e as Error).message).replace(/\s+/g, ' ')
    const hit = /(refusing to open a clinical case profile[^']*|may only hold PERSONAL_SUPPORT[^']*|violates check constraint "[^"]+"|does not belong to user)/.exec(m)
    ok(label + ' -- rejected: ' + (hit ? hit[1].slice(0, 70) : m.slice(0, 70)))
  }
}

async function main() {
  await initEncryption()
  console.log('\n[1] Sealed identity round-trips')
  const user = await prisma.user.findFirst({
    where: { phi: { isNot: null } },
    select: { id: true, email: true, firstName: true, lastName: true, phi: true },
  })
  if (!user?.phi) {
    bad('no sealed user found — run npm run phi:backfill')
  } else {
    const name = decryptFromBytes(user.phi.encryptedRealName)
    const email = decryptFromBytes(user.phi.encryptedEmailAddress)
    check(
      name === `${user.firstName} ${user.lastName}`.trim(),
      `real name decrypts to the original ("${name}")`
    )
    check(email === user.email.trim().toLowerCase(), 'email decrypts to the original')
    check(
      user.phi.emailHmac === blindIndex(user.email),
      'blind index is reproducible from the plaintext email'
    )
    const found = await prisma.userPhi.findUnique({
      where: { emailHmac: blindIndex(user.email) },
      select: { userId: true },
    })
    check(found?.userId === user.id, 'lookup by blind index finds the right account (login path)')
  }

  // Looks for the actual plaintext address inside the ciphertext. An earlier
  // version of this check searched for an '@' character, which fails at random:
  // AES-GCM output is indistinguishable from random bytes, so a stray 0x40 is
  // expected and means nothing.
  const cipherLeak = await prisma.$queryRawUnsafe<{ n: number }[]>(`
    SELECT count(*)::int n
    FROM "users_phi" p JOIN "User" u ON u."id" = p."userId"
    WHERE position(convert_to(lower(u."email"), 'UTF8') in p."encryptedEmailAddress") > 0`)
  check(cipherLeak[0].n === 0, 'no plaintext email appears inside the sealed column')

  console.log('\n[2] Assistant sealing round-trips')
  const sealed = sealMessage('he moved out on Tuesday', { risk_level: 'high' })
  check(
    openMessageContent({ ...sealed, content: null, structured: null }) === 'he moved out on Tuesday',
    'message content unseals to the original'
  )
  check(
    (openMessageStructured({ ...sealed, content: null, structured: null }) as any)?.risk_level === 'high',
    'structured payload unseals to the original'
  )
  check(
    openMessageContent({
      content: 'legacy row',
      structured: null,
      encryptedContent: null,
      encryptedStructured: null,
    }) === 'legacy row',
    'un-backfilled plaintext row still reads (dual-read window)'
  )

  console.log('\n[3] Role -> context mapping')
  check(defaultContextClassFor('MEMBER') === 'PERSONAL_SUPPORT', 'member  -> PERSONAL_SUPPORT')
  check(defaultContextClassFor('COACH') === 'PROVIDER_WORKBENCH', 'coach   -> PROVIDER_WORKBENCH')
  check(defaultContextClassFor('STAFF') === 'BUSINESS_OPERATIONS', 'staff   -> BUSINESS_OPERATIONS')
  check(defaultContextClassFor('ADMIN') === 'BUSINESS_OPERATIONS', 'admin   -> BUSINESS_OPERATIONS')
  check(defaultContextClassFor('SUPER_ADMIN') === 'BUSINESS_OPERATIONS', 'super   -> BUSINESS_OPERATIONS')
  check(defaultContextClassFor('VOLUNTEER') === 'BUSINESS_OPERATIONS', 'ambassador -> BUSINESS_OPERATIONS')
  check(!permitsClinicalArtifacts('PROVIDER_WORKBENCH'), 'coach workbench cannot produce clinical artifacts')
  check(!permitsClinicalArtifacts('BUSINESS_OPERATIONS'), 'business ops cannot produce clinical artifacts')
  check(permitsClinicalArtifacts('PERSONAL_SUPPORT'), 'personal support can')
  check(!canUseContextClass('MEMBER', 'BUSINESS_OPERATIONS'), 'a member cannot reclassify their own thread')
  check(canUseContextClass('COACH', 'PERSONAL_SUPPORT'), 'a coach may open a personal-support thread for themselves')

  console.log('\n[4] Counselor classification refuses to guess')
  check(
    classify({ licenseNumber: 'LIC1', licenseState: 'CA', designation: null, theologyFramework: null, credentials: null }).kind === 'classified',
    'licence + state -> classified clinical'
  )
  check(
    classify({ licenseNumber: null, licenseState: null, designation: null, theologyFramework: 'Reformed', credentials: 'M.Div, ordained' }).kind === 'classified',
    'ordination evidence -> classified pastoral'
  )
  check(classify(null).kind === 'unclear', 'no approved application -> not classified')
  check(
    classify({ licenseNumber: null, licenseState: null, designation: 'Coach', theologyFramework: null, credentials: null }).kind === 'unclear',
    'no evidence either way -> not classified (never guessed)'
  )

  console.log('\n[5] Database refuses the liability-creating writes')
  const target = await prisma.user.findFirst({ where: { role: 'MEMBER' }, select: { id: true, subjectId: true } })
  const other = await prisma.user.findFirst({ where: { NOT: { role: 'MEMBER' } }, select: { subjectId: true } })
  if (!target || !other) {
    bad('need at least one MEMBER and one non-member to test')
  } else {
    await prisma
      .$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`DELETE FROM "covenant_case_profiles" WHERE "userId" = '${target.id}'`)

        await rejects(tx, 'case profile opened from a coach workbench thread',
          `INSERT INTO "covenant_case_profiles" ("id","userId","originContextClass","updatedAt")
           VALUES ('t1','${target.id}','PROVIDER_WORKBENCH', now())`)

        await rejects(tx, 'case profile opened from a business operations thread',
          `INSERT INTO "covenant_case_profiles" ("id","userId","originContextClass","updatedAt")
           VALUES ('t2','${target.id}','BUSINESS_OPERATIONS', now())`)

        await rejects(tx, "case profile stamped with another person's proxy token",
          `INSERT INTO "covenant_case_profiles" ("id","userId","subjectId","updatedAt")
           VALUES ('t3','${target.id}','${other.subjectId}', now())`)

        await rejects(tx, 'member thread relabelled as a business record',
          `INSERT INTO "ai_conversations" ("id","userId","contextClass","principalRoleAtCreation","updatedAt")
           VALUES ('t4','${target.id}','BUSINESS_OPERATIONS','MEMBER', now())`)

        await rejects(tx, 'assistant message with neither plaintext nor ciphertext',
          `INSERT INTO "ai_conversations" ("id","userId","updatedAt") VALUES ('t5','${target.id}', now());
           INSERT INTO "ai_chat_messages" ("id","conversationId","role") VALUES ('m1','t5','user')`)

        throw new Error('__ROLLBACK__')
      })
      .catch((e) => {
        if ((e as Error).message !== '__ROLLBACK__') throw e
      })
  }

  console.log('\n[6] Erasure reaches the assistant transcript')
  const src = require('fs').readFileSync('src/lib/account-deletion.ts', 'utf8')
  check(src.includes('aiConversation.deleteMany'), 'account deletion removes AI conversations')
  check(src.includes('userPhi.deleteMany'), 'account deletion removes the sealed identity')

  console.log('\n[7] Legacy exposure still present (reported, not fixed here)')
  const unconsented = await prisma.covenantCaseProfile.count({ where: { consentAcknowledgedAt: null } })
  const staffProfiles = await prisma.$queryRawUnsafe<{ n: number }[]>(`
    SELECT count(*)::int n FROM "covenant_case_profiles" c JOIN "User" u ON u."id" = c."userId"
    WHERE u."role" NOT IN ('MEMBER','GUEST')`)
  console.log(`  NOTE  case profiles predating consent capture: ${unconsented}`)
  console.log(`  NOTE  case profiles held against non-member accounts: ${staffProfiles[0].n}`)
  if (staffProfiles[0].n > 0) {
    console.log('        These were created by the old auto-create behaviour and are')
    console.log('        still on disk. Review and purge them deliberately.')
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail) process.exitCode = 1
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
