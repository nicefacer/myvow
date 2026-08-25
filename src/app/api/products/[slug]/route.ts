import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function GET(_: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const product = await prisma.product.findUnique({
    where: { slug },
    include: { reviews: { where: { verified: true }, orderBy: { createdAt: 'desc' } } },
  })

  if (!product) {
    return NextResponse.json({ error: 'Product not found' }, { status: 404 })
  }

  return NextResponse.json({ product })
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const body = await request.json()

  const product = await prisma.product.update({
    where: { slug },
    data: body,
  })

  return NextResponse.json({ product })
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  await prisma.product.update({
    where: { slug },
    data: { status: 'ARCHIVED' },
  })

  return NextResponse.json({ message: 'Product archived' })
}
