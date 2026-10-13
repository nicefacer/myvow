import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import {
  BOOST_ENTITY_TYPES,
  BOOST_TYPES,
  boostTypesInOrder,
  isBoostEntityType,
} from '@/lib/boost/catalogue'

/**
 * The boost catalogue, for admins.
 *
 * Before Slice 23 this route existed and nothing called it: the admin page was
 * a mockup whose inputs were defaultValue and whose Save button had no
 * handler. It also trusted its body -- any `entityType` string created a row,
 * so a typo produced a priced boost type that no code path could ever apply.
 * It is now validated against the catalogue.
 */

const ALLOWED_ROLES = ['ADMIN', 'SUPER_ADMIN']

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || !ALLOWED_ROLES.includes(user.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { userId: user.id }
}

/**
 * Prices are sent as decimal STRINGS and handed to Prisma as strings.
 *
 * A float round trip is where cents go missing -- the same reasoning as
 * `startingRate` in lib/coach-storefront/store.ts. Two decimal places at most,
 * because the column is Decimal(10,2) and Postgres would round the third
 * silently.
 */
const Price = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, 'A price like 25 or 25.50, and no more than two decimals.')

const Upsert = z.object({
  entityType: z.string().refine(isBoostEntityType, {
    message: 'Not a boostable type. Adding one needs code, not just a price.',
  }),
  price: Price,
  durationDays: z.coerce.number().int().min(1).max(365),
  label: z.string().trim().max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
})

/**
 * The catalogue: every type in BOOST_ENTITY_TYPES, each with its stored row
 * when there is one.
 *
 * Returning the types without rows as well is deliberate -- the editor has to
 * be able to price a type that has never been priced, and a list of only the
 * rows that exist cannot offer that.
 */
export async function GET() {
  const auth = await requireAdmin()
  if ('error' in auth) return auth.error

  const rows = await prisma.boostPricing.findMany()
  const byType = new Map(rows.map((row) => [row.entityType, row]))

  const catalogue = boostTypesInOrder().map(({ type, meta }) => {
    const row = byType.get(type)
    return {
      entityType: type,
      label: row?.label?.trim() || meta.label,
      placement: meta.placement,
      description: row?.description ?? null,
      // A decimal string, not a number: see the Price comment above.
      price: row ? row.price.toString() : null,
      durationDays: row?.durationDays ?? null,
      isActive: row?.isActive ?? false,
      sortOrder: row?.sortOrder ?? 0,
      configured: Boolean(row),
      suggestedPrice: meta.suggestedPrice,
      suggestedDurationDays: meta.suggestedDurationDays,
    }
  })

  // Rows for types no longer in the catalogue. Surfaced rather than hidden: a
  // priced type that code has stopped supporting is money being taken for
  // nothing, and an admin cannot withdraw a row they cannot see.
  const orphans = rows
    .filter((row) => !isBoostEntityType(row.entityType))
    .map((row) => ({ entityType: row.entityType, price: row.price.toString() }))

  return NextResponse.json({ catalogue, orphans })
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin()
  if ('error' in auth) return auth.error

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = Upsert.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid pricing' },
      { status: 400 }
    )
  }
  const input = parsed.data
  const meta = BOOST_TYPES[input.entityType as (typeof BOOST_ENTITY_TYPES)[number]]

  const data = {
    price: input.price,
    durationDays: input.durationDays,
    label: input.label || meta.label,
    description: input.description ?? null,
    isActive: input.isActive ?? true,
    sortOrder: input.sortOrder ?? 0,
  }

  // `entityType` is @unique, so upsert is the whole operation -- the previous
  // findFirst-then-branch could race two admins into a duplicate.
  const pricing = await prisma.boostPricing.upsert({
    where: { entityType: input.entityType },
    create: { entityType: input.entityType, ...data },
    update: data,
  })

  return NextResponse.json({
    pricing: { ...pricing, price: pricing.price.toString() },
  })
}
