'use client'

import React from 'react'
import { useRouter, usePathname } from 'next/navigation'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ChevronDown, User, Star, Shield } from 'lucide-react'

export function RoleSwitcher() {
  const router = useRouter()
  const pathname = usePathname()

  let currentRole = 'Client Portal'
  let CurrentIcon = User
  let themeColor = 'emerald'

  if (pathname.startsWith('/admin')) {
    currentRole = 'Staff Portal'
    CurrentIcon = Shield
    themeColor = 'rose'
  } else if (pathname.startsWith('/ambassador')) {
    currentRole = 'Ambassador Portal'
    CurrentIcon = Star
    themeColor = 'amber'
  }

  return (
    <div className="w-full">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="w-full flex items-center justify-between p-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl transition-colors border border-slate-700 focus:outline-none">
            <div className="flex items-center gap-3">
              <div className={`w-8 h-8 rounded-lg bg-${themeColor}-500/20 text-${themeColor}-400 flex items-center justify-center`}>
                <CurrentIcon className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-sm font-bold leading-tight">{currentRole}</div>
                <div className="text-xs text-slate-400">Switch view</div>
              </div>
            </div>
            <ChevronDown className="w-4 h-4 text-slate-400" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[calc(100%-3rem)] min-w-[200px] mt-2 bg-slate-800 border-slate-700 text-slate-200 p-2 rounded-xl shadow-xl">
          <DropdownMenuItem 
            className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-700 cursor-pointer focus:bg-slate-700 focus:text-white"
            onClick={() => router.push('/client/dashboard')}
          >
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <User className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold">Client Portal</div>
              <div className="text-xs text-slate-400">Manage your account</div>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem 
            className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-700 cursor-pointer focus:bg-slate-700 focus:text-white"
            onClick={() => router.push('/ambassador/dashboard')}
          >
            <div className="w-8 h-8 rounded-lg bg-rose-400/20 text-rose-400 flex items-center justify-center">
              <Star className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold">Ambassador Portal</div>
              <div className="text-xs text-slate-400">Referrals & outreach</div>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem 
            className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-700 cursor-pointer focus:bg-slate-700 focus:text-white"
            onClick={() => router.push('/admin')}
          >
            <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold">Staff Portal</div>
              <div className="text-xs text-slate-400">Admin dashboard</div>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
