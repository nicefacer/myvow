'use client'

import { Flame, Star, Shield, Trophy } from 'lucide-react'

interface GamificationWidgetProps {
  xp: number
  streak: number
  longestStreak: number
  stage: string
}

export function GamificationWidget({ xp, streak, longestStreak, stage }: GamificationWidgetProps) {
  // Calculate next milestone progress (simple logic for demo)
  const nextMilestone = Math.ceil((xp + 1) / 500) * 500
  const progressPercent = ((xp % 500) / 500) * 100

  return (
    <div className="flex flex-col gap-4 w-full md:w-auto">
      {/* Top Bar Stats */}
      <div className="flex flex-wrap items-center gap-3 bg-white p-2 rounded-2xl shadow-sm border border-slate-100">
        
        {/* Streak */}
        <div className="flex items-center gap-2 px-4 py-2 bg-gradient-to-br from-orange-50 to-red-50 text-orange-600 rounded-xl font-bold border border-orange-100/50 shadow-inner group cursor-default transition-all hover:scale-105 flex-1 md:flex-none justify-center">
          <Flame className="w-5 h-5 fill-orange-500 text-orange-500 animate-pulse" />
          <div className="flex flex-col text-left">
            <span className="text-sm leading-none">{streak} Day Streak</span>
            <span className="text-[10px] text-orange-500/70 font-medium">Best: {longestStreak}</span>
          </div>
        </div>

        <div className="w-px h-8 bg-slate-100 hidden sm:block"></div>
        
        {/* XP */}
        <div className="flex items-center gap-2 px-4 py-2 bg-gradient-to-br from-blue-50 to-plum-50 text-blue-600 rounded-xl font-bold border border-blue-100/50 shadow-inner group cursor-default transition-all hover:scale-105 flex-1 md:flex-none justify-center">
          <Star className="w-5 h-5 fill-blue-500 text-blue-500 group-hover:rotate-180 transition-transform duration-500" />
          <div className="flex flex-col text-left">
            <span className="text-sm leading-none">{xp} XP</span>
            <span className="text-[10px] text-blue-500/70 font-medium">{nextMilestone - xp} to Next Level</span>
          </div>
        </div>

        <div className="w-px h-8 bg-slate-100 hidden sm:block"></div>
        
        {/* Stage Badge */}
        <div className="flex items-center gap-2 px-4 py-2 bg-gradient-to-br from-emerald-50 to-teal-50 text-emerald-600 rounded-xl font-bold border border-emerald-100/50 shadow-inner group cursor-default transition-all hover:scale-105 flex-1 md:flex-none justify-center">
          <Shield className="w-5 h-5 fill-emerald-500 text-emerald-500" />
          <div className="flex flex-col text-left">
            <span className="text-xs uppercase tracking-wider leading-none">Tier</span>
            <span className="text-[11px] text-emerald-600/80">{stage.replace('_', ' ')}</span>
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100 flex flex-col gap-2 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-rose-50 rounded-full blur-2xl -mr-10 -mt-10 pointer-events-none"></div>
        <div className="flex justify-between items-center text-sm font-bold text-slate-700">
          <span className="flex items-center gap-1.5"><Trophy className="w-4 h-4 text-rose-400" /> Current Level Progress</span>
          <span className="text-rose-400">{Math.round(progressPercent)}%</span>
        </div>
        <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden relative">
          <div 
            className="absolute top-0 left-0 h-full bg-gradient-to-r from-rose-400 to-rose-300 rounded-full transition-all duration-1000 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    </div>
  )
}
