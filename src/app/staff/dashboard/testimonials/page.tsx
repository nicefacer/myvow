import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { TestimonialsWall } from '@/components/testimonials/TestimonialsWall'

export const metadata: Metadata = { title: 'Testimonials · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffTestimonialsPage() {
  const user = await requireUser('/auth/s/login')
  const isStaff = ['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)
  return <TestimonialsWall isStaff={isStaff} />
}
