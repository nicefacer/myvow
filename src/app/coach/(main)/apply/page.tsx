'use client'

import { useState } from 'react'
import { ArrowRight, CheckCircle2, UploadCloud } from 'lucide-react'
import Link from 'next/link'

export default function CoachApplicationPage() {
  const [isSubmitted, setIsSubmitted] = useState(false)

  if (isSubmitted) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white max-w-md w-full rounded-2xl shadow-xl p-8 text-center space-y-6">
          <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">Application Received!</h2>
          <p className="text-slate-600">
            Thank you for applying to join our Movement. Our team will review your credentials and get back to you within 2-3 business days.
          </p>
          <Link href="/coach/meet-your-coach" className="inline-block w-full py-3 bg-plum-800 text-white rounded-xl font-semibold hover:bg-plum-900 transition-colors">
            Return to Directory
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 py-20 px-4">
      <div className="max-w-3xl mx-auto space-y-8">
        
        <div className="text-center space-y-4">
          <h1 className="text-4xl font-bold tracking-tight text-slate-900">Apply as a Coach</h1>
          <p className="text-lg text-slate-600 max-w-xl mx-auto">
            Join our Movement and help couples build stronger, healthier marriages. Please provide your professional details below.
          </p>
        </div>

        <form 
          onSubmit={(e) => { e.preventDefault(); setIsSubmitted(true); }}
          className="bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden"
        >
          {/* Form Header */}
          <div className="bg-plum-950 p-8 text-white">
            <h2 className="text-xl font-semibold">Professional Profile</h2>
            <p className="text-plum-200 text-sm mt-1">This information will be used to verify your credentials.</p>
          </div>

          <div className="p-8 space-y-8">
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">First Name</label>
                <input required type="text" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-plum-600 outline-none transition-all" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Last Name</label>
                <input required type="text" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-plum-600 outline-none transition-all" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Email Address</label>
                <input required type="email" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-plum-600 outline-none transition-all" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Phone Number</label>
                <input required type="tel" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-plum-600 outline-none transition-all" />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Professional Title</label>
              <input required type="text" placeholder="e.g. Licensed Marriage Therapist" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-plum-600 outline-none transition-all" />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Primary Specialties (Comma separated)</label>
              <input required type="text" placeholder="Communication, Infidelity, Intimacy" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-plum-600 outline-none transition-all" />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Why do you want to join this Movement?</label>
              <textarea required rows={4} className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-plum-600 outline-none transition-all resize-none"></textarea>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Upload Credentials / Licenses</label>
              <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 flex flex-col items-center justify-center text-slate-500 hover:bg-slate-50 hover:border-plum-300 transition-colors cursor-pointer">
                <UploadCloud className="w-8 h-8 mb-2" />
                <p className="text-sm font-medium text-slate-900">Click to upload documents</p>
                <p className="text-xs">PDF, PNG, JPG up to 10MB</p>
              </div>
            </div>

          </div>

          <div className="bg-slate-50 p-8 border-t border-slate-200 flex items-center justify-between">
            <p className="text-sm text-slate-500 max-w-md">
              By submitting this application, you agree to our Platform Terms & Conditions and the 12.97% platform fee.
            </p>
            <button type="submit" className="flex items-center gap-2 bg-plum-800 hover:bg-plum-900 text-white px-8 py-3 rounded-xl font-bold transition-transform active:scale-95 shadow-sm">
              Submit Application <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>

      </div>
    </div>
  )
}
