'use client'

import { useState, useEffect } from 'react'
import { PartyPopper, Gift, CheckCircle, ArrowRight } from 'lucide-react'
import Confetti from 'react-confetti'

interface RoleCelebrationModalProps {
  role: 'Coach' | 'Ambassador'
  onClose: () => void
}

export function RoleCelebrationModal({ role, onClose }: RoleCelebrationModalProps) {
  const [step, setStep] = useState<1 | 2>(1)
  const [address, setAddress] = useState('')
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    // Logic to save shipping address to AwardLog goes here
    setStep(2)
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm">
      {step === 1 && mounted && (
        <Confetti 
          width={window.innerWidth} 
          height={window.innerHeight} 
          recycle={false}
          numberOfPieces={400}
        />
      )}

      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-90 duration-500 relative">
        {step === 1 ? (
          <div className="p-10 text-center">
            <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-rose-100 to-white -z-10"></div>
            
            <div className="w-24 h-24 bg-rose-400 text-white rounded-full flex items-center justify-center mx-auto mb-6 shadow-xl ring-8 ring-rose-50">
              <PartyPopper className="w-12 h-12" />
            </div>
            
            <h2 className="text-3xl font-extrabold text-slate-900 mb-2">Congratulations!</h2>
            <p className="text-lg text-slate-600 mb-8 leading-relaxed">
              You&rsquo;ve officially leveled up and earned the <strong>{role}</strong> status on MyVow! As a token of our appreciation, we want to send you a special physical award.
            </p>

            <form onSubmit={handleSubmit} className="text-left space-y-4">
              <div>
                <label className="text-sm font-semibold text-slate-700">Where should we ship your award?</label>
                <textarea 
                  required
                  placeholder="Full Shipping Address..."
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full mt-2 px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-rose-400 outline-none transition-all resize-none"
                  rows={3}
                ></textarea>
              </div>
              <button type="submit" className="w-full flex items-center justify-center gap-2 py-4 bg-slate-900 text-white font-bold rounded-xl shadow-lg hover:bg-slate-800 transition-colors">
                <Gift className="w-5 h-5" /> Claim My Award
              </button>
            </form>
            
            <button onClick={onClose} className="mt-6 text-sm font-medium text-slate-400 hover:text-slate-600 transition-colors">
              Skip for now
            </button>
          </div>
        ) : (
          <div className="p-12 text-center">
            <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6">
              <CheckCircle className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Award Claimed!</h2>
            <p className="text-slate-600 mb-8">
              We&rsquo;ve saved your address. Your exclusive {role} award is being prepared and will ship soon.
            </p>
            <button onClick={onClose} className="w-full flex items-center justify-center gap-2 py-3 bg-emerald-600 text-white font-bold rounded-xl hover:bg-emerald-700 transition-colors">
              Go to Dashboard <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
