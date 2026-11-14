import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { setResourceCategories } from '@/lib/knowledge/taxonomy'
import { canUpload } from '@/lib/knowledge/contributor'
import { requireActor, forbidden, notFound, serverError } from '@/lib/knowledge/http'

/**
 * PUT /api/knowledge/contributors/:id/resources/:resourceId/categories
 *
 * Files an item under subject headings.
 *
 * A replace rather than an add, because the form posts the whole set and an
 * add would make unticking a heading impossible. Only the CONTRIBUTOR's own
 * links are touched: a staff cataloguer's headings survive a contributor's
 * edit, and the contributor's own description of their material survives a
 * cataloguer's.
 *
 * Unknown slugs are reported back rather than silently dropped. A contributor
 * who ticked a heading that has since been retired should be told, not left
 * believing their material is filed under it.
 */
const bodySchema = z.object({ categories: z.array(z.string().trim().max(100)).max(30) })

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ contributorId: string; resourceId: string }> }
) {
  const { contributorId, resourceId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error
  if (!canUpload(auth.actor.role)) {
    return forbidden('Your role on this account can view material but not change it.')
  }

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'The headings could not be read.' }, { status: 400 })
  }

  try {
    const resource = await prisma.knowledgeResource.findFirst({
      where: { id: resourceId, contributorId },
      select: { id: true, status: true },
    })
    if (!resource) return notFound()
    if (resource.status === 'WITHDRAWN' || resource.status === 'REJECTED') {
      return NextResponse.json(
        { error: 'This item is closed, so its headings cannot be changed.' },
        { status: 409 }
      )
    }

    const result = await setResourceCategories({
      resourceId,
      denominationId: auth.actor.denominationId,
      slugs: parsed.data.categories,
      source: 'CONTRIBUTOR',
      assignedByUserId: auth.actor.userId,
    })
    return NextResponse.json(result)
  } catch (err) {
    return serverError('set categories', err)
  }
}
