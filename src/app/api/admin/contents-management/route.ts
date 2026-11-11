import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'

export async function DELETE(request: NextRequest) {
  const session = await getServerSession(authOptions)
  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const userRole = (await userFromSession(session))?.role ?? null
  
  if (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id, type } = await request.json()

  if (!id || !type) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
  }

  try {
    switch (type) {
      case 'BLOG_POST':
        await prisma.blogPost.delete({ where: { id } })
        break
      case 'EVENT':
        await prisma.event.delete({ where: { id } })
        break
      case 'PRODUCT':
        await prisma.product.delete({ where: { id } })
        break
      case 'PROGRAM':
        await prisma.program.delete({ where: { id } })
        break
      default:
        return NextResponse.json({ error: 'Unsupported entity type' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting content:', error)
    return NextResponse.json({ error: 'Failed to delete content' }, { status: 500 })
  }
}
