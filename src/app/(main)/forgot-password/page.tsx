'use client'

import { useState } from 'react'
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
import { Mail, Loader2, ArrowLeft } from 'lucide-react'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    // The endpoint always answers the same way, so this never reveals whether
    // an account exists for the address.
    await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    setSent(true)
    setLoading(false)
  }

  return (
    <div className="min-h-screen flex items-center justify-center mv-gradient-mist p-4">
      <Card className="w-full max-w-md border-mv-plum/10">
        <CardHeader className="text-center">
          <div className="flex items-center justify-center gap-2 mb-2">
            <span className="font-serif text-xl font-bold text-mv-plum">MyVow</span>
          </div>
          <CardTitle className="text-mv-plum">
            {sent ? 'Check your inbox' : 'Reset your password'}
          </CardTitle>
          <CardDescription>
            {sent
              ? `If an account exists for ${email}, a reset link is on its way. It expires in one hour.`
              : 'Enter your email and we will send you a link to choose a new password.'}
          </CardDescription>
        </CardHeader>

        {!sent && (
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email address</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-mv-ink/35" />
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>
              <Button
                type="submit"
                className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
                disabled={loading}
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Send reset link
              </Button>
            </form>
          </CardContent>
        )}

        <CardFooter className="justify-center">
          <Link
            href="/auth/c/login"
            className="text-sm text-mv-ink/50 hover:text-mv-plum flex items-center gap-1 transition"
          >
            <ArrowLeft className="w-4 h-4" /> Back to sign in
          </Link>
        </CardFooter>
      </Card>
    </div>
  )
}
