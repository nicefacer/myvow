import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// The "data flywheel" the pitch is built on. Users tap thumbs-up/down on an AI reply; when they
// opt in via the optional `contribute_transcript` flag, we store an anonymized snippet for
// curator review before it feeds into any retraining corpus.

const bodySchema = z.object({
  messageId: z.string().optional(),
  rating: z.enum(['THUMBS_UP', 'THUMBS_DOWN']),
  category: z.enum(['scripture', 'empathy', 'practicality', 'safety']).optional(),
  notes: z.string().max(2000).optional(),
  // When true, the user is explicitly consenting to have this snippet reviewed for training data.
  contributeTranscript: z.boolean().optional().default(false),
  input: z.string().max(4000).optional(),
  output: z.string().max(6000).optional(),
})

// Very light PII scrub — names/emails/phones the user might have typed.
// Not a substitute for a full DLP pass, but keeps obvious identifiers out of the training pool.
function anonymize(text: string | undefined): string | undefined {
  if (!text) return undefined
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]')
    .replace(/\b(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, '[phone]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[ssn]')
    .slice(0, 6000)
}

export async function POST(req: NextRequest) {
  try {
    const raw = await req.json().catch(() => ({}))
    const parsed = bodySchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json({ error: 'invalid_body', issues: parsed.error.issues }, { status: 400 })
    }

    // Session is optional — anonymous free-tier feedback still counts toward the flywheel.
    const session = await getServerSession(authOptions)
    const userId = session?.user ? (session.user as any).id : null

    const b = parsed.data
    await prisma.chatFeedback.create({
      data: {
        userId,
        messageId: b.messageId,
        rating: b.rating,
        category: b.category,
        notes: b.notes,
        anonymizedInput: b.contributeTranscript ? anonymize(b.input) : null,
        anonymizedOutput: b.contributeTranscript ? anonymize(b.output) : null,
        // Never auto-approve for training — a human curator has to flip this bit downstream.
        approvedForTraining: false,
      },
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[feedback POST]', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
