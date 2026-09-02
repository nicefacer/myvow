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

    // Read-only. This used to create a case profile on a GET, which meant
    // merely loading the page opened a health record on whoever was signed in.
    // A profile is now opened only by an explicit act — see openCaseProfile.
    const profile = await prisma.covenantCaseProfile.findUnique({
      where: { userId }
    })

    return NextResponse.json({
      activePathway: profile?.activePathway || 'General Support',
      pathwayDay: profile?.pathwayDay || 1,
    })
  } catch (error) {
    console.error('Error fetching profile:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
