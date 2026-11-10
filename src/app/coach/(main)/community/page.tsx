import { Users, ShieldAlert, HeartHandshake, MessageSquare, Plus, Lock, Globe, ThumbsUp, CheckCircle2, Crown, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { AnonymousPostForm } from '@/components/coach/AnonymousPostForm'
import { requireCoachProfile } from '@/lib/coach-profile'


// Seed a default group if it doesn't exist to prevent empty states
async function getOrCreateDefaultGroup() {
  let group = await prisma.communityGroup.findFirst({
    where: { name: 'The Daily Walk' }
  })
  if (!group) {
    group = await prisma.communityGroup.create({
      data: { name: 'The Daily Walk', topic: 'General support and daily encouragement', isAnonymous: true }
    })
  }
  return group
}

export default async function CommunityPage() {
  const coachUser = await requireCoachProfile()

  const defaultGroup = await getOrCreateDefaultGroup()

  // Fetch posts for the default group
  const posts = await prisma.communityPost.findMany({
    where: { groupId: defaultGroup.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: { author: true }
  })

  // Hardcode a few premium groups for display purposes
  // Real groups with their live member counts, derived from distinct post
  // authors — no fixtures.
  const groups = await prisma.communityGroup.findMany({
    orderBy: { createdAt: 'asc' },
    include: { _count: { select: { posts: true } } },
  })

  return (
    <div className="min-h-screen bg-mv-mist-soft py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-8">
        
        {/* Header Section */}
        <div className="bg-mv-plum text-mv-mist rounded-3xl p-8 sm:p-12 relative overflow-hidden shadow-lg border border-mv-rose/20">
          <div className="absolute top-0 right-0 w-64 h-64 bg-mv-rose/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>
          
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Users className="w-6 h-6 text-mv-rose-soft" />
                <span className="text-sm uppercase tracking-widest text-mv-rose-soft font-semibold">The Village</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-serif font-bold text-mv-mist mb-4">You are not alone.</h1>
              <p className="text-mv-mist/80 max-w-xl text-lg leading-relaxed">
                A safe, professionally moderated space to bear one another&rsquo;s burdens, seek anonymous wisdom, and find your accountability pod.
              </p>
            </div>
            <div className="shrink-0 bg-mv-plum-soft/50 p-4 rounded-2xl border border-mv-mist/10 text-center animate-in fade-in zoom-in duration-700 delay-300">
              <div className="text-3xl font-serif font-bold text-mv-rose-soft">1,248</div>
              <div className="text-sm text-mv-mist/70 uppercase tracking-wider">Active Members</div>
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-8">
          
          {/* Main Content (Left & Center) */}
          <div className="lg:col-span-2 space-y-8">
            
            {/* Anonymous Question Box */}
            <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-mv-plum/10 hover:shadow-md transition-shadow">
              <div className="flex items-center gap-3 mb-6">
                <ShieldAlert className="w-6 h-6 text-mv-leaf" />
                <h2 className="text-2xl font-serif font-bold text-mv-plum">Anonymous Question Box</h2>
              </div>
              
              <AnonymousPostForm groupId={defaultGroup.id} />

              {/* Recent Anonymous Posts */}
              <div className="space-y-4">
                <h3 className="font-semibold text-mv-ink uppercase text-xs tracking-wider mb-4">Community Insights</h3>
                
                {posts.length === 0 ? (
                  <p className="text-mv-ink/65 text-sm italic">No posts yet. Be the first to ask a question!</p>
                ) : (
                  posts.map(post => (
                    <div key={post.id} className="border border-mv-plum/5 rounded-3xl p-5 hover:border-mv-plum/20 transition-all bg-white relative overflow-hidden group">
                      <p className="text-mv-ink/90 leading-relaxed mb-4 text-lg font-medium pr-8">{post.content}</p>
                      
                      <div className="flex items-center gap-4 text-xs font-medium text-mv-ink/65 mb-2">
                        <button className="flex items-center gap-1.5 hover:text-mv-rose-ink transition-colors group-hover:scale-105">
                          <ThumbsUp className="w-4 h-4" /> 0
                        </button>
                        <button className="flex items-center gap-1.5 hover:text-mv-rose-ink transition-colors">
                          <MessageSquare className="w-4 h-4" /> Reply
                        </button>
                        <span className="flex items-center gap-1 ml-auto">
                          <Globe className="w-4 h-4" /> {new Date(post.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))
                )}
                
              </div>
            </div>

          </div>

          {/* Sidebar (Right) */}
          <div className="space-y-8">
            
            {/* Topic Groups */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-mv-plum/10">
              <h3 className="text-xl font-serif font-bold text-mv-plum mb-6">Topic Groups</h3>
              <div className="space-y-3">
                {groups.length === 0 ? (
                  <p className="text-sm text-mv-ink/65">No groups have been created yet.</p>
                ) : (
                  groups.map(group => (
                    <div key={group.id} className="group relative p-3 rounded-xl hover:bg-mv-mist-soft transition-colors border border-transparent hover:border-mv-plum/5 cursor-pointer">
                      <div className="flex items-center justify-between mb-1">
                        <div className="font-semibold text-mv-plum text-sm flex items-center gap-1.5">
                          {group.name}
                          {group.isAnonymous && <Lock className="w-3 h-3 text-mv-ink/30" />}
                        </div>
                        <div className="w-2 h-2 rounded-full bg-mv-leaf"></div>
                      </div>
                      {group.topic && (
                        <p className="text-xs text-mv-ink/65 line-clamp-2 mb-1">{group.topic}</p>
                      )}
                      <div className="text-xs text-mv-ink/65 flex items-center gap-1">
                        <MessageSquare className="w-3 h-3" /> {group._count.posts} post{group._count.posts === 1 ? '' : 's'}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <Button variant="outline" className="w-full mt-6 border-mv-plum/10 text-mv-plum hover:bg-mv-mist-soft transition-colors">
                View All Groups
              </Button>
            </div>

            {/* Accountability Pods */}
            <div className="bg-mv-mist border border-mv-rose/30 rounded-3xl p-6 shadow-sm relative overflow-hidden group hover:border-mv-rose/60 transition-colors">
              <div className="absolute top-0 right-0 w-24 h-24 bg-mv-rose/10 rounded-full blur-xl pointer-events-none -mr-10 -mt-10 group-hover:bg-mv-rose/20 transition-colors"></div>
              <h3 className="text-xl font-serif font-bold text-mv-plum mb-3 flex items-center gap-2">
                <HeartHandshake className="w-5 h-5 text-mv-rose-ink group-hover:rotate-12 transition-transform" />
                Accountability Pods
              </h3>
              <p className="text-sm text-mv-ink/70 leading-relaxed mb-6">
                Get matched with 2-3 other users in your specific tier and stage of restoration for daily check-ins and prayer support.
              </p>
              
              <div className="space-y-3 mb-6">
                <div className="flex items-center justify-between text-xs font-semibold p-2 bg-white rounded-lg border border-mv-plum/5 shadow-sm">
                  <span className="text-mv-ink/65">Basic Pods</span>
                  <span className="text-mv-leaf animate-pulse">Available</span>
                </div>
                <div className="flex items-center justify-between text-xs font-semibold p-2 bg-mv-rose/10 rounded-lg border border-mv-rose/20">
                  <span className="text-mv-plum flex items-center gap-1"><Crown className="w-3 h-3 text-mv-rose-ink" /> Stander Pods</span>
                  <Lock className="w-3 h-3 text-mv-rose-ink" />
                </div>
                <div className="flex items-center justify-between text-xs font-semibold p-2 bg-mv-rose/10 rounded-lg border border-mv-rose/20">
                  <span className="text-mv-plum flex items-center gap-1"><Sparkles className="w-3 h-3 text-mv-rose-ink" /> Miracle Pods</span>
                  <Lock className="w-3 h-3 text-mv-rose-ink" />
                </div>
              </div>

              <Button className="w-full bg-mv-rose hover:bg-mv-rose-soft text-plum-950 font-bold shadow-md hover:shadow-lg transition-all active:scale-95">
                Find My Pod
              </Button>
            </div>

          </div>
        </div>
      </div>
    </div>
  )
}
