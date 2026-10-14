import { WalletAdjustForm } from '@/components/admin/WalletAdjustForm'

export const metadata = { title: 'Wallets | MyVow Admin' }
export const dynamic = 'force-dynamic'

/**
 * User fiat wallets (owner decision 2026-10-14). Every user's earnings land
 * in their wallet; they pay from it inside MyVow and withdraw it to their
 * connected bank. Here an admin debits money a user owes MyVow, or credits a
 * correction. A crypto wallet is planned and not built yet.
 */
export default function AdminWalletsPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="font-serif text-2xl">Wallets</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          Find a user&rsquo;s fiat wallet by email. A debit takes money the user owes MyVow and is applied in full, even
          when it takes the wallet below zero; the user&rsquo;s next earnings repay it before anything can be withdrawn.
          A credit corrects an error in the user&rsquo;s favour. Every adjustment records your reason and your account,
          and the user is notified. Nothing in the wallet is ever edited or deleted.
        </p>
      </div>
      <WalletAdjustForm />
    </div>
  )
}
