import type { ProductType, DeliveryMethod, PackageTier } from '@/lib/coach-products/enums'

/** One editable package row in the wizard. Prices are entered in dollars and
 *  converted to cents at the API boundary. */
export interface PackageDraft {
  tier: PackageTier
  name: string
  description: string
  priceDollars: string
  sessionLengthMinutes: string
  sessionCount: string
  deliveryDays: string
  emailSupport: boolean
  resources: string[]
  originalPriceDollars: string
  discountPercent: string
  discountEndsAt: string
  couponCode: string
}

export interface ExtraDraft {
  title: string
  priceDollars: string
}

export interface FaqDraft {
  question: string
  answer: string
}

export interface MediaItem {
  id: string
  mediaObjectId: string
  kind: 'IMAGE' | 'VIDEO' | 'PDF' | 'AUDIO'
  caption: string | null
  sortOrder: number
}

/** The whole wizard's working state. */
export interface ProductDraft {
  id: string | null
  productType: ProductType
  title: string
  tagline: string
  category: string
  subcategory: string
  language: string
  deliveryMethods: DeliveryMethod[]
  description: string
  benefits: string[]
  packages: PackageDraft[]
  extras: ExtraDraft[]
  faqs: FaqDraft[]
  media: MediaItem[]
  heroMediaId: string | null
  bookingRequired: boolean
  timezone: string
  workingDays: string[]
  hoursStart: string
  hoursEnd: string
  metaTitle: string
  metaDescription: string
  visibility: 'DRAFT' | 'PUBLISHED' | 'PRIVATE'
}
