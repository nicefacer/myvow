import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { Mail, MessageCircle, Send, ShieldAlert, Ticket, Phone, type LucideIcon } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { pageMetadata } from '@/lib/seo'
import { HELP_CENTER_NAME } from '@/lib/help'
import { supportChannels, supportEmail, type SupportChannelId } from '@/lib/chatwoot/config'
import { CRISIS_HOTLINES } from '@/lib/crisis-lock'
import { COMPANY } from '@/lib/company'
import { HelpBreadcrumbs } from '@/components/help/HelpBreadcrumbs'
import { LiveChatButton } from '@/components/help/LiveChat'
import { HelpTicketForm } from '@/components/help/HelpTicketForm'

export const metadata = pageMetadata({
  title: `Contact support - ${HELP_CENTER_NAME}`,
  description:
    'Reach the MyVow support team by live chat, ticket, email, WhatsApp or Telegram. Every message lands in one tracked inbox.',
  path: '/help/contact',
})

/**
 * Which channels are shown depends on the environment of this deployment
 * (src/lib/chatwoot/config.ts), so the page is rendered per request rather
 * than frozen at build time.
 */
export const dynamic = 'force-dynamic'

const CHANNEL_ICON: Record<SupportChannelId, LucideIcon> = {
  livechat: MessageCircle,
  ticket: Ticket,
  email: Mail,
  whatsapp: Phone,
  telegram: Send,
}

export default async function HelpContactPage() {
  const channels = supportChannels()
  const ticketsOn = channels.some((c) => c.id === 'ticket')
  const email = supportEmail()
  const session = await getServerSession(authOptions)
  const signedIn = Boolean(session?.user?.email)

  return (
    <div className="container mx-auto max-w-6xl px-4 py-10 md:py-14">
      <HelpBreadcrumbs items={[{ href: '/help', label: HELP_CENTER_NAME }, { label: 'Contact support' }]} />

      <header className="mb-10 mt-6 max-w-3xl">
        <h1 className="font-serif text-3xl font-bold text-slate-900 md:text-4xl">Contact support</h1>
        <p className="mt-3 text-lg text-slate-600">
          Every channel below reaches the same MyVow support team, and every conversation is tracked in one inbox.
          Free-plan tickets and emails are usually answered within a couple of days; paid plans are answered first.
        </p>
      </header>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {channels.map((channel) => {
          const Icon = CHANNEL_ICON[channel.id]
          return (
            <li key={channel.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6">
              <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-rose-100 text-plum-800">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="text-lg font-semibold text-slate-900">{channel.label}</h2>
              <p className="mt-1 flex-1 text-sm text-slate-600">{channel.description}</p>
              <div className="mt-4">
                {channel.id === 'livechat' ? (
                  <LiveChatButton upgradeHref="/client/dashboard/upgrade" hideBubble={false} />
                ) : channel.id === 'ticket' && signedIn ? (
                  <Link href="/client/dashboard/support" className="font-medium text-plum-800 underline">
                    Open a ticket in your dashboard
                  </Link>
                ) : (
                  <a
                    href={channel.href ?? '#'}
                    className="font-medium text-plum-800 underline"
                    {...(channel.href?.startsWith('https://') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  >
                    {channel.display}
                  </a>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_340px]">
        <section id="ticket" className="scroll-mt-24">
          <h2 className="mb-2 font-serif text-2xl font-bold text-slate-900">Submit a ticket</h2>
          {signedIn ? (
            <p className="text-slate-600">
              You are signed in, so open your ticket from{' '}
              <Link href="/client/dashboard/support" className="font-medium text-plum-800 underline">
                Support in your dashboard
              </Link>
              . We can see your plan and orders there, and you can follow the replies in one place. Coaches, ambassadors and
              staff use Support in their own dashboard.
            </p>
          ) : ticketsOn ? (
            <>
              <p className="mb-6 text-slate-600">
                Cannot sign in, or do not have an account yet? Send us a ticket here and we will reply by email. Members
                who can sign in should use{' '}
                <Link href="/auth/c/login?callbackUrl=%2Fclient%2Fdashboard%2Fsupport" className="font-medium text-plum-800 underline">
                  Support in the dashboard
                </Link>{' '}
                instead.
              </p>
              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <HelpTicketForm supportEmail={email} />
              </div>
            </>
          ) : (
            <p className="text-slate-600">
              Email{' '}
              <a href={`mailto:${email}`} className="font-medium text-plum-800 underline">
                {email}
              </a>{' '}
              or use the{' '}
              <Link href="/contact" className="font-medium text-plum-800 underline">
                contact form
              </Link>
              , and a member of the team will reply. Members can also open a ticket from Support in their dashboard.
            </p>
          )}
        </section>

        <aside className="space-y-6">
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6" role="note">
            <p className="mb-2 flex items-center gap-2 font-semibold text-amber-900">
              <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" /> If you need help now
            </p>
            <p className="mb-3 text-sm text-amber-900">
              Support is not an emergency service and nobody watches it overnight. If you or someone else is in danger:
            </p>
            <ul className="space-y-1.5 text-sm text-amber-900">
              {CRISIS_HOTLINES.map((line) => (
                <li key={line.number}>
                  <a href={line.href} className="font-semibold underline">
                    {line.number}
                  </a>{' '}
                  {line.label}. {line.detail}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            <p className="mb-2 font-semibold text-slate-900">Before you write</p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Never send a password, a verification code or a full card number. We will never ask for them.</li>
              <li>
                For a refund on a coaching service,{' '}
                <Link href="/help/orders-and-payments/raise-a-claim" className="underline">
                  raise a claim
                </Link>{' '}
                on the order; it is faster.
              </li>
              <li>
                Privacy requests go to{' '}
                <a href={`mailto:${COMPANY.privacyEmail}`} className="underline">
                  {COMPANY.privacyEmail}
                </a>
                .
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  )
}
