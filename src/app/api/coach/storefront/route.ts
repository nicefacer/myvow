import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { readStorefront, updateStorefront } from '@/lib/coach-storefront/store'
import { prisma } from '@/lib/prisma'
import { isLoadableImageUrl, MEDIA_OBJECT_PATH } from '@/lib/security/image-sources'
import {
  SECTION_KINDS,
  ALWAYS_VISIBLE,
  STOREFRONT_THEMES,
  HEADING_MAX,
  BODY_MAX,
} from '@/lib/coach-storefront/sections'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    return NextResponse.json(await readStorefront(profileId))
  })
}

const kindSchema = z.enum(SECTION_KINDS)

/**
 * A section's coach-authored overrides.
 *
 * Validated at the boundary, never trusted from the client: this was
 * z.record(z.unknown()), so an authenticated coach could store arbitrary
 * unbounded JSON in ten rows. The shape is exactly what parseSettings reads,
 * under the same caps it enforces on read, and `.strip()` drops anything else
 * rather than persisting it. Per-kind fields, when a section grows one, are
 * added here alongside parseSettings.
 */
const settingsSchema = z
  .object({
    heading: z.string().trim().max(HEADING_MAX).optional(),
    body: z.string().trim().max(BODY_MAX).optional(),
  })
  .strip()
  .default({})

const sectionSchema = z.object({
  kind: kindSchema,
  isVisible: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
  settings: settingsSchema,
})

/**
 * The coach's starting rate, as a decimal amount.
 *
 * Kept as a string the whole way to the Decimal(10,2) column -- up to 8 digits
 * and at most 2 decimal places, which is exactly what that column holds, so an
 * over-precise amount is a sentence rather than a Prisma 500. A cleared field
 * sends null.
 */
const startingRateSchema = z
  .union([z.string().trim(), z.number()])
  .nullable()
  .transform((value) => (value === null || value === '' ? null : String(value)))
  .refine((value) => value === null || /^\d{1,8}(\.\d{1,2})?$/.test(value), {
    message: 'Enter a rate like 120 or 120.50, or leave it blank.',
  })

/**
 * An image a coach puts on her storefront.
 *
 * It must be something the browser will actually load: the Content Security
 * Policy's img-src allows only MyVow's own media and a short list of hosts
 * (src/lib/security/image-sources.ts). An address anywhere else used to be
 * saved and then silently blocked, so every visitor saw a broken image. The
 * normal path is an UPLOAD (stored as /api/media/objects/<id>, checked below
 * to be this coach's own storefront image); a link is accepted only on an
 * allowed host. An empty string is coerced to null so clearing means "no
 * image" rather than src="".
 */
const imageUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .nullable()
  .transform((value) => (value === '' ? null : value))
  .refine((value) => value === null || isLoadableImageUrl(value), {
    message: 'Upload the image instead. Links to other websites cannot be shown on your storefront.',
  })

/**
 * An uploaded image must be this coach's own, uploaded for this storefront and
 * finished -- not someone else's media id pasted in.
 */
async function assertOwnStorefrontImage(value: string | null | undefined, profileId: string, userId: string): Promise<boolean> {
  const match = value ? MEDIA_OBJECT_PATH.exec(value) : null
  if (!match) return true
  const media = await prisma.mediaObject.findUnique({
    where: { id: match[1] },
    select: { ownerUserId: true, purpose: true, scopeId: true, status: true },
  })
  return (
    media !== null &&
    media.ownerUserId === userId &&
    media.purpose === 'coach-profile-image' &&
    media.scopeId === profileId &&
    media.status === 'READY'
  )
}

const patchSchema = z.object({
  profile: z
    .object({
      displayName: z.string().trim().min(1).max(120),
      title: z.string().trim().max(160),
      about: z.string().trim().max(4000),
      avatar: imageUrlSchema,
      coverImage: imageUrlSchema,
      location: z.string().trim().max(160).nullable(),
      languages: z.array(z.string().trim().min(1).max(40)).max(12),
      specialties: z.array(z.string().trim().min(1).max(60)).max(20),
      startingRate: startingRateSchema,
      theme: z.enum(STOREFRONT_THEMES),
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

    for (const value of [input.profile?.avatar, input.profile?.coverImage]) {
      if (!(await assertOwnStorefrontImage(value, profileId, actor.userId))) {
        return NextResponse.json({ error: 'That image could not be found. Upload it again.' }, { status: 400 })
      }
    }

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
          { error: 'Your banner, your details and your contact section must stay on your storefront.' },
          { status: 400 }
        )
      }
      // A storefront with no name and no picture is not a storefront.
      const hidden = input.sections.filter(
        (s) => !s.isVisible && ALWAYS_VISIBLE.includes(s.kind)
      )
      if (hidden.length > 0) {
        return NextResponse.json(
          { error: 'The banner, your details and your contact section cannot be hidden.' },
          { status: 400 }
        )
      }
    }

    await updateStorefront(profileId, input)
    return NextResponse.json({ ok: true })
  })
}
