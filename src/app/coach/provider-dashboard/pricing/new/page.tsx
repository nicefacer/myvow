'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import ProductWizard, { emptyDraft } from '@/components/coach/product-wizard/ProductWizard'

export default function NewProductPage() {
  return (
    <div className="p-6">
      <Link
        href="/coach/provider-dashboard/pricing"
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> Back to My Services
      </Link>
      <h1 className="font-serif text-2xl mb-6">New product</h1>
      <ProductWizard initial={emptyDraft()} />
    </div>
  )
}
