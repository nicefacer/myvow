import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { slugify } from '@/lib/utils'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '10')
  const category = searchParams.get('category')
  const tag = searchParams.get('tag')

  const where: any = { status: 'PUBLISHED' }
  // The columns are `categories` and `tags`, both plain strings on the model —
  // filtering on `category`, or using the array operator `has` on `tags`,
  // threw at the database.
  if (category) where.categories = { contains: category, mode: 'insensitive' }
  if (tag) where.tags = { contains: tag, mode: 'insensitive' }

  const [posts, total] = await Promise.all([
    prisma.blogPost.findMany({
      where,
      include: {
        author: { select: { firstName: true, lastName: true, avatar: true } },
        _count: { select: { comments: true } },
      },
      orderBy: { publishedAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.blogPost.count({ where }),
  ])

  return NextResponse.json({ posts, total, page, totalPages: Math.ceil(total / limit) })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { title, content, excerpt, categories, tags, featuredImage, status } = body

  if (!title || !content) {
    return NextResponse.json({ error: 'Title and content are required' }, { status: 400 })
  }

  const slug = slugify(title)
  const existingSlug = await prisma.blogPost.findUnique({ where: { slug } })
  const finalSlug = existingSlug ? `${slug}-${Date.now()}` : slug

  const userRole = (session.user as any).role
  const isAdmin = userRole === 'ADMIN' || userRole === 'SUPER_ADMIN'
  const finalStatus = isAdmin ? (status ?? 'DRAFT') : (status === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL')

  const post = await prisma.blogPost.create({
    data: {
      title, slug: finalSlug, content, excerpt: excerpt ?? '',
      categories: categories ?? [], tags: tags ?? [], featuredImage,
      status: finalStatus,
      authorId: (session.user as any).id,
      publishedAt: finalStatus === 'PUBLISHED' ? new Date() : null,
    },
  })

  return NextResponse.json({ post }, { status: 201 })
}
