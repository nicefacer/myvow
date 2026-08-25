import { NextRequest, NextResponse } from 'next/server'
import { PrismaClient } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

const prisma = new PrismaClient()

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    
    // For local dev without strict auth blocking, we might fallback to a mock userId 
    // or just return default data if no session.
    let userId = 'user123' 
    if (session?.user) {
      userId = (session.user as any).id
    }

    let profile = await prisma.covenantCaseProfile.findUnique({
      where: { userId }
    })

    if (!profile) {
      profile = await prisma.covenantCaseProfile.create({
        data: {
          userId,
          assessmentData: {},
          activePathway: 'Restoration Kickstart',
          pathwayDay: 1,
        }
      })
    }

    return NextResponse.json({ 
      activePathway: profile.activePathway || 'General Support',
      pathwayDay: profile.pathwayDay || 1,
    })
  } catch (error) {
    console.error('Error fetching profile:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
