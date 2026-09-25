import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getIdentity } from '@/lib/identity'


export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: {
        covenantProfile: true,
        covenantSubscription: true
      }
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    // Name and email from the sealed identity record, not off User, so this
    // survives the plaintext drop. The subject's own export, so a straight read.
    const identity = await getIdentity(user.id)

    // Prepare export payload, stripping out passwords
    const exportData = {
      accountInfo: {
        id: user.id,
        firstName: identity?.firstName ?? null,
        lastName: identity?.lastName ?? null,
        email: identity?.email ?? null,
        role: user.role,
        createdAt: user.createdAt,
      },
      covenantProfile: user.covenantProfile || null,
      subscriptions: user.covenantSubscription || null,
      exportTimestamp: new Date().toISOString()
    }

    return new NextResponse(JSON.stringify(exportData, null, 2), {
      status: 200,
      headers: {
        'Content-Disposition': 'attachment; filename="my_data_export.json"',
        'Content-Type': 'application/json'
      }
    })
  } catch (error) {
    console.error('Account export error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
