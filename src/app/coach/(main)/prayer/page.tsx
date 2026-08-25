import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { PrismaClient } from '@prisma/client'
import { redirect } from 'next/navigation'
import { BookOpen, Calendar, Clock, Plus, Filter, Heart } from 'lucide-react'
import { Button } from '@/components/ui/button'

const prisma = new PrismaClient()

export default async function PrayerCompanionPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email || !(session.user as any).id) {
    redirect('/auth/o/login')
  }

  const prayers = await prisma.prayerLog.findMany({
    where: { userId: (session.user as any).id },
    orderBy: { createdAt: 'desc' }
  })

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-serif font-bold text-slate-900 flex items-center gap-3">
              <Heart className="w-8 h-8 text-rose-500" />
              Prayer Companion
            </h1>
            <p className="text-slate-500 mt-1">A private space for your prayers, petitions, and testimonies.</p>
          </div>
          <Button className="bg-rose-600 hover:bg-rose-700 font-bold shadow-sm">
            <Plus className="w-4 h-4 mr-2" />
            New Prayer Request
          </Button>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2">
          <Button variant="secondary" className="bg-white border text-slate-800 shadow-sm rounded-full">All Prayers</Button>
          <Button variant="ghost" className="text-slate-600 rounded-full">Active</Button>
          <Button variant="ghost" className="text-slate-600 rounded-full">Answered</Button>
          <Button variant="ghost" className="text-slate-600 rounded-full">Archived</Button>
        </div>

        {/* Prayer List */}
        <div className="space-y-4">
          {prayers.length === 0 ? (
            <div className="text-center bg-white p-12 rounded-3xl border border-slate-100 shadow-sm">
              <BookOpen className="w-12 h-12 text-slate-300 mx-auto mb-4" />
              <h3 className="text-lg font-bold text-slate-700">No prayers recorded yet</h3>
              <p className="text-slate-500 mb-6">Start by logging your first prayer request or petition.</p>
              <Button className="bg-slate-900">Start Writing</Button>
            </div>
          ) : (
            prayers.map((prayer) => (
              <div key={prayer.id} className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 transition-all hover:shadow-md cursor-pointer">
                <div className="flex justify-between items-start mb-4">
                  <h3 className="text-xl font-bold text-slate-900">{prayer.title}</h3>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800">
                    Active
                  </span>
                </div>
                
                <p className="text-slate-600 mb-6 italic border-l-2 border-rose-200 pl-4 py-1">
                  "{prayer.prayerRequest}"
                </p>

                {prayer.scripture && (
                  <div className="bg-slate-50 rounded-xl p-4 mb-4 text-sm text-slate-700 font-medium">
                    <span className="text-plum-800 font-bold mr-2">Scripture:</span>
                    {prayer.scripture}
                  </div>
                )}

                <div className="flex items-center justify-between text-xs text-slate-400 mt-6 pt-4 border-t border-slate-100">
                  <div className="flex items-center gap-4">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-4 h-4" />
                      {new Date(prayer.createdAt).toLocaleDateString()}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-4 h-4" />
                      {new Date(prayer.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <Button variant="ghost" size="sm" className="text-plum-800 hover:text-plum-900 hover:bg-plum-50">
                    View Journal / Update Status
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
