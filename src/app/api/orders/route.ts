import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '20')

  const where: any = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN' ? {} : { userId: user.id }

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      include: { items: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.order.count({ where }),
  ])

  return NextResponse.json({ orders, total, page, totalPages: Math.ceil(total / limit) })
}

/**
 * Retired (Slice 23). This created an order from a browser request with no
 * sign-in and an invented 8% tax and flat shipping, alongside the real
 * checkout. Orders are now created only by POST /api/checkout (type 'shop'),
 * priced on the server; an order made here could never be marked paid.
 */
export async function POST() {
  return NextResponse.json({ error: 'Place orders through checkout.' }, { status: 410 })
}
