'use client'

import { useState } from 'react'
import { Flame, MessageCircle, Heart, Search, Plus, TrendingUp, Pin, User, Clock } from 'lucide-react'

const TOPICS = [
  {
    id: '1',
    title: 'How to handle recurring arguments about finances?',
    author: 'David & Emma',
    replies: 24,
    likes: 12,
    time: '2 hours ago',
    isPinned: true,
    isHot: true,
    category: 'Communication'
  },
  {
    id: '2',
    title: 'Success Story: We finally broke our negative cycle!',
    author: 'Sarah J.',
    replies: 45,
    likes: 89,
    time: 'Yesterday',
    isPinned: false,
    isHot: true,
    category: 'Wins'
  },
  {
    id: '3',
    title: 'Weekly Check-in Template - Download Here',
    author: 'Coach Marcus',
    replies: 156,
    likes: 230,
    time: '3 days ago',
    isPinned: true,
    isHot: false,
    category: 'Resources'
  },
  {
    id: '4',
    title: 'Navigating in-law boundaries during holidays',
    author: 'Anonymous',
    replies: 18,
    likes: 5,
    time: '4 hours ago',
    isPinned: false,
    isHot: false,
    category: 'Boundaries'
  }
]

export default function CommunityPage() {
  const [filter, setFilter] = useState('latest')

  return (
    <div className="space-y-8">
      {/* Header & Hero */}
      <div className="bg-gradient-to-r from-rose-500 to-plum-800 rounded-3xl p-8 text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-lg relative overflow-hidden">
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-40 h-40 bg-white/10 rounded-full blur-2xl"></div>
        <div className="absolute bottom-0 left-0 -mb-10 -ml-10 w-40 h-40 bg-black/10 rounded-full blur-2xl"></div>
        
        <div className="relative z-10">
          <h1 className="text-3xl font-bold tracking-tight mb-2">Coach Community</h1>
          <p className="text-rose-100 max-w-lg">A safe space for your enrolled students to connect, share experiences, and grow together.</p>
        </div>
        
        <div className="relative z-10 flex gap-3 w-full md:w-auto">
          <button className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-white text-rose-600 px-6 py-3 rounded-xl font-bold shadow-sm hover:shadow transition-all hover:scale-105 active:scale-95">
            <Plus className="w-5 h-5" />
            New Topic
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        
        {/* Main Feed */}
        <div className="lg:col-span-3 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex bg-slate-100/50 p-1 rounded-xl">
              <button 
                onClick={() => setFilter('latest')}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-all flex items-center gap-2 ${filter === 'latest' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Clock className="w-4 h-4" /> Latest
              </button>
              <button 
                onClick={() => setFilter('hot')}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-all flex items-center gap-2 ${filter === 'hot' ? 'bg-white text-rose-500 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Flame className="w-4 h-4" /> Hot Topics
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input 
                type="text" 
                placeholder="Search discussions..." 
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:border-rose-500 focus:ring-2 focus:ring-rose-200 transition-all outline-none shadow-sm"
              />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="divide-y divide-slate-100">
              {TOPICS.map((topic, i) => (
                <div key={topic.id} className="p-5 hover:bg-slate-50 transition-colors group cursor-pointer flex gap-4">
                  <div className="flex flex-col items-center gap-1 min-w-[50px]">
                    <img src={`https://api.dicebear.com/7.x/notionists/svg?seed=${topic.author}`} alt="avatar" className="w-10 h-10 rounded-full bg-slate-100" />
                  </div>
                  
                  <div className="flex-1">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          {topic.isPinned && <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-plum-800 bg-plum-50 px-2 py-0.5 rounded-md"><Pin className="w-3 h-3" /> Pinned</span>}
                          {topic.isHot && <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-rose-600 bg-rose-50 px-2 py-0.5 rounded-md"><Flame className="w-3 h-3" /> Hot</span>}
                          <span className="text-xs font-medium text-slate-500 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">{topic.category}</span>
                        </div>
                        <h3 className="font-semibold text-lg text-slate-900 group-hover:text-rose-600 transition-colors">{topic.title}</h3>
                        <p className="text-sm text-slate-500 mt-1 flex items-center gap-2">
                          <User className="w-3 h-3" /> {topic.author}
                          <span className="w-1 h-1 rounded-full bg-slate-300"></span>
                          <Clock className="w-3 h-3" /> {topic.time}
                        </p>
                      </div>
                      
                      <div className="flex flex-col items-end gap-2 text-slate-400">
                        <div className="flex items-center gap-3">
                          <span className="flex items-center gap-1.5 text-sm font-medium hover:text-rose-500 transition-colors">
                            <Heart className="w-4 h-4" /> {topic.likes}
                          </span>
                          <span className="flex items-center gap-1.5 text-sm font-medium hover:text-plum-600 transition-colors">
                            <MessageCircle className="w-4 h-4" /> {topic.replies}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          
          <div className="text-center pt-4">
            <button className="text-slate-500 font-medium text-sm hover:text-rose-500 transition-colors">Load more discussions...</button>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
            <h3 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-plum-600" />
              Trending Topics
            </h3>
            <div className="space-y-4">
              {['Communication', 'Intimacy', 'Boundaries', 'Finances'].map((tag, i) => (
                <div key={tag} className="flex items-center justify-between group cursor-pointer">
                  <span className="text-sm font-medium text-slate-700 group-hover:text-rose-500 transition-colors">#{tag}</span>
                  <span className="text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{120 - (i * 20)} posts</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-gradient-to-br from-plum-50 to-white rounded-2xl border border-plum-100 shadow-sm p-6">
            <h3 className="font-bold text-plum-950 mb-2">Community Guidelines</h3>
            <p className="text-sm text-plum-900/80 mb-4">Foster a supportive environment. Remind your students to be kind and respectful.</p>
            <button className="text-sm font-semibold text-plum-800 hover:text-plum-900 transition-colors">Edit Guidelines &rarr;</button>
          </div>
        </div>

      </div>
    </div>
  )
}
