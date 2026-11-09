import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'
import { slugify } from '@/lib/utils'
import { sanitizeArticleHtml, sanitizePlainText } from '@/lib/security/sanitize-html'
import {
  GroupSocialError,
  groupOnlyVisibility,
  notifyGroupOfPost,
  resolveGroupTag,
} from '@/lib/groups/social'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '10')
  const category = searchParams.get('category')
  const tag = searchParams.get('tag')
  const mine = searchParams.get('mine') === '1'
  // The public site never sees COMMUNITY posts -- this route defaults to
  // PUBLIC. A dashboard reader passes audience=COMMUNITY explicitly to read
  // the community-only feed (see B3/B1 in the Slice 2 spec); ?mine=1 ignores
  // audience/status entirely and returns the caller's own posts, any status.
  const audience = searchParams.get('audience')

  if (mine) {
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const authorId = (session.user as any).id
    const posts = await prisma.blogPost.findMany({
      where: { authorId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, title: true, slug: true, excerpt: true, status: true,
        audience: true, createdAt: true, publishedAt: true,
        groupId: true, groupOnly: true,
      },
    })
    return NextResponse.json({ posts })
  }

  const where: any = { status: 'PUBLISHED', audience: audience === 'COMMUNITY' ? 'COMMUNITY' : 'PUBLIC' }
  // COMMUNITY posts are members-only content; require a session for that feed
  // so it is never scraped from the public GET this route otherwise serves.
  const viewerSession = await getServerSession(authOptions)
  if (where.audience === 'COMMUNITY' && !viewerSession?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // Group-only articles are visible only to members of the tagged group;
  // signed-out viewers never see one.
  const viewerId: string | null = (viewerSession?.user as any)?.id ?? null
  where.AND = [await groupOnlyVisibility(viewerId)]
  // The columns are `categories` and `tags`, both plain strings on the model —
  // filtering on `category`, or using the array operator `has` on `tags`,
  // threw at the database.
  if (category) where.categories = { contains: category, mode: 'insensitive' }
  if (tag) where.tags = { contains: tag, mode: 'insensitive' }

  const [posts, total] = await Promise.all([
    prisma.blogPost.findMany({
      where,
      include: {
        author: { select: { displayName: true, avatar: true } },
        _count: { select: { comments: true } },
      },
      orderBy: { publishedAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.blogPost.count({ where }),
  ])

  return NextResponse.json({ posts, total, page, totalPages: Math.ceil(total / limit) })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { title, content, excerpt, categories, tags, featuredImage, status, audience, groupId, groupOnly } = body

  if (!title || !content) {
    return NextResponse.json({ error: 'Title and content are required' }, { status: 400 })
  }

  // The body is rendered as markup by the reader
  // (src/components/blog/live-post-reader.tsx uses dangerouslySetInnerHTML),
  // and any signed-in member can post -- a COMMUNITY-audience post publishes
  // with no approval step at all. So the HTML is reduced to the allow-list
  // here, on the way in, and the stored column only ever holds markup this
  // app is willing to render. The CSP is the second layer, not the first.
  const safeContent = sanitizeArticleHtml(content)
  if (!safeContent.trim()) {
    return NextResponse.json({ error: 'Content is required' }, { status: 400 })
  }
  const safeTitle = sanitizePlainText(title)
  if (!safeTitle) {
    return NextResponse.json({ error: 'Title is required' }, { status: 400 })
  }
  const safeExcerpt = sanitizePlainText(excerpt)

  // Fail closed: a non-member tag is a 404 and nothing is stored; groupOnly
  // without a group is a 400.
  let groupTag: { groupId: string | null; groupOnly: boolean }
  try {
    groupTag = await resolveGroupTag((session.user as any).id, { groupId, groupOnly })
  } catch (err) {
    if (err instanceof GroupSocialError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }

  const slug = slugify(safeTitle)
  const existingSlug = await prisma.blogPost.findUnique({ where: { slug } })
  const finalSlug = existingSlug ? `${slug}-${Date.now()}` : slug

  // Publishing past the approval step is decided by the role in the database,
  // not the one frozen into the session token at sign-in.
  const isAdmin = isAdminRole((await userFromSession(session))?.role)
  const finalAudience = audience === 'COMMUNITY' ? 'COMMUNITY' : 'PUBLIC'
  // A COMMUNITY post never leaves the community, so it skips the public-site
  // approval gate and publishes immediately. A PUBLIC post keeps the existing
  // rule: an admin may publish directly, anyone else lands PENDING_APPROVAL.
  const finalStatus =
    finalAudience === 'COMMUNITY'
      ? 'PUBLISHED'
      : isAdmin
        ? (status ?? 'DRAFT')
        : status === 'DRAFT'
          ? 'DRAFT'
          : 'PENDING_APPROVAL'

  // `categories`/`tags` are plain String columns (comma-separated), not
  // arrays -- GET's `{ contains }` filter above only works against a string.
  // A caller may still send an array (the dashboard composer sends plain
  // strings; this keeps any array-sending caller working too).
  const toStringColumn = (value: unknown): string =>
    Array.isArray(value) ? value.join(',') : typeof value === 'string' ? value : ''

  const post = await prisma.blogPost.create({
    data: {
      title: safeTitle, slug: finalSlug, content: safeContent, excerpt: safeExcerpt,
      categories: toStringColumn(categories), tags: toStringColumn(tags), featuredImage,
      status: finalStatus,
      audience: finalAudience,
      groupId: groupTag.groupId,
      groupOnly: groupTag.groupOnly,
      authorId: (session.user as any).id,
      publishedAt: finalStatus === 'PUBLISHED' ? new Date() : null,
    },
  })

  // Only a live (published) group-tagged article notifies the group.
  if (groupTag.groupId && post.status === 'PUBLISHED') {
    await notifyGroupOfPost({ groupId: groupTag.groupId, authorId: (session.user as any).id, kind: 'article' })
  }

  return NextResponse.json({ post }, { status: 201 })
}
