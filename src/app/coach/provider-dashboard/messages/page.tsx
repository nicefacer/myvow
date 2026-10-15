import { MessageSquare, User } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { getIdentities } from '@/lib/identity'
import { formatDistanceToNow } from 'date-fns'
import { MessageThread } from '@/components/coach/MessageThread'
import { OfferComposer } from '@/components/coach/offers/OfferComposer'
import { offerCardSelect, toOfferView } from '@/lib/coach-offers/offers'
import { offerEligibility, NOT_PAYABLE_MESSAGE } from '@/lib/coach-offers/eligibility'

export const metadata = { title: 'Messages | MyVow' }

export const dynamic = 'force-dynamic'

export default async function CoachMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>
}) {
  const user = await requireUser('/auth/o/login')
  const { c: selectedId } = await searchParams

  const conversations = await prisma.conversation.findMany({
    where: { participants: { some: { userId: user.id } } },
    orderBy: { lastMessageAt: 'desc' },
    take: 50,
    include: {
      participants: {
        // Names come from the sealed identity record, not the User join.
        include: { user: { select: { id: true, avatar: true } } },
      },
      messages: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
  })

  // Default to the most recent thread when none is selected.
  const activeId = selectedId ?? conversations[0]?.id ?? null

  const active = activeId
    ? await prisma.conversation.findFirst({
        where: { id: activeId, participants: { some: { userId: user.id } } },
        include: {
          messages: {
            orderBy: { createdAt: 'asc' },
            // An OFFER message carries its card; only the fields it renders.
            include: { offer: { select: offerCardSelect } },
          },
          participants: {
            include: { user: { select: { id: true } } },
          },
        },
      })
    : null

  // Both parties are entitled to each other's name, so this is a straight
  // resolve, not an audited reveal. One batch covers every participant across
  // the thread list, the active thread, and each message's sender.
  const identities = await getIdentities([
    ...conversations.flatMap((c) => c.participants.map((p) => p.userId)),
    ...(active?.participants.map((p) => p.userId) ?? []),
    ...(active?.messages.map((m) => m.senderId) ?? []),
  ])

  const nameFor = (userId: string) => {
    const identity = identities.get(userId)
    return identity ? `${identity.firstName} ${identity.lastName}`.trim() : null
  }

  // Offers go into a 1:1 thread only, and only from a coach who can be paid.
  const canOfferHere = !!active && active.groupId === null && active.participants.length === 2
  const eligibility = canOfferHere ? await offerEligibility(user.id) : null
  const offerBlockedReason =
    eligibility && !eligibility.ok
      ? eligibility.reason === 'NO_PROFILE'
        ? 'Offers are sent from your coach storefront. Set it up in My Services first.'
        : NOT_PAYABLE_MESSAGE
      : null
  // Her own published products, for a product-link offer.
  const offerProducts =
    eligibility && eligibility.ok
      ? await prisma.coachProduct.findMany({
          where: { profileId: eligibility.profileId, visibility: 'PUBLISHED' },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: { id: true, title: true, packages: { select: { id: true, name: true, priceCents: true }, orderBy: { priceCents: 'asc' } } },
        })
      : []
  const now = new Date()

  const otherName = (participants: { userId: string }[]) => {
    const otherId = participants.find((p) => p.userId !== user.id)?.userId
    return (otherId && nameFor(otherId)) || 'Conversation'
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Messages</h1>
        <p className="text-slate-500 mt-1">Direct conversations with the couples you serve.</p>
      </div>

      {conversations.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <MessageSquare className="w-10 h-10 text-slate-300 mx-auto mb-4" />
          <p className="text-sm text-slate-500">No conversations yet.</p>
          <p className="text-xs text-slate-400 mt-1">
            Threads appear here once a client reaches out, or once you start one.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Thread list */}
          <aside className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/60">
              <h2 className="font-semibold text-sm text-slate-700">
                {conversations.length} conversation{conversations.length === 1 ? '' : 's'}
              </h2>
            </div>
            <ul className="divide-y divide-slate-100 max-h-[32rem] overflow-y-auto">
              {conversations.map((conversation) => {
                const isActive = conversation.id === activeId
                const preview = conversation.messages[0]
                return (
                  <li key={conversation.id}>
                    <a
                      href={`/coach/provider-dashboard/messages?c=${conversation.id}`}
                      className={`block p-4 transition-colors ${
                        isActive ? 'bg-mv-mist' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-medium text-sm text-slate-900 truncate">
                          {otherName(conversation.participants)}
                        </span>
                        <span className="ml-auto text-[11px] text-slate-400 shrink-0">
                          {formatDistanceToNow(conversation.lastMessageAt, { addSuffix: true })}
                        </span>
                      </div>
                      {conversation.subject && (
                        <p className="text-xs font-medium text-mv-plum truncate">
                          {conversation.subject}
                        </p>
                      )}
                      {preview && (
                        <p className="text-xs text-slate-500 truncate mt-0.5">{preview.body}</p>
                      )}
                    </a>
                  </li>
                )
              })}
            </ul>
          </aside>

          {/* Active thread */}
          <div className="lg:col-span-2 space-y-4">
            {active ? (
              <>
              <MessageThread
                conversationId={active.id}
                currentUserId={user.id}
                title={otherName(active.participants)}
                subject={active.subject}
                messages={active.messages.map((m) => ({
                  id: m.id,
                  body: m.body,
                  createdAt: m.createdAt.toISOString(),
                  senderId: m.senderId,
                  senderName: nameFor(m.senderId) ?? 'Member',
                  offer: m.offer
                    ? { ...toOfferView(m.offer, now), expiresAt: m.offer.expiresAt.toISOString() }
                    : null,
                }))}
              />
              {canOfferHere && (
                <OfferComposer conversationId={active.id} blockedReason={offerBlockedReason} products={offerProducts} />
              )}
              </>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
                <p className="text-sm text-slate-500">Select a conversation to read it.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
