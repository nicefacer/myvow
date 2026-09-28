/**
 * Forum search and autocomplete.
 *
 * Search is a case-insensitive match on a post's title or body, scoped to one
 * forum and to approved posts, ranked title-matches-first then by engagement.
 * Autocomplete returns distinct title suggestions for the type-ahead.
 */

import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'

/** Trim and cap a raw query; empty means "no search". */
export function normalizeQuery(raw: string): string {
  return raw.trim().slice(0, 100)
}

/**
 * Approved posts in a forum matching the query in title or body. Title matches
 * are surfaced above body-only matches; within each, more-engaged posts first.
 */
export async function searchPosts(forumId: string, rawQuery: string, limit = 30) {
  const q = normalizeQuery(rawQuery)
  if (!q) return []

  const posts = await prisma.coachForumPost.findMany({
    where: {
      forumId,
      moderationStatus: 'APPROVED',
      repostOfId: null,
      OR: [
        { title: { contains: q, mode: 'insensitive' as Prisma.QueryMode } },
        { content: { contains: q, mode: 'insensitive' as Prisma.QueryMode } },
      ],
    },
    orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
    take: limit,
    include: {
      author: { select: { firstName: true, lastName: true } },
      category: { select: { id: true, name: true } },
    },
  })

  const ql = q.toLowerCase()
  // Title matches first; the DB already ordered by engagement within each group.
  return posts.sort((a, b) => {
    const at = a.title.toLowerCase().includes(ql) ? 0 : 1
    const bt = b.title.toLowerCase().includes(ql) ? 0 : 1
    return at - bt
  })
}

/** Distinct title suggestions for the type-ahead. */
export async function autocompletePosts(forumId: string, rawQuery: string, limit = 6) {
  const q = normalizeQuery(rawQuery)
  if (q.length < 2) return []
  const posts = await prisma.coachForumPost.findMany({
    where: {
      forumId,
      moderationStatus: 'APPROVED',
      repostOfId: null,
      title: { contains: q, mode: 'insensitive' as Prisma.QueryMode },
    },
    orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
    take: limit,
    select: { id: true, title: true },
  })
  return posts
}
