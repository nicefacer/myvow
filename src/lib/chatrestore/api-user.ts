/**
 * The signed-in user, for the workspace's own API routes.
 *
 * The chat and conversation routes each carry their own copy of this lookup,
 * which is fine for two. The workspace adds projects, collections and
 * connectors, and a fifth and sixth hand-rolled copy of "resolve the session
 * to a row, remember to select the role" is how one of them ends up selecting
 * the role from the request instead of the database.
 *
 * `role` is read from the database and never from the session token, because
 * withRls sets app.role from it: a role taken from a token the client holds
 * would let a caller choose the policy they are evaluated under.
 *
 * Plain ASCII only, like the rest of this repository.
 */

import { getServerSession } from 'next-auth'
import type { Role } from '@prisma/client'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export interface WorkspaceApiUser {
  id: string
  role: Role
}

/** The current user, or null when there is no usable session. */
export async function workspaceUser(): Promise<WorkspaceApiUser | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  return prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
}
