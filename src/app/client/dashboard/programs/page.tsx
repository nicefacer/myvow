import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { ProgramsHub } from '@/components/programs/ProgramsHub'

export const metadata: Metadata = { title: 'Programs · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientProgramsPage() {
  await requireUser('/auth/c/login')
  return <ProgramsHub />
}
