import { NextRequest, NextResponse } from 'next/server'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { userId, tier, status } = body

    if (!userId || !tier || !status) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    if (status === 'COMPLETED') {
      await prisma.covenantSubscription.upsert({
        where: { userId },
        update: {
          tier: tier,
          status: 'ACTIVE',
          messageCount: 0,
          lastResetDate: new Date(),
        },
        create: {
          userId,
          tier: tier,
          status: 'ACTIVE',
          messageCount: 0,
        }
      })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Webhook error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

