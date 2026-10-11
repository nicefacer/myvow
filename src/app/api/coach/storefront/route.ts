import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { readStorefront, updateStorefront } from '@/lib/coach-storefront/store'
import { SECTION_KINDS, ALWAYS_VISIBLE } from '@/lib/coach-storefront/sections'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    return NextResponse.json(await readStorefront(profileId))
  })
}

const kindSchema = z.enum(SECTION_KINDS as unknown as [string, ...string[]])

const sectionSchema = z.object({
  kind: kindSchema,
  isVisible: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
  settings: z.record(z.unknown()).default({}),
})

const patchSchema = z.object({
  profile: z
    .object({
      displayName: z.string().trim().min(1).max(120),
      title: z.string().trim().max(160),
      about: z.string().trim().max(4000),
      avatar: z.string().trim().max(2000).nullable(),
      coverImage: z.string().trim().max(2000).nullable(),
      location: z.string().trim().max(160).nullable(),
      languages: z.array(z.string().trim().min(1).max(40)).max(12),
      specialties: z.array(z.string().trim().min(1).max(60)).max(20),
      theme: z.enum(['PLUM', 'LEAF', 'ROSE', 'SLATE']),
      acceptingClients: z.boolean(),
    })
    .partial()
    .optional(),
  sections: z.array(sectionSchema).max(SECTION_KINDS.length).optional(),
  publish: z.boolean().optional(),
})

export async function PATCH(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-storefront')
    const { profileId } = await requireOwnerProfile()
    const input = await parseBody(req, patchSchema)

    if (input.sections) {
      const kinds = input.sections.map((s) => s.kind)
      // Rejected here rather than left to the unique constraint, so the coach
      // gets a sentence instead of a 500.
      if (new Set(kinds).size !== kinds.length) {
        return NextResponse.json({ error: 'Each section may appear only once.' }, { status: 400 })
      }
      // Reordering is allowed, omitting is not: a patch replaces the whole
      // list, so leaving these out would delete them.
      if (ALWAYS_VISIBLE.some((kind) => !kinds.includes(kind))) {
        return NextResponse.json(
          { error: 'Your banner and your details must stay on your storefront.' },
          { status: 400 }
        )
      }
      // A storefront with no name and no picture is not a storefront.
      const hidden = input.sections.filter(
        (s) => !s.isVisible && ALWAYS_VISIBLE.includes(s.kind as never)
      )
      if (hidden.length > 0) {
        return NextResponse.json(
          { error: 'The banner and your details cannot be hidden.' },
          { status: 400 }
        )
      }
    }

    await updateStorefront(profileId, input as Parameters<typeof updateStorefront>[1])
    return NextResponse.json({ ok: true })
  })
}
