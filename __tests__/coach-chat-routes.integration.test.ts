/**
 * @jest-environment node
 */

/**
 * The storefront chat API end to end, session mocked. Proves the two rules the
 * chatbox exists under: registration before contact is enforced AT THE API (not
 * by hiding a button), and Block is honoured in both directions before any write.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const route = require('@/app/api/coach/chat/[handle]/route') as typeof import('@/app/api/coach/chat/[handle]/route')
const { postMessage } = require('@/lib/coach-chat/threads') as typeof import('@/lib/coach-chat/threads')
const { blockUser } = require('@/lib/social/block') as typeof import('@/lib/social/block')
const { createOffer } = require('@/lib/coach-offers/offers') as typeof import('@/lib/coach-offers/offers')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

let coachUserId: string
let coachHandle: string
let draftCoachHandle: string
let buyerId: string
let otherBuyerId: string

function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}
async function makeUser(role: 'COACH' | 'MEMBER') {
  n += 1
  const user = await prisma.user.create({
    data: { email: `cchat-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
    select: { id: true },
  })
  return user.id
}
async function makeCoach(isPublished: boolean) {
  const userId = await makeUser('COACH')
  const handle = `cchat-${n}-${run}`
  await prisma.coachProfile.create({
    data: { userId, handle, displayName: `Coach ${n}`, title: 'T', about: 'a', isPublished },
  })
  return { userId, handle }
}
function jsonReq(body: unknown): Request {
  return new Request('http://coach.localhost/api/coach/chat/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
function ctx(handle: string) {
  return { params: Promise.resolve({ handle }) } as unknown as Parameters<typeof route.POST>[1]
}
function getReq() {
  return new Request('http://coach.localhost/api/coach/chat/x')
}
function threadCount(userId: string) {
  return prisma.conversation.count({ where: { participants: { some: { userId } } } })
}

beforeEach(async () => {
  // Fresh people every test, so no thread or block leaks between cases.
  const coach = await makeCoach(true)
  coachUserId = coach.userId
  coachHandle = coach.handle
  draftCoachHandle = (await makeCoach(false)).handle
  buyerId = await makeUser('MEMBER')
  otherBuyerId = await makeUser('MEMBER')
  getServerSession.mockReset()
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/coach/chat/[handle]', () => {
  it('REGRESSION: a signed-out visitor is refused at the API, not just in the UI', async () => {
    // "Registration is mandatory" has to be a guard, not a disabled button.
    const messagesBefore = await prisma.message.count()
    const conversationsBefore = await prisma.conversation.count()
    getServerSession.mockResolvedValue(null)
    const res = await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    expect(res.status).toBe(401)
    expect(await prisma.message.count()).toBe(messagesBefore)
    expect(await prisma.conversation.count()).toBe(conversationsBefore)
  })

  it('a signed-in member opens a thread and the message lands', async () => {
    actAs(buyerId)
    const res = await route.POST(jsonReq({ body: 'Do you work with couples?' }), ctx(coachHandle))
    expect(res.status).toBe(201)
    const convo = await prisma.conversation.findFirst({
      where: { participants: { some: { userId: buyerId } } },
      include: { messages: true, participants: true },
    })
    expect(convo?.messages.map((m) => m.body)).toEqual(['Do you work with couples?'])
    expect(convo?.participants.map((p) => p.userId).sort()).toEqual([buyerId, coachUserId].sort())
  })

  it('a second message reuses the same thread rather than opening another', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'one' }), ctx(coachHandle))
    await route.POST(jsonReq({ body: 'two' }), ctx(coachHandle))
    expect(await threadCount(buyerId)).toBe(1)
  })

  it('REGRESSION: a blocked pair cannot open or post into a storefront thread', async () => {
    // Block already exists; the chatbox must honour it in BOTH directions.
    await blockUser(coachUserId, buyerId)
    actAs(buyerId)
    const res = await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    // 404, the same as GET and an unknown coach: a block is not an oracle.
    expect(res.status).toBe(404)
    // Refused before any write: no thread was created either.
    expect(await threadCount(buyerId)).toBe(0)
  })

  it('REGRESSION: a blocked pair gets byte-identical bodies from POST and GET', async () => {
    // If these ever differ, a blocked user can tell a block from a missing coach.
    await blockUser(coachUserId, buyerId)
    actAs(buyerId)
    const posted = await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const read = await route.GET(getReq(), ctx(coachHandle))
    const unknown = await route.POST(jsonReq({ body: 'hello' }), ctx('no-such-coach'))
    expect(posted.status).toBe(404)
    expect(read.status).toBe(404)
    const postedBody = await posted.text()
    expect(postedBody).toBe(await read.text())
    expect(postedBody).toBe(await unknown.text())
    expect(await threadCount(buyerId)).toBe(0)
  })

  it('REGRESSION: a block in the other direction is also refused', async () => {
    await blockUser(buyerId, coachUserId)
    actAs(buyerId)
    const res = await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    expect(res.status).toBe(404)
    expect(await threadCount(buyerId)).toBe(0)
  })

  it('REGRESSION: a block placed after the thread exists stops further posts', async () => {
    actAs(buyerId)
    expect((await route.POST(jsonReq({ body: 'first' }), ctx(coachHandle))).status).toBe(201)
    await blockUser(coachUserId, buyerId)
    expect((await route.POST(jsonReq({ body: 'second' }), ctx(coachHandle))).status).toBe(404)
    expect(
      await prisma.message.count({ where: { conversation: { participants: { some: { userId: buyerId } } } } })
    ).toBe(1)
  })

  it('an unpublished or unknown coach handle is a 404', async () => {
    actAs(buyerId)
    expect((await route.POST(jsonReq({ body: 'x' }), ctx('no-such-coach'))).status).toBe(404)
    expect((await route.POST(jsonReq({ body: 'x' }), ctx(draftCoachHandle))).status).toBe(404)
  })

  it('rejects an empty or oversized body', async () => {
    actAs(buyerId)
    expect((await route.POST(jsonReq({ body: '   ' }), ctx(coachHandle))).status).toBe(400)
    expect((await route.POST(jsonReq({ body: 'x'.repeat(5001) }), ctx(coachHandle))).status).toBe(400)
  })

  it('a coach cannot open a thread with herself through her own storefront', async () => {
    // Both participant rows would be the same user: refuse rather than 500.
    actAs(coachUserId)
    const res = await route.POST(jsonReq({ body: 'hello me' }), ctx(coachHandle))
    expect(res.status).toBe(400)
    expect(await threadCount(coachUserId)).toBe(0)
  })

  it('records the first inbound time on the thread', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const convo = await prisma.conversation.findFirst({
      where: { participants: { some: { userId: buyerId } } },
      select: { firstInboundAt: true, firstReplyAt: true },
    })
    expect(convo?.firstInboundAt).not.toBeNull()
    expect(convo?.firstReplyAt).toBeNull()
  })

  it('REGRESSION: a coach replying into the thread stamps the reply time', async () => {
    // A coach replies from her inbox, i.e. into an existing conversation id. The
    // storefront route is the buyer's door, so this goes through the repository.
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const convo = await prisma.conversation.findFirstOrThrow({
      where: { participants: { some: { userId: buyerId } } },
      select: { id: true },
    })
    const sent = await postMessage({ conversationId: convo.id, senderUserId: coachUserId, body: 'yes, I do' })
    expect(sent).not.toBeNull()
    const after = await prisma.conversation.findUnique({
      where: { id: convo.id },
      select: { firstReplyAt: true },
    })
    expect(after?.firstReplyAt).not.toBeNull()
  })

  it('a non-participant cannot post into someone elses thread', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const convo = await prisma.conversation.findFirstOrThrow({
      where: { participants: { some: { userId: buyerId } } },
      select: { id: true },
    })
    expect(
      await postMessage({ conversationId: convo.id, senderUserId: otherBuyerId, body: 'intruder' })
    ).toBeNull()
    expect(await prisma.message.count({ where: { conversationId: convo.id } })).toBe(1)
  })
})

describe('GET /api/coach/chat/[handle]', () => {
  it('returns the thread for a participant', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const res = await route.GET(getReq(), ctx(coachHandle))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.messages.map((m: { body: string }) => m.body)).toEqual(['hello'])
    expect(typeof body.coachOnline).toBe('boolean')
  })

  it('returns an empty thread rather than 404 before the first message', async () => {
    actAs(otherBuyerId)
    const res = await route.GET(getReq(), ctx(coachHandle))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.messages).toEqual([])
    expect(body.conversationId).toBeNull()
  })

  it('does not show one buyer another buyers thread', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'private' }), ctx(coachHandle))
    actAs(otherBuyerId)
    const body = await (await route.GET(getReq(), ctx(coachHandle))).json()
    expect(body.messages).toEqual([])
  })

  it('REGRESSION: a blocked buyer cannot re-read the thread (404, not an oracle)', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'before the block' }), ctx(coachHandle))
    await blockUser(coachUserId, buyerId)
    const res = await route.GET(getReq(), ctx(coachHandle))
    expect(res.status).toBe(404)
    expect(JSON.stringify(await res.json())).not.toContain('before the block')
  })

  it('REGRESSION: a block in the other direction is also a 404 on read', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'before the block' }), ctx(coachHandle))
    await blockUser(buyerId, coachUserId)
    expect((await route.GET(getReq(), ctx(coachHandle))).status).toBe(404)
  })

  it('an OFFER message carries its card; a TEXT message carries none', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'Can you do a custom session?' }), ctx(coachHandle))
    const convo = await prisma.conversation.findFirstOrThrow({
      where: { participants: { some: { userId: buyerId } } },
      select: { id: true },
    })
    const counselor = await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        firstName: 'C',
        lastName: 'C',
        emailAddress: `cchat-offer-${run}-${n}@test.invalid`,
        hourlyRateCents: 10_000,
        isApproved: true,
        payoutsEnabled: true,
      },
      select: { id: true },
    })
    const buyer = await prisma.user.findUniqueOrThrow({ where: { id: buyerId }, select: { subjectId: true } })
    const offer = await createOffer({
      counselorId: counselor.id,
      subjectId: buyer.subjectId,
      conversationId: convo.id,
      senderUserId: coachUserId,
      kind: 'CUSTOM_SESSION',
      title: 'Ninety minutes, just for you',
      description: null,
      amountCents: 15_000,
      currency: 'USD',
      includedDeliverables: 'One ninety-minute session and notes.',
      exclusions: 'No crisis support.',
      durationLabel: '90 minutes',
      deliveryDays: null,
      expiresInDays: 7,
      moderationFlag: null,
    })

    const body = await (await route.GET(getReq(), ctx(coachHandle))).json()
    const [text, offerMessage] = body.messages
    expect(text.offerId).toBeNull()
    expect(text.offer).toBeNull()
    expect(offerMessage.kind).toBe('OFFER')
    expect(offerMessage.offerId).toBe(offer!.id)
    expect(offerMessage.offer).toEqual(
      expect.objectContaining({
        title: 'Ninety minutes, just for you',
        amountCents: 15_000,
        currency: 'USD',
        status: 'SENT',
        durationLabel: '90 minutes',
      })
    )
    expect(offerMessage.offer).not.toHaveProperty('contentHash')
    expect(offerMessage.offer).not.toHaveProperty('subjectId')
    expect(offerMessage.offer).not.toHaveProperty('counselorId')

    // A non-participant still gets nothing.
    actAs(otherBuyerId)
    expect((await (await route.GET(getReq(), ctx(coachHandle))).json()).messages).toEqual([])
  })

  it('401 for a signed-out visitor', async () => {
    getServerSession.mockResolvedValue(null)
    const res = await route.GET(getReq(), ctx(coachHandle))
    expect(res.status).toBe(401)
  })

  it('an unpublished or unknown coach handle is a 404', async () => {
    actAs(buyerId)
    expect((await route.GET(getReq(), ctx('no-such-coach'))).status).toBe(404)
    expect((await route.GET(getReq(), ctx(draftCoachHandle))).status).toBe(404)
  })
})
