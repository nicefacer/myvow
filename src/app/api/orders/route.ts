import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { generateOrderNumber } from '@/lib/utils'
import { logAudit } from '@/lib/audit'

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

export async function POST(request: NextRequest) {
  const body = await request.json()
  const { items, shippingAddress, billingAddress, email } = body

  if (!items?.length || !shippingAddress || !billingAddress) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  // Validate products and calculate totals
  const productIds = items.map((i: any) => i.productId)
  const products = await prisma.product.findMany({ where: { id: { in: productIds } } })

  let subtotal = 0
  const orderItems = items.map((item: any) => {
    const product = products.find((p: { id: string }) => p.id === item.productId)
    if (!product) throw new Error(`Product ${item.productId} not found`)
    const totalPrice = Number(product.price) * item.quantity
    subtotal += totalPrice
    return { productId: item.productId, quantity: item.quantity, unitPrice: product.price, totalPrice }
  })

  const tax = subtotal * 0.08
  const shipping = subtotal > 50 ? 0 : 7.99
  const total = subtotal + tax + shipping

  const session = await getServerSession(authOptions)

  const order = await prisma.order.create({
    data: {
      orderNumber: generateOrderNumber(),
      userId: (session?.user as any)?.id,
      guestEmail: email,
      subtotal, tax, shipping, total,
      shippingAddress, billingAddress,
      items: { create: orderItems },
    },
    include: { items: true },
  })

  await logAudit({ userId: (session?.user as any)?.id, action: 'CREATE', entity: 'Order', entityId: order.id })

  return NextResponse.json({ order }, { status: 201 })
}
