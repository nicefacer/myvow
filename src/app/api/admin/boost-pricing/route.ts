import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const userRole = session ? (session.user as any).role : null
  
  if (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const pricing = await prisma.boostPricing.findMany()
  return NextResponse.json({ pricing })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const userRole = session ? (session.user as any).role : null
  
  if (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { entityType, price, durationDays } = await request.json()

  if (!entityType || price === undefined || !durationDays) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  // We should only have one pricing config per entity type, so we try to find it first
  const existing = await prisma.boostPricing.findFirst({
    where: { entityType }
  })

  let pricing;
  if (existing) {
    pricing = await prisma.boostPricing.update({
      where: { id: existing.id },
      data: { price, durationDays }
    })
  } else {
    pricing = await prisma.boostPricing.create({
      data: { entityType, price, durationDays }
    })
  }

  return NextResponse.json({ pricing }, { status: 201 })
}
