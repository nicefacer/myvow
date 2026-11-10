import { ShieldAlert, HeartHandshake, MessageSquare, Lock, BookHeart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'
import { PostAuthorLine } from '@/components/community/PostAuthorLine'
import { CommunitySearchBar } from '@/components/community/CommunitySearchBar'
import { MyPostsTab } from '@/components/community/MyPostsTab'

/**
 * The shared MyVow community — one implementation mounted on the public
 * /community route and inside every role dashboard.
 *
 * This is deliberately distinct from a coach's own forum
 * (/coach/provider-dashboard/community), which is private to that coach's
 * couples.
 */
export async function CommunityPanel({
  chrome = 'page',
  basePath = '/client/dashboard',
  communityBasePath = '/community',
}: {
  chrome?: 'page' | 'embedded'
  /** Where the Prayer Circles / Groups links point -- the caller's own dashboard root. */
  basePath?: string
  /** URL of the community section this panel is mounted under -- where room links point. */
  communityBasePath?: string
}) {
  const rooms = await prisma.covenantCommunityRoom.findMany({
    where: { activeStatus: true },
    orderBy: { createdAt: 'asc' },
  })

  // Prayer room leads when present; otherwise fall back to the first room.
  const defaultRoom = rooms.find((r) => r.name.includes('Prayer')) || rooms[0]

  let recentPosts: any[] = []
  let firstNameFor: (userId: string) => string = () => 'Community Member'
  if (defaultRoom) {
    recentPosts = await prisma.covenantCommunityPost.findMany({
      // deletedAt: null -- a soft-deleted post (Task 6) must drop out of every
      // feed read, this landing page included.
      where: { roomId: defaultRoom.id, moderationStatus: 'APPROVED', deletedAt: null },
      orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
      take: 5,
      // First name from the sealed identity record, not a User join. Community
      // members are entitled to each other's first name -- a straight resolve.
      // `role` comes straight off the User row for the author-line badge.
      include: {
        user: { select: { id: true, role: true } },
        comments: { where: { deletedAt: null, moderationStatus: 'APPROVED' } },
      },
    })
    const identities = await getIdentities(recentPosts.map((p) => p.userId))
    firstNameFor = (userId: string) => identities.get(userId)?.firstName || 'Community Member'
  }

  const outer =
    chrome === 'page' ? 'min-h-screen bg-mv-mist-soft py-8 px-4 sm:px-6 lg:px-8' : ''
  const inner = chrome === 'page' ? 'max-w-6xl mx-auto space-y-8' : 'space-y-8'

  return (
    <div className={outer}>
      <div className={inner}>
        
        {/* Header Section */}
        <div className="bg-mv-plum text-mv-mist rounded-3xl p-8 sm:p-12 relative overflow-hidden shadow-lg border border-mv-rose/20">
          <div className="absolute top-0 right-0 w-64 h-64 bg-mv-rose/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>
          
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <ShieldAlert className="w-6 h-6 text-mv-rose-soft" />
                <span className="text-sm uppercase tracking-widest text-mv-rose-soft font-semibold">Myvow Covenant Safe Community</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-serif font-bold text-mv-mist mb-4">A Safe Place to Heal.</h1>
              <p className="text-mv-mist/90 font-medium mb-2">Welcome to Myvow Covenant Safe Community.</p>
              <p className="text-mv-mist/80 max-w-xl text-lg leading-relaxed">
                Professionally moderated, stage-specific rooms designed to protect you, offer biblical wisdom, and connect you with women walking the same path.
              </p>
              <div className="mt-6 max-w-md">
                <CommunitySearchBar communityBasePath={communityBasePath} />
              </div>
            </div>
            <div className="shrink-0 bg-mv-plum-soft/50 p-4 rounded-2xl border border-mv-mist/10 text-center animate-in fade-in zoom-in duration-700 delay-300">
              <div className="text-3xl font-serif font-bold text-mv-rose-soft">{rooms.length}</div>
              <div className="text-sm text-mv-mist/70 uppercase tracking-wider">Safe Rooms</div>
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-8">
          
          {/* Main Content (Left & Center) */}
          <div className="lg:col-span-2 space-y-8">
            
            <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-mv-plum/10">
              <div className="flex items-center gap-3 mb-6">
                <BookHeart className="w-6 h-6 text-mv-leaf" />
                <h2 className="text-2xl font-serif font-bold text-mv-plum">Recent Encouragement</h2>
              </div>
              
              <div className="space-y-4">
                {recentPosts.length === 0 ? (
                  <p className="text-mv-ink/65 text-sm italic">No recent posts found in {defaultRoom?.name}. Be the first to share.</p>
                ) : (
                  recentPosts.map(post => (
                    <div key={post.id} className="border border-mv-plum/5 rounded-3xl p-5 hover:border-mv-plum/20 transition-all bg-white relative overflow-hidden group">
                      <PostAuthorLine
                        firstName={firstNameFor(post.userId)}
                        role={post.user?.role ?? 'MEMBER'}
                        isAnonymous={post.isAnonymous}
                        createdAt={post.createdAt}
                        edited={Boolean(post.editedAt)}
                      />
                      <p className="text-mv-ink/90 leading-relaxed mb-4 font-medium">{post.content}</p>

                      <Link href={`${communityBasePath}/${post.roomId}`} className="flex items-center gap-1.5 text-xs font-medium text-mv-ink/65 hover:text-mv-rose-ink transition-colors">
                        <MessageSquare className="w-4 h-4" /> {post.comments.length} Replies
                      </Link>
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>

          {/* Sidebar (Right) */}
          <div className="space-y-8">

            <MyPostsTab communityBasePath={communityBasePath} />

            {/* Safe Rooms */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-mv-plum/10">
              <h3 className="text-xl font-serif font-bold text-mv-plum mb-6">Safe Rooms</h3>
              <div className="space-y-3">
                {rooms.map(room => (
                  <Link href={`${communityBasePath}/${room.id}`} key={room.id} className="block group relative p-3 rounded-xl hover:bg-mv-mist-soft transition-colors border border-transparent hover:border-mv-plum/5 cursor-pointer">
                    <div className="flex items-center justify-between mb-1">
                      <div className="font-semibold text-mv-plum text-sm flex items-center gap-1.5">
                        {room.name}
                      </div>
                      {room.privacyLevel === 'PRIVATE' && <Lock className="w-3 h-3 text-mv-ink/30" />}
                    </div>
                    <div className="text-xs text-mv-ink/65 line-clamp-2 mt-1">
                      {room.description}
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            {/* Prayer Circles */}
            <div className="bg-mv-mist border border-mv-rose/30 rounded-3xl p-6 shadow-sm relative overflow-hidden group hover:border-mv-rose/60 transition-colors">
              <div className="absolute top-0 right-0 w-24 h-24 bg-mv-rose/10 rounded-full blur-xl pointer-events-none -mr-10 -mt-10 group-hover:bg-mv-rose/20 transition-colors"></div>
              <h3 className="text-xl font-serif font-bold text-mv-plum mb-3 flex items-center gap-2">
                <HeartHandshake className="w-5 h-5 text-mv-rose-ink group-hover:rotate-12 transition-transform" />
                Prayer Circles
              </h3>
              <p className="text-sm text-mv-ink/70 leading-relaxed mb-6">
                Join a small, confidential weekly prayer circle to share burdens with a trusted group of sisters.
              </p>
              
              <Link href={`${basePath}/prayer-circles`}>
                <Button className="w-full bg-mv-rose hover:bg-mv-rose-soft text-plum-950 font-bold shadow-md hover:shadow-lg transition-all active:scale-95">
                  Join a Prayer Circle
                </Button>
              </Link>
            </div>

          </div>
        </div>
      </div>
    </div>
  )
}
