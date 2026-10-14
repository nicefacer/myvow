import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerForum, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { prisma } from '@/lib/prisma'
import { updateSettings } from '@/lib/coach-forum/forum'

export const dynamic = 'force-dynamic'

/** GET /api/coach/forum — the coach's forum, settings and categories. */
export async function GET() {
  return handle(async () => {
    const { forumId } = await requireOwnerForum()
    const forum = await prisma.coachForum.findUnique({
      where: { id: forumId },
      include: {
        categories: { orderBy: { sortOrder: 'asc' } },
        _count: { select: { members: { where: { status: 'ACTIVE' } }, posts: true } },
      },
    })
    const pending = await prisma.coachForumPost.count({
      where: { forumId, moderationStatus: 'PENDING' },
    })
    return NextResponse.json({ forum, pendingCount: pending })
  })
}

const settingsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).nullable(),
    guidelines: z.string().trim().max(4000).nullable(),
    postApprovalRequired: z.boolean(),
    isActive: z.boolean(),
    slogan: z.string().trim().max(160).nullable(),
    brandColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #rrggbb color.').nullable(),
    contactEmail: z.string().trim().email().max(200).nullable(),
    contactUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => {
        try {
          const u = new URL(v)
          return u.protocol === 'http:' || u.protocol === 'https:'
        } catch {
          return false
        }
      }, 'Must be an http(s) URL.')
      .nullable(),
    membersCanPost: z.boolean(),
    allowComments: z.boolean(),
    showMemberCount: z.boolean(),
  })
  .partial()

/** PATCH /api/coach/forum — update forum settings. */
export async function PATCH(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const patch = await parseBody(req, settingsSchema)
    const forum = await updateSettings(forumId, patch)
    return NextResponse.json({ forum })
  })
}
