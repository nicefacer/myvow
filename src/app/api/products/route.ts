import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'

export async function GET(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
  const { success } = rateLimit({ key: `products:${ip}`, limit: 30, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '20')
  const category = searchParams.get('category')
  const search = searchParams.get('search')
  const featured = searchParams.get('featured')

  const where: any = { status: 'PUBLISHED' }
  if (category) where.category = category
  if (featured === 'true') where.featured = true
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { tags: { has: search } },
    ]
  }

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.product.count({ where }),
  ])

  return NextResponse.json({ products, total, page, totalPages: Math.ceil(total / limit) })
}

export async function POST(request: NextRequest) {
  const body = await request.json()
  const { name, slug, description, category, price, inventory, images, tags, status, featured, proceedsTo } = body

  if (!name || !slug || !description || !category || price === undefined) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const session = await getServerSession(authOptions)
  const userRole = session ? (session.user as any).role : 'GUEST'
  const isAdmin = userRole === 'ADMIN' || userRole === 'SUPER_ADMIN'
  const finalStatus = isAdmin ? (status ?? 'DRAFT') : (status === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL')

  const product = await prisma.product.create({
    data: {
      name, slug, description, category, price, inventory: inventory ?? 0,
      images: images ?? [], tags: tags ?? [], status: finalStatus,
      featured: featured ?? false, proceedsTo,
    },
  })

  return NextResponse.json({ product }, { status: 201 })
}
