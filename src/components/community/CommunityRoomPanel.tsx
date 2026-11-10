import { ShieldAlert, ArrowLeft, MessageSquare, HeartHandshake, Repeat2 } from 'lucide-react'
import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'
import { notFound } from 'next/navigation'
import { GeneralAnonymousPostForm } from '@/components/community/GeneralAnonymousPostForm'
import { PostEngagementBar } from '@/components/community/PostEngagementBar'
import { CommentForm } from '@/components/community/CommentForm'
import { PostAuthorLine } from '@/components/community/PostAuthorLine'
import { PostOwnerMenu } from '@/components/community/PostOwnerMenu'
import { PostMediaGrid, type AttachedMedia } from '@/components/community/PostMediaAttach'
import { CommunitySearchBar } from '@/components/community/CommunitySearchBar'
import { canModerateRoom } from '@/lib/community/access'

/**
 * The shared MyVow community room feed -- one implementation mounted on the
 * public /community/[roomId] route and inside every role dashboard's own
 * community section.
 *
 * Auth is owned by the page wrapper (each shell knows its own login path); the
 * resolved caller id is passed in so this panel stays a pure render of one
 * room. `communityBasePath` is the URL of the community section this panel is
 * mounted under, so the "Back to Safe Rooms" link stays inside that shell.
 */
export async function CommunityRoomPanel({
  roomId,
  userId,
  communityBasePath = '/community',
  chrome = 'page',
}: {
  roomId: string
  userId: string
  /** URL of the community section this room lives under (e.g. /client/dashboard/community). */
  communityBasePath?: string
  chrome?: 'page' | 'embedded'
}) {
  const room = await prisma.covenantCommunityRoom.findUnique({
    where: { id: roomId },
    include: {
      posts: {
        // deletedAt: null -- a soft-deleted post (Task 6) must drop out of the
        // feed entirely; this is the CRITICAL fix deferred from Task 6.
        where: { moderationStatus: 'APPROVED', deletedAt: null },
        // Engagement-ranked: more-liked (and more-reposted/replied) content
        // is shown first, tied broken by recency.
        orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
        include: {
          // First names come from the sealed identity record, not a User
          // join; `role` comes straight off the User row for the author-line
          // badge (roleBadgeLabel).
          user: { select: { id: true, role: true } },
          repostOf: { select: { id: true, content: true, userId: true, isAnonymous: true, deletedAt: true } },
          media: { orderBy: { position: 'asc' } },
          comments: {
            // Same soft-delete filter as posts above.
            where: { moderationStatus: 'APPROVED', deletedAt: null },
            orderBy: { createdAt: 'asc' },
            include: { user: { select: { id: true, role: true } } }
          }
        }
      }
    }
  })

  if (!room) notFound()

  // Drives PostOwnerMenu's canEdit/canDelete: edit is owner-only (matches
  // editCommunityPost/editCommunityComment); delete is owner OR a room
  // manager/admin (matches deleteCommunityPost/deleteCommunityComment).
  const currentUser = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
  const canModerate = currentUser ? canModerateRoom(currentUser, room) : false

  // Community members are entitled to each other's first name (or the member
  // chose to post anonymously), so this is a straight resolve, not a reveal.
  const communityIdentities = await getIdentities([
    ...room.posts.flatMap((p) => [p.userId, ...p.comments.map((c) => c.userId)]),
    ...room.posts.flatMap((p) => (p.repostOf ? [p.repostOf.userId] : [])),
  ])
  const firstNameFor = (userId: string) =>
    communityIdentities.get(userId)?.firstName || 'Community Member'

  // The caller's own likes/follows, so the engagement bar renders correctly
  // on first paint rather than assuming "not liked" for everyone.
  const [myLikes, myFollows] = await Promise.all([
    prisma.communityPostLike.findMany({
      where: { userId, postId: { in: room.posts.map((p) => p.id) } },
      select: { postId: true },
    }),
    prisma.communityPostFollow.findMany({
      where: { userId, postId: { in: room.posts.map((p) => p.id) } },
      select: { postId: true },
    }),
  ])
  const likedPostIds = new Set(myLikes.map((l) => l.postId))
  const followedPostIds = new Set(myFollows.map((f) => f.postId))

  const outer =
    chrome === 'page' ? 'min-h-screen bg-mv-mist-soft py-8 px-4 sm:px-6 lg:px-8' : ''
  const inner = chrome === 'page' ? 'max-w-4xl mx-auto space-y-8' : 'space-y-8'

  return (
    <div className={outer}>
      <div className={inner}>

        <Link href={communityBasePath} className="inline-flex items-center gap-2 text-sm font-semibold text-mv-ink/65 hover:text-mv-plum transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to Safe Rooms
        </Link>

        {/* Room Header */}
        <div className="bg-white rounded-3xl p-8 border border-mv-plum/10 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <HeartHandshake className="w-8 h-8 text-mv-leaf" />
            <h1 className="text-3xl font-serif font-bold text-mv-plum">{room.name}</h1>
          </div>
          <p className="text-mv-ink/80 text-lg">{room.description}</p>
        </div>

        {/* Search this room */}
        <CommunitySearchBar roomId={room.id} communityBasePath={communityBasePath} placeholder={`Search ${room.name}...`} />

        {/* Create Post */}
        <GeneralAnonymousPostForm roomId={room.id} />

        {/* Feed */}
        <div className="space-y-6">
          {room.posts.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-3xl border border-mv-plum/5">
              <ShieldAlert className="w-12 h-12 text-mv-ink/20 mx-auto mb-4" />
              <h3 className="text-xl font-serif font-bold text-mv-ink/65 mb-2">It&rsquo;s quiet in here</h3>
              <p className="text-mv-ink/65 text-sm max-w-sm mx-auto">Be the first to share an encouragement or ask for prayer in this safe space.</p>
            </div>
          ) : (
            room.posts.map(post => (
              <div key={post.id} className="bg-white rounded-3xl p-6 border border-mv-plum/10 shadow-sm">

                {post.repostOf && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-mv-leaf mb-3">
                    <Repeat2 className="w-3.5 h-3.5" />
                    Reposted from {post.repostOf.isAnonymous ? 'Anonymous' : firstNameFor(post.repostOf.userId)}
                  </p>
                )}

                {/* Post Author & Content */}
                <div className="mb-6">
                  <PostAuthorLine
                    firstName={firstNameFor(post.userId)}
                    role={post.user?.role ?? 'MEMBER'}
                    isAnonymous={post.isAnonymous}
                    createdAt={post.createdAt}
                    edited={Boolean(post.editedAt)}
                  />

                  <PostOwnerMenu
                    id={post.id}
                    kind="post"
                    initialContent={post.content}
                    initialTitle={post.title ?? ''}
                    canEdit={post.userId === userId}
                    canDelete={post.userId === userId || canModerate}
                  >
                    {post.title && <h3 className="text-lg font-serif font-bold text-mv-plum mb-1">{post.title}</h3>}
                    {post.content && <p className="text-mv-ink/90 whitespace-pre-wrap">{post.content}</p>}
                    {post.repostOf && (post.repostOf.deletedAt || post.repostOf.content) && (
                      <div className="mt-3 rounded-xl border border-mv-plum/10 bg-mv-mist-soft/40 p-3 text-sm text-mv-ink/70 whitespace-pre-wrap">
                        {post.repostOf.deletedAt ? 'This post was removed.' : post.repostOf.content}
                      </div>
                    )}
                    <PostMediaGrid media={post.media.map((m): AttachedMedia => ({ id: m.mediaId, kind: m.kind }))} />
                  </PostOwnerMenu>

                  <PostEngagementBar
                    postId={post.id}
                    initialLiked={likedPostIds.has(post.id)}
                    initialLikeCount={post.likeCount}
                    initialFollowing={followedPostIds.has(post.id)}
                    initialRepostCount={post.repostCount}
                  />
                </div>

                {/* Comments Section */}
                <div className="bg-mv-mist-soft/50 rounded-2xl p-4 space-y-4">
                  <h4 className="text-xs uppercase tracking-wider font-bold text-mv-ink/65 flex items-center gap-1.5 mb-2">
                    <MessageSquare className="w-3 h-3" /> {post.comments.length} Replies
                  </h4>

                  {post.comments.map(comment => (
                    <div key={comment.id} className="border-l-2 border-mv-rose/30 pl-4 py-1">
                      <PostAuthorLine
                        firstName={firstNameFor(comment.userId)}
                        role={comment.user?.role ?? 'MEMBER'}
                        isAnonymous={comment.isAnonymous}
                        createdAt={comment.createdAt}
                        edited={Boolean(comment.editedAt)}
                      />
                      <PostOwnerMenu
                        id={comment.id}
                        kind="comment"
                        initialContent={comment.content}
                        canEdit={comment.userId === userId}
                        canDelete={comment.userId === userId || canModerate}
                      >
                        <p className="text-mv-ink/80 text-sm whitespace-pre-wrap">{comment.content}</p>
                      </PostOwnerMenu>
                    </div>
                  ))}

                  <CommentForm postId={post.id} />
                </div>

              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
