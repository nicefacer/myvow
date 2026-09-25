import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { getIdentity } from '@/lib/identity'
import { ContactAddressForm } from '@/components/account/ContactAddressForm'

export const metadata = { title: 'Contact address | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * Where a member adds or updates their contact address.
 *
 * The middleware gate sends anyone without an address on file here. It is also
 * the profile page for editing it later. Exempt from the gate itself (see
 * middleware) so a member can actually reach it.
 */
export default async function ContactAddressPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>
}) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) redirect('/auth/c/login?callbackUrl=/account/contact-address')

  const { callbackUrl } = await searchParams
  const identity = await getIdentity(userId)

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="font-serif text-2xl text-slate-900">Your contact address</h1>
      <p className="mt-2 text-sm text-slate-600">
        We keep a physical address where you can be reached. It is stored encrypted, kept apart
        from your activity, and shown to no one without an accountable, recorded reason.
      </p>
      <div className="mt-6">
        <ContactAddressForm
          initial={identity?.address ?? null}
          initialPhone={identity?.phone ?? null}
          callbackUrl={callbackUrl || '/'}
        />
      </div>
    </div>
  )
}
