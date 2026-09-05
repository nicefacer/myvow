'use client'

import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { User, Settings, Bell, Shield, ShoppingBag, Sparkles, Calendar } from 'lucide-react'
import Link from 'next/link'

export default function AccountPage() {
  const { data: session } = useSession()

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="text-center max-w-md">
          <CardContent className="pt-10 pb-8 space-y-4">
            <User className="h-12 w-12 mx-auto text-gray-400" />
            <h2 className="text-xl font-bold">My Account</h2>
            <p className="text-gray-500">Sign in to manage your account.</p>
            <Link href="/auth/c/login"><Button>Sign In</Button></Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  const user = session.user as any

  return (
    <div className="min-h-screen bg-gray-50">
      <section className="bg-white border-b py-8">
        <div className="container mx-auto px-4 flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-rose-100 flex items-center justify-center">
            <User className="h-8 w-8 text-plum-800" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">{user.name}</h1>
            <p className="text-gray-500">{user.email}</p>
            <Badge variant="outline" className="mt-1">{user.role ?? 'Member'}</Badge>
          </div>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8 max-w-4xl">
        <Tabs defaultValue="profile">
          <TabsList className="mb-6 flex-wrap h-auto">
            <TabsTrigger value="profile" className="gap-2"><User className="h-4 w-4" />Profile</TabsTrigger>
            <TabsTrigger value="orders" className="gap-2"><ShoppingBag className="h-4 w-4" />Orders</TabsTrigger>
            <TabsTrigger value="giving" className="gap-2"><Sparkles className="h-4 w-4" />Subscription</TabsTrigger>
            <TabsTrigger value="events" className="gap-2"><Calendar className="h-4 w-4" />Events</TabsTrigger>
            <TabsTrigger value="privacy" className="gap-2"><Shield className="h-4 w-4" />Data & Privacy</TabsTrigger>
          </TabsList>

          <TabsContent value="profile">
            <Card>
              <CardHeader><CardTitle>Profile Settings</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div><Label>First Name</Label><Input defaultValue={user.name?.split(' ')[0]} /></div>
                  <div><Label>Last Name</Label><Input defaultValue={user.name?.split(' ').slice(1).join(' ')} /></div>
                </div>
                <div><Label>Email</Label><Input value={user.email ?? ''} disabled /></div>
                <Button>Save Changes</Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="orders">
            <Card>
              <CardHeader><CardTitle>Order History</CardTitle></CardHeader>
              <CardContent>
                <p className="text-gray-500 text-center py-8">Your order history will appear here.</p>
                <div className="text-center"><Link href="/shop"><Button variant="outline">Browse Shop</Button></Link></div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="giving">
            <Card>
              <CardHeader><CardTitle>ChatRestore Subscription</CardTitle></CardHeader>
              <CardContent>
                <p className="text-gray-500 text-center py-8">Your plan and billing history will appear here.</p>
                <div className="text-center"><Link href="/chatrestore"><Button variant="outline">View Plans</Button></Link></div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="events">
            <Card>
              <CardHeader><CardTitle>Registered Events</CardTitle></CardHeader>
              <CardContent>
                <p className="text-gray-500 text-center py-8">Events you&apos;ve registered for will appear here.</p>
                <div className="text-center"><Link href="/events"><Button variant="outline">Browse Events</Button></Link></div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="privacy">
            <Card className="border-rose-100">
              <CardHeader>
                <CardTitle className="text-slate-800">Data & Privacy</CardTitle>
                <p className="text-sm text-slate-500">Manage your data in accordance with GDPR and CCPA.</p>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-sm font-medium text-slate-800 mb-2">Export Data</h3>
                  <p className="text-sm text-slate-500 mb-4">Download a copy of all your personal data, chat history, and assessments.</p>
                  <Button variant="outline" onClick={() => window.location.href = '/api/account/export'}>
                    Export Data (JSON)
                  </Button>
                </div>
                <div className="pt-4 border-t border-slate-100">
                  <h3 className="text-sm font-medium text-rose-600 mb-2">Danger Zone</h3>
                  <p className="text-sm text-slate-500 mb-4">Permanently delete your account and all associated data. This action cannot be undone.</p>
                  <Button variant="destructive" onClick={async () => {
                    if (confirm('Are you absolutely sure you want to permanently delete your account? This will erase all data and active subscriptions.')) {
                      try {
                        const res = await fetch('/api/account/delete', { method: 'DELETE' })
                        if (res.ok) {
                          alert('Account deleted successfully.')
                          window.location.href = '/'
                        } else {
                          alert('Failed to delete account.')
                        }
                      } catch (e) {
                        alert('Error deleting account.')
                      }
                    }
                  }}>
                    Delete Account
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
