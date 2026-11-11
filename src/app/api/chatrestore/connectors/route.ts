import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { workspaceUser } from '@/lib/chatrestore/api-user'
import { CONNECTORS, connectorFor, isSwitchable } from '@/lib/chatrestore/connectors'

/**
 * Which connectors this member has switched on.
 *
 * The catalogue is code (src/lib/chatrestore/connectors.ts) and is never read
 * from the database: what a connector reaches is a decision that ships with a
 * release and gets read in review, not a value a request can write. The rows
 * hold one thing -- the member's own switch -- and this endpoint joins the two.
 *
 * Plain ASCII only, like the rest of this repository.
 */

const patchSchema = z.object({
  key: z.string().trim().min(1).max(64),
  enabled: z.boolean(),
})

export async function GET() {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const rows = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreConnector.findMany({
      where: { userId: user.id },
      select: { key: true, enabled: true, connectedAt: true },
    })
  )

  const state = new Map(rows.map((r) => [r.key, r]))

  return NextResponse.json({
    connectors: CONNECTORS.map((connector) => {
      const row = state.get(connector.key)
      return {
        key: connector.key,
        name: connector.name,
        kind: connector.kind,
        summary: connector.summary,
        reach: connector.reach,
        availability: connector.availability,
        mandatory: Boolean(connector.mandatory),
        // A mandatory connector reads as on whatever the table says. The
        // safety floor is not a preference, and a stale row must not be able
        // to render the route to a human as switched off.
        enabled: connector.mandatory ? true : Boolean(row?.enabled),
        connectedAt: row?.connectedAt?.toISOString() ?? null,
      }
    }),
  })
}

/** Switch one connector on or off. */
export async function PATCH(request: NextRequest) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-connectors:${user.id}`, limit: 40, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const { key, enabled } = parsed.data
  const connector = connectorFor(key)
  if (!connector) {
    // An unknown key is refused rather than stored. A row naming a connector
    // this release does not ship would be a promise of reach that does not
    // exist, and it would survive into the release that does ship that key.
    return NextResponse.json({ error: 'No such connector.' }, { status: 404 })
  }
  if (!isSwitchable(key)) {
    return NextResponse.json(
      {
        error: connector.mandatory
          ? 'This one is part of the safety floor and stays on.'
          : 'This connector is not available yet.',
      },
      { status: 409 }
    )
  }

  await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreConnector.upsert({
      where: { userId_key: { userId: user.id, key } },
      // connectedAt records the first time it was switched on and is not
      // cleared when it is switched off: "you connected this in March and
      // turned it off in June" is the useful history, and a null would erase
      // the first half of it.
      create: { userId: user.id, key, enabled, connectedAt: enabled ? new Date() : null },
      update: { enabled, ...(enabled ? { connectedAt: new Date() } : {}) },
      select: { key: true },
    })
  )

  return NextResponse.json({ key, enabled })
}
