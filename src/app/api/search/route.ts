import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'

export async function GET(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `search:${ip}`, limit: 30, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { searchParams } = new URL(request.url)
  const q = searchParams.get('q')?.trim()
  const type = searchParams.get('type')

  if (!q || q.length < 2) {
    return NextResponse.json({ error: 'Search query must be at least 2 characters' }, { status: 400 })
  }

  const results: Record<string, any[]> = {}

  const searchFilter = { contains: q, mode: 'insensitive' as const }

  if (!type || type === 'products') {
    results.products = await prisma.product.findMany({
      where: { status: 'PUBLISHED', OR: [{ name: searchFilter }, { description: searchFilter }] },
      take: 5,
      select: { name: true, slug: true, price: true, images: true },
    })
  }

  if (!type || type === 'blog') {
    results.posts = await prisma.blogPost.findMany({
      where: { status: 'PUBLISHED', groupOnly: false, OR: [{ title: searchFilter }, { content: searchFilter }] },
      take: 5,
      select: { title: true, slug: true, excerpt: true, publishedAt: true },
    })
  }

  if (!type || type === 'events') {
    results.events = await prisma.event.findMany({
      where: { status: 'PUBLISHED', OR: [{ title: searchFilter }, { description: searchFilter }] },
      take: 5,
      select: { title: true, slug: true, startDate: true, location: true },
    })
  }

  return NextResponse.json({ results, query: q })
}
