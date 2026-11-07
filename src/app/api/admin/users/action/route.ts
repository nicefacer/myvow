import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const user = await userFromSession(session)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { userId, action } = await request.json()
    
    if (!userId || !action) {
      return NextResponse.json({ error: 'Missing userId or action' }, { status: 400 })
    }

    let updatedUser

    switch (action) {
      case 'BAN':
        updatedUser = await prisma.user.update({
          where: { id: userId },
          data: { status: 'BANNED', isActive: false }
        })
        break
      case 'SUSPEND':
        updatedUser = await prisma.user.update({
          where: { id: userId },
          data: { status: 'SUSPENDED', isActive: false }
        })
        break
      case 'ACTIVATE':
        updatedUser = await prisma.user.update({
          where: { id: userId },
          data: { status: 'ACTIVE', isActive: true }
        })
        break
      case 'DELETE':
        updatedUser = await prisma.user.update({
          where: { id: userId },
          data: { deletedAt: new Date(), isActive: false }
        })
        break
      case 'RESET_PASSWORD':
        const tempPassword = Math.random().toString(36).slice(-8)
        const hashedPassword = await bcrypt.hash(tempPassword, 12)
        
        updatedUser = await prisma.user.update({
          where: { id: userId },
          data: { 
            password: hashedPassword,
            tempPassword: tempPassword,
            isFirstLogin: true
          }
        })
        
        // Simulate sending email
        console.log(`[EMAIL SIMULATION] Sent password reset to ${updatedUser.email}. New Password: ${tempPassword}`)
        return NextResponse.json({ success: true, message: 'Password reset and email sent', tempPassword })
        
      default:
        return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
    }

    return NextResponse.json({ success: true, user: updatedUser })
  } catch (error) {
    console.error('User action error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
