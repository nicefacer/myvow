'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'

/**
 * Danger zone: permanent account deletion.
 *
 * Mounted on every role's settings page. Deletion requires typing DELETE, and
 * the server enforces the same confirmation independently.
 */
export function DeleteAccountCard({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const canDelete = confirmText.trim().toUpperCase() === 'DELETE'

  const handleDelete = async () => {
    if (!canDelete) return
    setLoading(true)
    setError('')

    try {
      const res = await fetch('/api/account/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE' }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(data.error ?? 'We could not delete your account. Please contact support.')
        setLoading(false)
        return
      }

      // Session is meaningless now — end it and return to the public site.
      await signOut({ callbackUrl: '/' })
    } catch {
      setError('Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  return (
    <div
      className={
        className ??
        'rounded-2xl border border-red-200 bg-red-50/60 p-6 sm:p-7'
      }
    >
      <div className="flex items-start gap-3 mb-4">
        <span className="w-10 h-10 shrink-0 rounded-xl bg-red-100 flex items-center justify-center">
          <AlertTriangle className="w-5 h-5 text-red-600" />
        </span>
        <div>
          <h3 className="font-bold text-red-900">Delete account</h3>
          <p className="text-sm text-red-800/80 leading-relaxed mt-1">
            This permanently removes your journal entries, community posts, ChatRestore history,
            subscription records and sign-in verification records. Records the ministry is required to keep — such as
            past orders — are retained with your personal details stripped out. This cannot be
            undone.
          </p>
        </div>
      </div>

      {error && (
        <p className="text-sm text-red-700 bg-white border border-red-200 rounded-xl px-4 py-3 mb-4">
          {error}
        </p>
      )}

      {!open ? (
        <Button
          type="button"
          variant="destructive"
          onClick={() => setOpen(true)}
          className="bg-red-600 hover:bg-red-700 text-white min-h-[44px]"
        >
          <Trash2 className="w-4 h-4 mr-2" />
          Delete my account
        </Button>
      ) : (
        <div className="space-y-3 bg-white rounded-xl border border-red-200 p-4">
          <Label htmlFor="confirm-delete" className="text-red-900">
            Type <span className="font-mono font-bold">DELETE</span> to confirm
          </Label>
          <Input
            id="confirm-delete"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="DELETE"
            autoComplete="off"
            className="border-red-200 focus-visible:ring-red-400"
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={!canDelete || loading}
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700 text-white min-h-[44px] flex-1"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Deleting…
                </>
              ) : (
                'Permanently delete'
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => {
                setOpen(false)
                setConfirmText('')
                setError('')
              }}
              className="min-h-[44px]"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
