import { NextResponse } from 'next/server'
import { listOversightGroups, requireOversightUser } from '@/lib/groups/oversight'

/**
 * GET /api/oversight/groups -- Slice 15c-2 Task 4. VOLUNTEER/COACH/ADMIN/
 * SUPER_ADMIN only; everyone else gets a 404 (fail closed, no hint it exists).
 * Counts and activity only: no member identity, no private post/chat content.
 */
export async function GET() {
  const user = await requireOversightUser()
  if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ groups: await listOversightGroups() })
}
