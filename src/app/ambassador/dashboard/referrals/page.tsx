import React from 'react'

export default function ReferralsPage() {
  return (
    <div className="p-8 bg-white rounded-3xl shadow-sm border border-slate-200 min-h-[500px] flex flex-col items-center justify-center text-center">
      <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mb-6">
        <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400">
          <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
          <polyline points="14 2 14 8 20 8"/>
        </svg>
      </div>
      <h1 className="text-3xl font-bold text-slate-800 mb-3">Referrals</h1>
      <p className="text-slate-500 max-w-md mx-auto">This section is currently under development. Please check back later as we continue to roll out new features!</p>
    </div>
  )
}
