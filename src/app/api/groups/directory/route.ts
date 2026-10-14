import { NextRequest, NextResponse } from 'next/server'
import { listDirectoryGroups, parseDirectoryState } from '@/lib/groups/directory'

/**
 * GET /api/groups/directory?state=XX -- Slice 15a public group directory.
 * No auth: discovery only (name, description, member COUNT, contact, meeting
 * time, mode, activities, state, zip). Never returns posts or member content.
 * `?state=CA` filters to a state, `?state=ONLINE` to online groups, and no
 * `state` returns all listed groups (bounded). An unrecognised state is a 400.
 */
export async function GET(req: NextRequest) {
  const raw = new URL(req.url).searchParams.get('state')
  const state = parseDirectoryState(raw)
  if (raw && !state) return NextResponse.json({ error: 'Invalid state' }, { status: 400 })

  const groups = await listDirectoryGroups(state)
  return NextResponse.json({ groups })
}
