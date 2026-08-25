import Link from 'next/link'
import { Fingerprint, KeyRound, Mail, ShieldCheck, User as UserIcon } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { DeleteAccountCard } from '@/components/account/DeleteAccountCard'

/**
 * Shared account settings body used by every role dashboard, so profile,
 * security and the delete control stay identical wherever they are shown.
 */
export async function AccountSettings({ userId }: { userId: string }) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      role: true,
      emailVerified: true,
      createdAt: true,
      _count: { select: { passkeys: true } },
    },
  })

  if (!user) return null

  const rows = [
    { icon: UserIcon, label: 'Name', value: `${user.firstName} ${user.lastName}` },
    { icon: Mail, label: 'Email', value: user.email },
    { icon: ShieldCheck, label: 'Role', value: user.role.replace('_', ' ') },
  ]

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Settings</h1>
        <p className="text-slate-500 mt-1">Your profile, security and account controls.</p>
      </div>

      {/* Profile ------------------------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-5">Profile</h2>
        <dl className="divide-y divide-slate-100">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center gap-4 py-3.5">
              <row.icon className="w-4 h-4 text-slate-400 shrink-0" />
              <dt className="text-sm text-slate-500 w-28 shrink-0">{row.label}</dt>
              <dd className="text-sm font-medium text-slate-900 break-all">{row.value}</dd>
            </div>
          ))}
          <div className="flex items-center gap-4 py-3.5">
            <Mail className="w-4 h-4 text-slate-400 shrink-0" />
            <dt className="text-sm text-slate-500 w-28 shrink-0">Email status</dt>
            <dd className="text-sm font-medium">
              {user.emailVerified ? (
                <span className="text-mv-leaf">Verified</span>
              ) : (
                <span className="text-amber-600">
                  Not verified ·{' '}
                  <Link href="/verify-email" className="underline hover:text-mv-plum">
                    resend link
                  </Link>
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* Security ------------------------------------------------------ */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-5">Security</h2>

        <div className="flex items-start gap-4 py-3.5 border-b border-slate-100">
          <Fingerprint className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-slate-900">Passkeys</p>
            <p className="text-sm text-slate-500 mt-0.5">
              {user._count.passkeys > 0
                ? `${user._count.passkeys} passkey${user._count.passkeys === 1 ? '' : 's'} registered. A passkey is required as the second layer every time you sign in.`
                : 'No passkey yet. You will be asked to create one the next time you sign in.'}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-4 pt-4">
          <KeyRound className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-slate-900">Password</p>
            <p className="text-sm text-slate-500 mt-0.5">
              Change it any time via the{' '}
              <Link href="/forgot-password" className="text-mv-plum underline hover:text-mv-rose">
                password reset flow
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* Your data ----------------------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum mb-3">Your data</h2>
        <p className="text-sm text-slate-500 mb-4">
          Download everything MyVow holds for you as a single JSON file.
        </p>
        <a
          href="/api/account/export"
          className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-mv-plum hover:bg-mv-mist transition min-h-[44px]"
        >
          Export my data
        </a>
      </section>

      {/* Danger zone --------------------------------------------------- */}
      <DeleteAccountCard />
    </div>
  )
}
