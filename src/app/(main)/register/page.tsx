import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { RegisterForm } from '@/components/auth/RegisterForm'
import { pageMetadata } from '@/lib/seo'

/**
 * Indexable, unlike the other auth screens. A sign-up page is a landing page
 * someone can legitimately arrive on from a search, so it gets a real title
 * and description rather than a noindex.
 *
 * The canonical matters more here than on most pages: /register is in
 * SHARED_PATHS, so the identical form is served on myvow.online,
 * coach.myvow.online and chatrestore.myvow.online. Without this tag a crawler
 * saw three copies and chose its own favourite.
 */
export const metadata = pageMetadata({
  title: 'Create Your Free MyVow Account',
  description:
    'Join MyVow free: scripture-anchored support any hour, a private journal, a moderated community of couples in restoration, and trained coaches when you need one.',
  path: '/register',
  keywords: ['myvow sign up', 'create account', 'free christian marriage help'],
})

/**
 * Account creation for the MyVow membership.
 *
 * The form itself is shared with ChatRestore's own sign-up
 * (src/app/ai/signup/page.tsx); what differs is the copy around it and where
 * "Sign in" points. See src/components/auth/RegisterForm.tsx.
 */
const BENEFITS = [
  {
    title: 'ChatRestore, any hour',
    body: 'A scripture-anchored companion that answers at 2am without a waiting room.',
  },
  {
    title: 'A private journal',
    body: 'Track what you are carrying week to week, visible only to you.',
  },
  {
    title: 'The community',
    body: 'Walk alongside others in restoration, moderated and safe.',
  },
  {
    title: 'Real coaches when you need one',
    body: 'Escalate from AI to a trained human counsellor in a click.',
  },
]

export default function RegisterPage() {
  return (
    <AuthShell
      portal="Create Account"
      headline="Start where you are. Not where you think you should be."
      benefits={BENEFITS}
      quote={{
        text: 'By wisdom a house is built, and through understanding it is established.',
        source: 'Proverbs 24:3',
      }}
    >
      <Suspense fallback={null}>
        <RegisterForm signInPath="/auth/c/login" />
      </Suspense>
    </AuthShell>
  )
}
