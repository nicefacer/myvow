'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Plus, Link as LinkIcon, ShoppingBag, LayoutTemplate } from 'lucide-react'

export default function AffiliateIntegrationAdmin() {
  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold font-serif text-gray-900">Affiliate Integrations</h1>
          <p className="text-gray-500 mt-1">Manage affiliate links and widgets to display on the Shop page.</p>
        </div>
        <Button className="gap-2">
          <Plus className="w-4 h-4" />
          Add Affiliate Product
        </Button>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Add New Affiliate Link / Widget</CardTitle>
              <CardDescription>Integrate external products and earn 5%–12% commission per transaction.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>Product Name</Label>
                <Input aria-label="Product name" placeholder="e.g. Christian Family Budgeting Software" />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Affiliate URL / Tracking Link</Label>
                  <div className="relative">
                    <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                    <Input aria-label="Affiliate link URL" className="pl-9" placeholder="https://..." />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Commission Rate (%)</Label>
                  <Input aria-label="Commission percentage" type="number" placeholder="e.g. 10" />
                </div>
              </div>
              <div className="space-y-2">
                <Label id="integration-type-label">Integration Type</Label>
                <Select defaultValue="standard">
                  <SelectTrigger aria-labelledby="integration-type-label">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="standard">Standard Shop Card</SelectItem>
                    <SelectItem value="widget">Embedded HTML Widget</SelectItem>
                    <SelectItem value="api">Programmatic API Matching (Post-Session)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>HTML Snippet / Description</Label>
                <Textarea aria-label="Widget code or product description" placeholder="Paste widget code or product description here..." className="h-32" />
              </div>
              <Button>Save Integration</Button>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Active Integrations</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Dummy List */}
              <div className="flex items-center gap-4 p-3 border rounded-lg bg-gray-50">
                <div className="w-10 h-10 bg-blue-100 text-blue-600 rounded flex items-center justify-center">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <p className="font-medium text-sm">Bible Gateway Books</p>
                  <p className="text-xs text-gray-500">API Matching • 8% Comm.</p>
                </div>
              </div>
              <div className="flex items-center gap-4 p-3 border rounded-lg bg-gray-50">
                <div className="w-10 h-10 bg-rose-100 text-rose-600 rounded flex items-center justify-center">
                  <LayoutTemplate className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <p className="font-medium text-sm">FaithFi Budgeting Widget</p>
                  <p className="text-xs text-gray-500">Embedded • 12% Comm.</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
