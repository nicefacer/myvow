import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  SELLER_CATEGORIES,
  ShopError,
  createSellerProduct,
  listSellerProducts,
  sellerTotals,
} from '@/lib/coach/shop'

/**
 * A seller's own products in MyVow Shopping.
 *
 * Digital only, and the status is never taken from the body -- a submission is
 * always PENDING_APPROVAL. See lib/coach/shop.ts.
 */

const Body = z.object({
  name: z.string().trim().min(1).max(NAME_MAX),
  description: z.string().trim().min(1).max(DESCRIPTION_MAX),
  longDescription: z.string().trim().max(20_000).nullable().optional(),
  category: z.enum(SELLER_CATEGORIES),
  price: z.string().trim(),
  // An absolute address: a relative one would resolve against whichever host
  // happened to render the page, which is the bug the storefront image rules
  // already learned.
  digitalAsset: z.string().trim().url().max(2000),
  images: z.string().trim().max(2000).nullable().optional(),
  tags: z.string().trim().max(500).nullable().optional(),
})

async function requireSeller() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  return { userId: user.id }
}

export async function GET() {
  const auth = await requireSeller()
  if ('error' in auth) return auth.error

  try {
    const [products, totals] = await Promise.all([
      listSellerProducts(auth.userId),
      sellerTotals(auth.userId),
    ])
    return NextResponse.json({ products, totals })
  } catch (error) {
    console.error('[coach-shop] read failed', error)
    return NextResponse.json({ error: 'Could not load your products' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSeller()
  if ('error' in auth) return auth.error

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = Body.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' },
      { status: 400 }
    )
  }

  try {
    const product = await createSellerProduct(auth.userId, parsed.data)
    void notifyAdmins(product.name)
    return NextResponse.json({ id: product.id, slug: product.slug }, { status: 201 })
  } catch (error) {
    if (error instanceof ShopError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error('[coach-shop] create failed', error)
    return NextResponse.json({ error: 'Could not submit your product' }, { status: 500 })
  }
}

/** Fire-and-forget: the seller's submission is already committed. */
async function notifyAdmins(name: string): Promise<void> {
  try {
    const admins = await prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, isActive: true },
      select: { id: true },
      take: 25,
    })
    await Promise.allSettled(
      admins.map((admin) =>
        notify({
          userId: admin.id,
          category: 'moderation',
          title: 'New product to review',
          message: `"${name}" was submitted to MyVow Shopping.`,
          link: '/admin/content-approval',
        })
      )
    )
  } catch {
    console.warn('[coach-shop] admin notification failed')
  }
}
