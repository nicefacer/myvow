'use client'

import { useState } from 'react'
import { HeartHandshake, Link as LinkIcon, Send, Copy, CheckCircle2 } from 'lucide-react'

export default function CoupleLinkPage() {
  const [email, setEmail] = useState('')
  const [invited, setInvited] = useState(false)
  const [copied, setCopied] = useState(false)
  // The server's own wording when nothing was sent. This page used to show
  // "Invitation Sent!" whatever happened, including when the request failed.
  const [inviteError, setInviteError] = useState<string | null>(null)
  
  const inviteLink = "https://app.healinghomes.global/invite/cpl_8f92js9"

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    
    setInviteError(null)
    try {
      const res = await fetch('/api/coach/couples/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      })
      if (!res.ok) {
        const payload = await res.json().catch(() => null)
        setInviteError(payload?.error ?? 'The invitation was not sent. Please try again.')
        return
      }
      setInvited(true)
    } catch (error) {
      console.error('Failed to send invite', error)
      setInviteError('The invitation was not sent. Please try again.')
    }
  }

  function handleCopy() {
    navigator.clipboard.writeText(inviteLink)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="max-w-3xl mx-auto py-8 px-4">
      <div className="bg-white rounded-3xl p-8 shadow-sm border border-mv-plum/10">
        <div className="text-center mb-8">
          <HeartHandshake className="mx-auto h-16 w-16 text-mv-rose-ink mb-4" />
          <h1 className="text-3xl font-serif font-bold text-mv-plum mb-2">Link Your Spouse</h1>
          <p className="text-mv-ink/70">
            Invite your spouse to join your Couples Mode subscription. 
            They will receive full access and you will both unlock joint challenges and shared progress.
          </p>
        </div>

        {invited ? (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-6 text-center">
            <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-4" />
            <h3 className="text-xl font-bold text-green-800 mb-2">Invitation Sent!</h3>
            <p className="text-green-700">
              We&rsquo;ve emailed an invitation to <strong>{email}</strong>. 
              Once they accept the privacy obligations and sign up, your accounts will be linked.
            </p>
            <button 
              onClick={() => setInvited(false)}
              className="mt-6 text-sm text-green-700 font-bold hover:underline"
            >
              Send another invite
            </button>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-8">
            {/* Email Invite */}
            <div className="bg-mv-mist-soft rounded-2xl p-6 border border-mv-plum/5">
              <h3 className="font-bold text-mv-plum mb-4 flex items-center gap-2">
                <Send className="w-5 h-5 text-mv-rose-ink" /> Send Email Invite
              </h3>
              <form onSubmit={handleInvite}>
                <label className="block mb-4">
                  <span className="block text-sm font-bold text-mv-ink/80 mb-2">Spouse&rsquo;s Email Address</span>
                  <input 
                    type="email" 
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border-mv-plum/20 focus:border-mv-rose focus:ring-mv-rose"
                    placeholder="spouse@example.com"
                  />
                </label>
                {inviteError && (
                  <p role="alert" className="mb-4 text-sm text-red-600">{inviteError}</p>
                )}
                <button 
                  type="submit"
                  className="w-full bg-mv-plum text-mv-mist py-3 rounded-xl font-bold hover:bg-mv-plum/90 transition-colors"
                >
                  Send Invitation
                </button>
              </form>
            </div>

            {/* Direct Link */}
            <div className="bg-mv-mist-soft rounded-2xl p-6 border border-mv-plum/5">
              <h3 className="font-bold text-mv-plum mb-4 flex items-center gap-2">
                <LinkIcon className="w-5 h-5 text-mv-rose-ink" /> Share Direct Link
              </h3>
              <p className="text-sm text-mv-ink/70 mb-4">
                Alternatively, you can copy this unique invitation link and send it directly via WhatsApp or iMessage.
              </p>
              
              <div className="relative">
                <input aria-label="Invitation link" 
                  type="text" 
                  readOnly
                  value={inviteLink}
                  className="w-full bg-white rounded-xl border-mv-plum/20 pr-12 text-sm text-mv-ink/65"
                />
                <button 
                  onClick={handleCopy}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 hover:bg-mv-mist rounded-lg transition-colors"
                  title="Copy Link"
                >
                  {copied ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <Copy className="w-5 h-5 text-mv-rose-ink" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
