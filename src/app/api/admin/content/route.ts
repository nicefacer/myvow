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

export async function GET(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const articles = await prisma.knowledgeBaseArticle.findMany({
      orderBy: { updatedAt: 'desc' }
    })
    return NextResponse.json(articles)
  } catch (error) {
    console.error('Error fetching articles:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await req.json()
    const { title, content, category, reference, tags, isPremium } = body

    const article = await prisma.knowledgeBaseArticle.create({
      data: {
        title,
        content,
        category: category || 'GENERAL',
        reference,
        tags: tags || [],
        isPremium: isPremium || false,
      }
    })

    return NextResponse.json(article, { status: 201 })
  } catch (error) {
    console.error('Error creating article:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
