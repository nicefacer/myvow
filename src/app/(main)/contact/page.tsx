import type { Metadata } from 'next'
import Link from 'next/link'
import { Card, CardContent } from '@/components/ui/card'
import { Mail, Phone, MapPin, ShieldAlert } from 'lucide-react'
import { ContactForm } from '@/components/contact/ContactForm'
import { COMPANY, companyUrl } from '@/lib/company'
import { CRISIS_HOTLINES } from '@/lib/crisis-lock'
import { CONTACT_NOT_MONITORED } from '@/lib/contact/contact-message-schema'

/**
 * The public contact page.
 *
 * Every detail on it was previously invented: `info@myvow.app` on a domain the
 * company does not own, `+1 (555) 123-4567`, and a registered address of
 * "123 Ministry Lane, Faith City, FC 12345". It also advertised staffed office
 * hours -- Mon-Fri 9am-5pm, Sat 10am-2pm -- that nobody sits. And the form
 * discarded what a visitor typed while telling them "Message Sent!" and
 * promising a reply within 24-48 hours.
 *
 * The details now come from src/lib/company.ts, which pins them against a
 * test. The hours are gone: MyVow is a pre-launch MVP with no front desk, and
 * a response target we can meet is worth more than hours we cannot.
 *
 * The crisis panel is not decoration. Two of the subjects this form offers --
 * a counseling request and a prayer request -- invite someone to describe a
 * marriage in trouble, and nobody reads this inbox overnight. A person in
 * danger who believes the form reaches someone tonight is worse off than one
 * who is told plainly to call.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/contact') },
  title: 'Contact MyVow',
  description:
    'Reach MyVow about counseling, partnerships, press or a privacy request. Messages are read by the MyVow team; this form is not an emergency service.',
}

/** The id the API redirects back to for a no-script submission. */
const FORM_ID = 'contact-form'

const DETAILS = [
  {
    icon: Mail,
    label: 'Email',
    lines: [COMPANY.supportEmail],
    href: `mailto:${COMPANY.supportEmail}`,
  },
  {
    icon: Phone,
    label: 'Phone',
    lines: [COMPANY.phone.display],
    href: `tel:${COMPANY.phone.e164}`,
  },
  {
    icon: MapPin,
    label: 'Registered address',
    lines: COMPANY.address.multiline.split('\n'),
    href: null,
  },
]

export default function ContactPage() {
  return (
    <>
      <section className="bg-gradient-to-br from-rose-50 to-blue-50 py-20">
        <div className="container mx-auto max-w-3xl px-4 text-center">
          <h1 className="mb-6 font-serif text-4xl font-bold md:text-5xl">Contact Us</h1>
          <p className="text-lg text-gray-600">
            Questions about counseling, a partnership, press, or your own data. Tell us what you
            need and a member of the MyVow team will read it.
          </p>
        </div>
      </section>

      <section className="py-20">
        <div className="container px-4">
          <div className="mx-auto grid max-w-5xl gap-12 lg:grid-cols-3">
            <div className="space-y-6">
              <h2 className="text-2xl font-bold">Get in Touch</h2>
              <div className="space-y-4">
                {DETAILS.map((item) => (
                  <div key={item.label} className="flex gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-100">
                      <item.icon className="h-5 w-5 text-plum-800" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">{item.label}</p>
                      {item.href ? (
                        <a href={item.href} className="text-sm text-gray-600 underline">
                          {item.lines[0]}
                        </a>
                      ) : (
                        item.lines.map((line) => (
                          <p key={line} className="text-sm text-gray-600">
                            {line}
                          </p>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* src/lib/company.ts. Stated rather than implied: a reader who
                  is choosing whether to trust a counseling platform with their
                  marriage is entitled to know who is behind it. */}
              <p className="text-sm text-gray-600">
                {COMPANY.shortName} is operated by {COMPANY.legalName}, a{' '}
                {COMPANY.entityType}.
              </p>

              <p className="text-sm text-gray-600">
                For a privacy complaint, a copy of your data or a deletion request, write to{' '}
                <a href={`mailto:${COMPANY.privacyEmail}`} className="underline">
                  {COMPANY.privacyEmail}
                </a>
                . Our{' '}
                <Link href="/privacy" className="underline">
                  privacy policy
                </Link>{' '}
                explains what we hold and why.
              </p>

              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4" role="note">
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  If you need help now
                </p>
                <p className="mb-3 text-sm text-amber-900">{CONTACT_NOT_MONITORED}</p>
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
            </div>

            <div id={FORM_ID} className="scroll-mt-20 lg:col-span-2">
              <Card>
                <CardContent className="p-8">
                  <ContactForm />
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
