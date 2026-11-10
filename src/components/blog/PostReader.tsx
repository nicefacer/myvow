import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { canViewGroupTagged } from '@/lib/groups/social'

/** Reads one post by slug, dashboard-side. Server component, direct Prisma read. */
export async function PostReader({ slug, basePath }: { slug: string; basePath: string }) {
  const post = await prisma.blogPost.findUnique({
    where: { slug },
    select: {
      title: true,
      content: true,
      excerpt: true,
      publishedAt: true,
      status: true,
      authorId: true,
      groupId: true,
      groupOnly: true,
      author: { select: { displayName: true } },
    },
  })

  if (!post || post.status !== 'PUBLISHED') notFound()
  // A group-only article is a 404 to anyone outside its group.
  if (post.groupOnly) {
    const session = await getServerSession(authOptions)
    const viewerId: string | null = (session?.user as any)?.id ?? null
    if (!(await canViewGroupTagged(post, viewerId))) notFound()
  }

  return (
    <div className="max-w-3xl space-y-6">
      <Link href={`${basePath}/blog`} className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-plum-800">
        <ArrowLeft className="h-4 w-4" /> Back to blog
      </Link>
      <div>
        <h1 className="text-3xl font-bold text-mv-plum">{post.title}</h1>
        <p className="text-sm text-slate-500 mt-2">
          {post.author?.displayName ?? 'MyVow'} {post.publishedAt ? `· ${formatDate(post.publishedAt)}` : ''}
        </p>
      </div>
      <div className="prose prose-slate max-w-none whitespace-pre-wrap">{post.content}</div>
    </div>
  )
}
