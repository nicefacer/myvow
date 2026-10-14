import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { TestimonialsWall } from '@/components/testimonials/TestimonialsWall'
import { GoLiveTestimonial } from '@/components/testimonials/GoLiveTestimonial'

export const metadata: Metadata = { title: 'Testimonials · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientTestimonialsPage() {
  await requireUser('/auth/c/login')
  return (
    <div className="space-y-6">
      <GoLiveTestimonial />
      <TestimonialsWall />
    </div>
  )
}
