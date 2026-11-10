'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { Loader2, FileText, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatDate } from '@/lib/utils'
import { GroupTagPicker, NO_GROUP_TAG, type GroupTag } from '@/components/groups/GroupTagPicker'
import { AiAssistPanel } from '@/components/blog/ai-editor'
import type { Plan } from '@/lib/plans'

type PostSummary = {
  id: string
  title: string
  slug: string
  excerpt: string
  publishedAt: string | null
  author?: { displayName: string | null }
}

type MyPost = {
  id: string
  title: string
  slug: string
  excerpt: string
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED'
  audience: 'COMMUNITY' | 'PUBLIC'
  createdAt: string
  publishedAt: string | null
}

/** Append an image (markdown) on its own paragraph at the end of the content. */
function appendImageMarkdown(content: string, markdown: string): string {
  const base = content.trim() ? content.replace(/\s+$/, '') + '\n\n' : ''
  return base + markdown + '\n'
}

function statusVariant(status: MyPost['status']) {
  if (status === 'PUBLISHED') return 'success' as const
  if (status === 'PENDING_APPROVAL') return 'warning' as const
  if (status === 'ARCHIVED') return 'secondary' as const
  return 'outline' as const
}

/**
 * The blog hub, shared by all three role dashboards: read PUBLIC posts (the
 * public site's feed) and COMMUNITY posts (dashboard-only), write either
 * kind, and track your own submissions. COMMUNITY posts publish instantly
 * and never leave the dashboard; PUBLIC posts go PENDING_APPROVAL unless an
 * admin is posting.
 */
export function BlogHub({
  basePath,
  currentPlan,
  upgradeHref,
}: {
  basePath: string
  currentPlan: Plan
  upgradeHref?: string
}) {
  const [tab, setTab] = useState('public')
  const [publicPosts, setPublicPosts] = useState<PostSummary[]>([])
  const [communityPosts, setCommunityPosts] = useState<PostSummary[]>([])
  const [feedLoading, setFeedLoading] = useState(true)
  const [mine, setMine] = useState<MyPost[]>([])
  const [mineLoading, setMineLoading] = useState(false)

  const [title, setTitle] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [content, setContent] = useState('')
  const [audience, setAudience] = useState<'COMMUNITY' | 'PUBLIC'>('COMMUNITY')
  const [groupTag, setGroupTag] = useState<GroupTag>(NO_GROUP_TAG)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitted, setSubmitted] = useState<MyPost['status'] | null>(null)

  const loadFeeds = useCallback(async () => {
    setFeedLoading(true)
    try {
      const [pub, com] = await Promise.all([
        fetch('/api/blog?limit=20').then((r) => r.json()),
        fetch('/api/blog?audience=COMMUNITY&limit=20').then((r) => r.json()),
      ])
      setPublicPosts(pub.posts ?? [])
      setCommunityPosts(com.posts ?? [])
    } finally {
      setFeedLoading(false)
    }
  }, [])

  const loadMine = useCallback(async () => {
    setMineLoading(true)
    try {
      const res = await fetch('/api/blog?mine=1')
      const data = await res.json()
      setMine(data.posts ?? [])
    } finally {
      setMineLoading(false)
    }
  }, [])

  useEffect(() => { loadFeeds() }, [loadFeeds])
  useEffect(() => { if (tab === 'mine') loadMine() }, [tab, loadMine])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          groupTag.groupId
            ? { title, excerpt, content, audience, groupId: groupTag.groupId, groupOnly: groupTag.groupOnly }
            : { title, excerpt, content, audience }
        ),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSubmitError(data.error ?? 'Could not submit your post.')
        return
      }
      setSubmitted(data.post.status)
      setTitle('')
      setExcerpt('')
      setContent('')
      setGroupTag(NO_GROUP_TAG)
      if (audience === 'COMMUNITY') loadFeeds()
    } catch {
      setSubmitError('Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  function PostList({ posts, hrefPrefix }: { posts: PostSummary[]; hrefPrefix: string }) {
    if (feedLoading) {
      return (
        <div className="flex justify-center py-10">
          <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
        </div>
      )
    }
    if (posts.length === 0) {
      return <p className="text-sm text-slate-500 py-6">Nothing published yet.</p>
    }
    return (
      <div className="grid gap-4 mt-4">
        {posts.map((p) => (
          <Card key={p.id}>
            <CardContent className="p-6">
              <Link href={`${hrefPrefix}/${p.slug}`} className="font-semibold text-slate-900 hover:text-plum-800">
                {p.title}
              </Link>
              <p className="text-sm text-slate-600 mt-1 line-clamp-2">{p.excerpt}</p>
              <p className="text-xs text-slate-500 mt-2">
                {p.author?.displayName ?? 'MyVow'} {p.publishedAt ? `· ${formatDate(p.publishedAt)}` : ''}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Blog</h1>
        <p className="text-slate-500 mt-1">Read the public blog and community-only posts, or write your own.</p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="public">Public blog</TabsTrigger>
          <TabsTrigger value="community"><Users className="w-3.5 h-3.5 mr-1 inline" />Community</TabsTrigger>
          <TabsTrigger value="write">Write</TabsTrigger>
          <TabsTrigger value="mine">My posts</TabsTrigger>
        </TabsList>

        <TabsContent value="public">
          <PostList posts={publicPosts} hrefPrefix={`${basePath}/blog`} />
        </TabsContent>

        <TabsContent value="community">
          <PostList posts={communityPosts} hrefPrefix={`${basePath}/blog`} />
        </TabsContent>

        <TabsContent value="write">
          <Card className="mt-4">
            <CardContent className="p-6">
              {submitted ? (
                <div className="text-center py-6 space-y-3">
                  <FileText className="w-8 h-8 mx-auto text-plum-400" />
                  <p className="font-medium text-slate-900">
                    {submitted === 'PUBLISHED' ? 'Your post is live.' : 'Submitted for review.'}
                  </p>
                  <p className="text-sm text-slate-500">
                    {submitted === 'PUBLISHED'
                      ? 'It is already visible to the community.'
                      : 'A staff member will review it before it appears on the public site.'}
                  </p>
                  <Button variant="outline" onClick={() => setSubmitted(null)}>Write another</Button>
                </div>
              ) : (
                <form onSubmit={submit} className="space-y-4">
                  {submitError && (
                    <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                      {submitError}
                    </p>
                  )}
                  <div className="space-y-1.5">
                    <Label>Audience</Label>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={audience === 'COMMUNITY' ? 'default' : 'outline'}
                        onClick={() => setAudience('COMMUNITY')}
                      >
                        Community only
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={audience === 'PUBLIC' ? 'default' : 'outline'}
                        onClick={() => setAudience('PUBLIC')}
                      >
                        Submit to public site
                      </Button>
                    </div>
                    <p className="text-xs text-slate-500">
                      {audience === 'COMMUNITY'
                        ? 'Publishes instantly, visible only inside MyVow.'
                        : 'Reviewed by an admin before it appears on the public MyVow blog.'}
                    </p>
                  </div>
                  <AiAssistPanel
                    currentPlan={currentPlan}
                    upgradeHref={upgradeHref}
                    onDraft={(draft) => {
                      setTitle(draft.title.slice(0, 200))
                      setContent(draft.content)
                    }}
                    onInsertImage={(markdown) =>
                      setContent((prev) => appendImageMarkdown(prev, markdown))
                    }
                  />
                  <div className="space-y-1.5">
                    <Label htmlFor="post-title">Title</Label>
                    <Input id="post-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="post-excerpt">Excerpt (optional)</Label>
                    <Input id="post-excerpt" value={excerpt} onChange={(e) => setExcerpt(e.target.value)} maxLength={300} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="post-content">Content</Label>
                    <Textarea
                      id="post-content"
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      required
                      rows={10}
                      placeholder="Write in Markdown or plain text…"
                    />
                  </div>
                  <GroupTagPicker value={groupTag} onChange={setGroupTag} idPrefix="blog-group" />
                  <Button type="submit" disabled={submitting || !title.trim() || !content.trim()}>
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit'}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mine">
          {mineLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
            </div>
          ) : mine.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">You haven&apos;t written anything yet.</p>
          ) : (
            <div className="grid gap-3 mt-4">
              {mine.map((p) => (
                <Card key={p.id}>
                  <CardContent className="p-5 flex items-start justify-between gap-4">
                    <div>
                      <p className="font-medium text-slate-900">{p.title}</p>
                      <p className="text-sm text-slate-600 line-clamp-1">{p.excerpt}</p>
                      <p className="text-xs text-slate-500 mt-1">{formatDate(p.createdAt)}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge variant={statusVariant(p.status)}>{p.status.replace('_', ' ')}</Badge>
                      <Badge variant="outline">{p.audience}</Badge>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
