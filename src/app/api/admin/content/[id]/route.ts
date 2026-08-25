import { NextRequest, NextResponse } from 'next/server'
import { PrismaClient } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

const prisma = new PrismaClient()

async function isAdmin() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return false
  const user = await prisma.user.findUnique({ where: { email: session.user.email! } })
  return user && ['ADMIN', 'STAFF', 'SUPER_ADMIN'].includes(user.role)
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
