'use client'

import { Map, CheckCircle2, PlayCircle, Lock, Flame, Star, Shield } from 'lucide-react'
import Link from 'next/link'

const JOURNEY_STAGES = [
  {
    stage: 1,
    title: 'Pre-Crisis (Disconnection)',
    modules: [
      { id: '101', title: 'The Covenant Core', completed: true },
      { id: '102', title: 'Finding the Spark', completed: true },
      { id: '103', title: 'Communication Traps', completed: true },
    ]
  },
  {
    stage: 2,
    title: 'Crisis Mode',
    modules: [
      { id: '201', title: 'Emotional First Aid', completed: true },
      { id: '202', title: 'The Forgiveness Challenge', current: true },
      { id: '203', title: 'Rebuilding Trust (Part 1)', locked: true },
      { id: '204', title: 'Setting Boundaries', locked: true },
    ]
  },
  {
    stage: 3,
    title: 'Healing & Restoration',
    modules: [
      { id: '301', title: 'Intimacy Restored', locked: true },
      { id: '302', title: 'Financial Unity', locked: true },
    ]
  }
]

export default function JourneyMapPage() {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F8FAFC] pb-24">
      {/* Sticky Header with Stats */}
      <div className="sticky top-16 z-40 bg-white/80 backdrop-blur-md border-b border-mv-plum/10 px-4 py-3 flex justify-center shadow-sm">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-1.5 text-orange-600 font-bold">
            <Flame className="w-5 h-5 fill-current" /> 14
          </div>
          <div className="flex items-center gap-1.5 text-blue-600 font-bold">
            <Star className="w-5 h-5 fill-current" /> 1250 XP
          </div>
          <div className="flex items-center gap-1.5 text-emerald-600 font-bold text-xs uppercase tracking-wider">
            <Shield className="w-4 h-4" /> Healing
          </div>
        </div>
      </div>

      <div className="max-w-xl mx-auto pt-12 px-4">
        
        {JOURNEY_STAGES.map((stage, sIdx) => (
          <div key={stage.stage} className="mb-16 relative">
            
            {/* Stage Header */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-200 mb-8 flex items-center justify-between sticky top-32 z-30">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-1">Stage {stage.stage}</p>
                <h2 className="text-xl font-bold text-slate-800">{stage.title}</h2>
              </div>
              <Map className={`w-8 h-8 ${stage.stage === 2 ? 'text-blue-500' : 'text-slate-300'}`} />
            </div>

            {/* Modules Path */}
            <div className="space-y-12 py-4 relative">
              {stage.modules.map((mod, mIdx) => {
                // Determine zig-zag layout
                const isLeft = mIdx % 2 === 0
                const alignClass = isLeft ? 'pr-24' : 'pl-24'
                const buttonColor = mod.completed 
                  ? 'bg-blue-500 hover:bg-blue-600 text-white shadow-blue-500/30' 
                  : mod.current 
                    ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-emerald-500/40 animate-pulse-soft ring-4 ring-emerald-500/20' 
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'

                return (
                  <div key={mod.id} className="relative flex justify-center">
                    
                    {/* Path SVG Connector (simplified) */}
                    {mIdx !== stage.modules.length - 1 && (
                      <div className="absolute top-12 bottom-[-48px] left-1/2 -translate-x-1/2 w-4 border-l-4 border-dashed border-slate-300 -z-10"></div>
                    )}

                    <div className={`relative flex flex-col items-center group w-full max-w-[200px] ${isLeft ? 'mr-auto ml-[10%]' : 'ml-auto mr-[10%]'}`}>
                      
                      {/* Floating Label */}
                      <div className={`absolute -top-8 whitespace-nowrap px-3 py-1 bg-white border border-slate-200 rounded-xl text-xs font-bold shadow-sm transition-all duration-300 opacity-0 -translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 ${mod.current ? 'text-emerald-600' : 'text-slate-600'}`}>
                        {mod.title}
                      </div>

                      {mod.locked ? (
                        <div className={`w-20 h-20 rounded-full flex items-center justify-center border-b-[6px] border-black/10 transition-transform ${buttonColor}`}>
                          <Lock className="w-8 h-8" />
                        </div>
                      ) : (
                        <Link href={`/coach/journey/${mod.id}`} className={`w-20 h-20 rounded-full flex items-center justify-center shadow-xl border-b-[6px] border-black/20 hover:-translate-y-1 active:translate-y-1 active:border-b-0 transition-all ${buttonColor}`}>
                          {mod.completed ? <CheckCircle2 className="w-10 h-10" /> : <PlayCircle className="w-10 h-10 fill-white/20" />}
                        </Link>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

          </div>
        ))}

      </div>
    </div>
  )
}
