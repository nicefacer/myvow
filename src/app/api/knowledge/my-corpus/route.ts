import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { libraryChoicesFor, setLibraryChoice } from '@/lib/knowledge/reach'
import { serverError, unauthorized } from '@/lib/knowledge/http'

/**
 * A member's own choice of which contributed libraries their assistant may
 * draw on.
 *
 * Keyed on the caller's own pseudonymous subject token, resolved from the
 * session here and never accepted from the request. A subjectId in a body
 * would let any member read or rewrite another's configuration, and this
 * endpoint is reachable by every signed-in account.
 *
 * GET returns every active library with where it stands for this member:
 * on because of their congregation, on because they asked, or off. Three
 * states rather than a boolean, because a member whose library vanished when
 * they left a church deserves to see why.
 */

const bodySchema = z.object({
  denominationId: z.string().uuid(),
  enabled: z.boolean(),
})

async function subjectFor(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  return user?.subjectId ?? null
}

export async function GET() {
  const subjectId = await subjectFor()
  if (!subjectId) return unauthorized()

  try {
    const libraries = await libraryChoicesFor(subjectId)
    return NextResponse.json({
      libraries,
      note: 'Material from a library you turn on may be quoted in an answer, always with the credit line its contributor agreed to. Your own congregation\'s preaching is handled separately and is not affected by this.',
    })
  } catch (err) {
    return serverError('corpus choices', err)
  }
}

export async function PUT(req: Request) {
  const subjectId = await subjectFor()
  if (!subjectId) return unauthorized()

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose a library and whether to use it.' }, { status: 400 })
  }

  try {
    const result = await setLibraryChoice({
      subjectId,
      denominationId: parsed.data.denominationId,
      enabled: parsed.data.enabled,
    })
    if (!result.ok) {
      return NextResponse.json({ error: 'That library is not available.' }, { status: 404 })
    }
    // The whole set back, so the client never has to guess how one change
    // interacted with the congregation default.
    return NextResponse.json({ libraries: await libraryChoicesFor(subjectId) })
  } catch (err) {
    return serverError('corpus choice', err)
  }
}
