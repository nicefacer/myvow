'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Globe, Megaphone } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PromoteListingPanel } from '@/components/promotions/PromoteListingPanel'

type Listing = {
  id: string
  title: string
  description: string
  category: string | null
  website: string | null
  boostedUntil: string | null
}

/**
 * Programs, shared by all three role dashboards: browse the member-submitted
 * program directory (ProgramListing -- distinct from the NGO-internal
 * Program model) and "Promote my program" via the same
 * PromoteListingPanel/PromotionRequest spine Events uses.
 */
export function ProgramsHub() {
  const [tab, setTab] = useState('browse')
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/programs?limit=20')
      const data = await res.json()
      setListings(data.listings ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Programs</h1>
        <p className="text-slate-500 mt-1">Ministries and outreach our community runs -- or promote your own.</p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="browse">Browse</TabsTrigger>
          <TabsTrigger value="promote"><Megaphone className="w-3.5 h-3.5 mr-1 inline" />Promote my program</TabsTrigger>
        </TabsList>

        <TabsContent value="browse">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
            </div>
          ) : listings.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No programs listed yet.</p>
          ) : (
            <div className="grid gap-4 mt-4">
              {listings.map((listing) => (
                <Card key={listing.id}>
                  <CardContent className="p-6 space-y-2">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900">{listing.title}</p>
                      {listing.boostedUntil && new Date(listing.boostedUntil) > new Date() && (
                        <Badge variant="warning">Featured</Badge>
                      )}
                      {listing.category && <Badge variant="outline">{listing.category}</Badge>}
                    </div>
                    <p className="text-sm text-slate-600">{listing.description}</p>
                    {listing.website && (
                      <a
                        href={listing.website}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm text-plum-700 hover:underline inline-flex items-center gap-1"
                      >
                        <Globe className="w-3.5 h-3.5" /> {listing.website}
                      </a>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="promote">
          <PromoteListingPanel entityType="PROGRAM" />
        </TabsContent>
      </Tabs>
    </div>
  )
}
