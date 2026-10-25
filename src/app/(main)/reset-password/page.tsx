'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { CheckCircle2, Loader2, ShieldAlert } from 'lucide-react'

function ResetPasswordForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get('token') ?? ''

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(data.error ?? 'We could not reset your password.')
        setLoading(false)
        return
      }

      setDone(true)
    } catch {
      setError('Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  if (!token) {
    return (
      <Card className="w-full max-w-md border-mv-plum/10 text-center">
        <CardHeader>
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-mv-mist flex items-center justify-center">
            <ShieldAlert className="w-7 h-7 text-mv-plum" />
          </div>
          <CardTitle className="text-mv-plum">No reset token</CardTitle>
          <CardDescription>
            This page needs the link from your reset email. Request a new one to continue.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]">
            <Link href="/forgot-password">Request a reset link</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (done) {
    return (
      <Card className="w-full max-w-md border-mv-plum/10 text-center">
        <CardHeader>
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-leaf-50 flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7 text-mv-leaf" />
          </div>
          <CardTitle className="text-mv-plum">Password updated</CardTitle>
          <CardDescription>
            You can sign in with your new password now. We will still email you a
            verification code as the second layer.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            onClick={() => router.push('/auth/c/login')}
            className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
          >
            Sign in
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md border-mv-plum/10">
      <CardHeader className="text-center">
        <div className="flex items-center justify-center gap-2 mb-2">
          <span className="font-serif text-xl font-bold text-mv-plum">MyVow</span>
        </div>
        <CardTitle className="text-mv-plum">Choose a new password</CardTitle>
        <CardDescription>This link can only be used once.</CardDescription>
      </CardHeader>

      <CardContent>
        {error && (
          <div className="p-3 mb-4 text-sm text-red-700 bg-red-50 rounded-xl border border-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <p className="text-xs text-mv-ink/45">At least 8 characters.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm">Confirm new password</Label>
            <Input
              id="confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>

          <Button
            type="submit"
            className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
            disabled={loading}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Update password
          </Button>
        </form>
      </CardContent>

      <CardFooter className="justify-center">
        <Link
          href="/auth/c/login"
          className="text-sm text-mv-ink/50 hover:text-mv-plum transition"
        >
          Back to sign in
        </Link>
      </CardFooter>
    </Card>
  )
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center mv-gradient-mist p-4">
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </div>
  )
}
