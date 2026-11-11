import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdminSession } from '@/lib/security/admin-guard'


// Knowledge-base articles feed the scripture context ChatRestore is allowed
// to quote from, so editing one is an admin act. This used to admit STAFF,
// which middleware never lets into /api/admin, and did not refuse a
// suspended or deleted admin. Now the same guard as every other admin route.
async function isAdmin() {
  return (await requireAdminSession()).ok
}

// Next 15: dynamic route params come in as a Promise.
type RouteCtx = { params: Promise<{ id: string }> }

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { id } = await ctx.params
    const body = await req.json()
    const { title, content, category, reference, tags, isPremium } = body

    const article = await prisma.knowledgeBaseArticle.update({
      where: { id },
      data: {
        title,
        content,
        category,
        reference,
        tags,
        isPremium,
      }
    })

    return NextResponse.json(article)
  } catch (error) {
    console.error('Error updating article:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { id } = await ctx.params
    await prisma.knowledgeBaseArticle.delete({
      where: { id }
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting article:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
