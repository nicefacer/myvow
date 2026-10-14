import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { TestimonialsWall } from '@/components/testimonials/TestimonialsWall'

export const metadata: Metadata = { title: 'Testimonials · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorTestimonialsPage() {
  await requireUser('/auth/a/login')
  return <TestimonialsWall />
}
