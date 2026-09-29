/**
 * Community forum search and autocomplete (Task 8).
 *
 * Mirrors src/lib/coach-forum/search.ts: a case-insensitive match on a
 * post's title or content, scoped either to one room (`roomId`) or to a set
 * of caller-visible rooms (`roomIds`), restricted to approved, non-deleted,
 * non-repost posts. Results rank title-matches-first, then by engagement.
 * Autocomplete returns title suggestions only -- a post with no title can
 * never match, since `contains` against a null column excludes the row.
 */

import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'

/** Trim and cap a raw query; empty means "no search". */
export function normalizeQuery(raw: string): string {
  return raw.trim().slice(0, 100)
}

export interface CommunitySearchScope {
  /** Search within this one room. Takes priority over `roomIds` when set. */
  roomId?: string
  /** Bound the search to these rooms (the caller's visible rooms) when no single `roomId` is given. */
  roomIds?: string[]
}

function scopeWhere(opts: CommunitySearchScope): Prisma.CovenantCommunityPostWhereInput {
  if (opts.roomId) return { roomId: opts.roomId }
  return { roomId: { in: opts.roomIds ?? [] } }
}

const SNIPPET_LEN = 200

const searchSelect = {
  id: true,
  roomId: true,
  title: true,
  content: true,
  engagementScore: true,
  createdAt: true,
  isAnonymous: true,
  userId: true,
} satisfies Prisma.CovenantCommunityPostSelect

/**
 * Approved, non-deleted, non-repost posts in scope matching the query in
 * title or content. Title matches are surfaced above body-only matches;
 * within each, more-engaged posts first. `content` is truncated to a
 * search-result snippet.
 */
export async function searchCommunityPosts(rawQuery: string, opts: CommunitySearchScope, limit = 30) {
  const q = normalizeQuery(rawQuery)
  if (!q) return []

  const posts = await prisma.covenantCommunityPost.findMany({
    where: {
      ...scopeWhere(opts),
      deletedAt: null,
      moderationStatus: 'APPROVED',
      repostOfId: null,
      OR: [
        { title: { contains: q, mode: 'insensitive' as Prisma.QueryMode } },
        { content: { contains: q, mode: 'insensitive' as Prisma.QueryMode } },
      ],
    },
    orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
    take: limit,
    select: searchSelect,
  })

  const ql = q.toLowerCase()
  return posts
    .map((p) => ({
      ...p,
      content: p.content.length > SNIPPET_LEN ? `${p.content.slice(0, SNIPPET_LEN)}...` : p.content,
    }))
    // Title matches first; the DB already ordered by engagement within each group.
    .sort((a, b) => {
      const at = a.title?.toLowerCase().includes(ql) ? 0 : 1
      const bt = b.title?.toLowerCase().includes(ql) ? 0 : 1
      return at - bt
    })
}

/** Distinct title suggestions for the type-ahead. Posts with no title never match. */
export async function autocompleteCommunityPosts(rawQuery: string, opts: CommunitySearchScope, limit = 6) {
  const q = normalizeQuery(rawQuery)
  if (q.length < 2) return []
  return prisma.covenantCommunityPost.findMany({
    where: {
      ...scopeWhere(opts),
      deletedAt: null,
      moderationStatus: 'APPROVED',
      repostOfId: null,
      title: { contains: q, mode: 'insensitive' as Prisma.QueryMode },
    },
    orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
    take: limit,
    select: { id: true, title: true },
  })
}
