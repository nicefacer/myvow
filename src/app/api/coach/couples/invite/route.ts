import { NextResponse } from 'next/server'
import { sendSpouseInviteEmail } from '@/lib/email'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

export async function POST(req: Request) {
  try {
    const userId = 'dummy-user-id' // Fallback for UI testing
    
    const body = await req.json()
    const { email } = body

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 })
    }

    // In a real scenario, you would create a pending CoupleConnection here.
    const inviteLink = `${process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/register?invite=temp_token_123`

    console.log(`Sending real invitation email to ${email} from ${userId}`)
    
    await sendSpouseInviteEmail({
      to: email,
      inviterName: 'Your Spouse', // Should be fetched from user profile
      inviteLink
    })

    return NextResponse.json({ success: true, message: 'Invitation sent' }, { status: 200 })
  } catch (error) {
    console.error('Invite error:', error)
    return NextResponse.json({ error: 'Failed to send invite' }, { status: 500 })
  }
}
