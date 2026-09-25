import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { supportAgent, type SupportAgentTurn } from '@/lib/ai/agents'
import { getUserPlan } from '@/lib/plans'

const bodySchema = z.object({
  message: z.string().min(1).max(2000),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() }))
    .max(20)
    .optional(),
})

/**
 * POST /api/support/ai-chat -- the instant AI support agent (Slice 6 item 1),
 * available to every plan. When the agent cannot resolve the question, it
 * opens a SupportTicket for a human automatically (the spec's "can create/
 * escalate a ticket when it cannot resolve"), carrying the conversation so
 * far as the ticket body -- the member does not have to retype anything.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  }

  const history: SupportAgentTurn[] = parsed.data.history ?? []
  const result = await supportAgent({ message: parsed.data.message, history })

  let ticketId: string | null = null
  if (result.shouldEscalate) {
    const plan = await getUserPlan(user.id)
    const priority = plan === 'STANDER' || plan === 'MIRACLE' ? 'PRIORITY' : 'NORMAL'
    const transcript = [...history, { role: 'user', content: parsed.data.message }, { role: 'assistant', content: result.reply }]
      .map((t) => `${t.role === 'user' ? 'Member' : 'AI agent'}: ${t.content}`)
      .join('\n\n')

    const ticket = await prisma.supportTicket.create({
      data: {
        userId: user.id,
        subject: parsed.data.message.slice(0, 80),
        body: transcript,
        category: 'AI escalation',
        priority,
        messages: {
          create: { authorUserId: user.id, body: transcript, isStaff: false },
        },
      },
      select: { id: true },
    })
    ticketId = ticket.id
  }

  return NextResponse.json({ reply: result.reply, shouldEscalate: result.shouldEscalate, ticketId })
}
