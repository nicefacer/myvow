import type { Metadata } from 'next'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { activeDenominations, FOUNDING_DENOMINATION_SLUG } from '@/lib/knowledge/tenancy'
import { CONTRIBUTOR_KIND_COPY, CONTRIBUTOR_KINDS } from '@/lib/knowledge/contributor-schema'

export const metadata: Metadata = {
  title: 'Knowledge Acquisition Portal | MyVow',
  description:
    'Contribute sermons, lectures, class material and archives to a preserved, credited library for your fellowship.',
}

export const dynamic = 'force-dynamic'

/**
 * The front door of the acquisition network.
 *
 * Written for the person who has the material rather than for the platform
 * that wants it. A librarian with four hundred scanned bulletins, a widow with
 * her husband's cassettes, a lectureship with thirty years of recordings: each
 * of them needs to know three things before anything else, and they are the
 * three the page leads with -- who ends up being credited, what we may and may
 * not do with it, and that they can take it back.
 *
 * It deliberately does not open with what MyVow gets out of it.
 */
export default async function KnowledgePortalPage() {
  const denominations = await activeDenominations()
  const founding =
    denominations.find((d) => d.slug === FOUNDING_DENOMINATION_SLUG) ?? denominations[0] ?? null

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <header className="mb-10">
        <p className="text-sm font-semibold uppercase tracking-wide text-plum-800">
          Knowledge Acquisition Portal
        </p>
        <h1 className="mt-2 font-serif text-3xl text-slate-900 sm:text-4xl">
          Preaching worth keeping, kept
        </h1>
        <p className="mt-4 text-lg text-slate-700">
          Congregations, schools, libraries, lectureships and preachers contribute their own
          material to a library for their fellowship. It is transcribed, indexed and quoted with
          credit. You say what may be done with it, and you can take it back.
        </p>
      </header>

      <section aria-labelledby="promises" className="mb-12">
        <h2 id="promises" className="font-serif text-2xl text-slate-900">
          What we promise before you upload anything
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {PROMISES.map((promise) => (
            <Card key={promise.title}>
              <CardHeader>
                <CardTitle className="text-lg">{promise.title}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-slate-700">{promise.detail}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="who" className="mb-12">
        <h2 id="who" className="font-serif text-2xl text-slate-900">
          Who contributes
        </h2>
        <p className="mt-2 text-slate-700">
          Register as whichever of these you are. It decides what we ask you for, not how much your
          material is worth.
        </p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {CONTRIBUTOR_KINDS.map((kind) => (
            <li key={kind} className="rounded-lg border border-slate-200 p-4">
              <p className="font-semibold text-slate-900">{CONTRIBUTOR_KIND_COPY[kind].label}</p>
              <p className="mt-1 text-sm text-slate-600">{CONTRIBUTOR_KIND_COPY[kind].detail}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="steps" className="mb-12">
        <h2 id="steps" className="font-serif text-2xl text-slate-900">
          How it works
        </h2>
        <ol className="mt-4 space-y-3">
          {STEPS.map((step, i) => (
            <li key={step} className="flex gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-plum-100 text-sm font-semibold text-plum-900"
              >
                {i + 1}
              </span>
              <span className="text-slate-700">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="start" className="rounded-xl border border-plum-200 bg-plum-50 p-6">
        <h2 id="start" className="font-serif text-2xl text-slate-900">
          Start here
        </h2>
        {founding ? (
          <>
            <p className="mt-2 text-slate-700">
              {founding.summary ??
                `We are building the ${founding.name} library first. Register your congregation, school, library or archive to contribute to it.`}
            </p>
            <ul className="mt-4 space-y-2">
              {denominations.map((denomination) => (
                <li key={denomination.slug}>
                  <Link
                    href={`/knowledge/${denomination.slug}/register`}
                    className="font-semibold text-plum-900 underline"
                  >
                    Register as a {denomination.shortName ?? denomination.name} contributor
                  </Link>
                  {!denomination.acceptingContributions && (
                    <span className="ml-2 text-sm text-slate-600">
                      (intake paused -- material already contributed is unaffected)
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          // Honest rather than a dead link. No denomination is open until one
          // is seeded, and inviting somebody to register for nothing would
          // waste the trust the rest of this page is asking for.
          <p className="mt-2 text-slate-700">
            The first fellowship library is not open for registration yet. If you hold material you
            would like preserved,{' '}
            <Link href="/contact" className="font-semibold text-plum-900 underline">
              tell us about it
            </Link>{' '}
            and we will come back to you.
          </p>
        )}
        <p className="mt-4 text-sm text-slate-600">
          Already registered?{' '}
          <Link href="/knowledge/portal" className="font-semibold text-plum-900 underline">
            Open your portal
          </Link>
          .
        </p>
      </section>
    </div>
  )
}

const PROMISES = [
  {
    title: 'The author is credited',
    detail:
      'You name who preached or wrote it, and we show that credit wherever the material is used. If a library contributes a sermon from 1953, the preacher is credited and the library is thanked.',
  },
  {
    title: 'You decide the uses',
    detail:
      'Seven permissions, each off until you turn it on: findable, quotable, readable in full, downloadable, usable in paid products, open to translation, and -- separately and never implied -- usable to train the model.',
  },
  {
    title: 'You can take it back',
    detail:
      'Ask for a withdrawal and we delete the text, the search index and the file you uploaded. We keep a record that it was withdrawn, and nothing else.',
  },
] as const

const STEPS = [
  'Register as a contributor. It takes a few minutes, and it contributes nothing on its own.',
  'We check who you are. Until then you can prepare material but not submit it.',
  'Upload a recording or a text, name the author, and grant the permissions you are willing to grant.',
  'File it under subject headings so it can be found by someone looking for that subject.',
  'Watch it move: reviewed by a person, transcribed, indexed, in the library. Every step is dated on your page.',
  'See every use of it, with the exact credit line that was shown. We never record who was asking.',
  'Ask for a correction if the transcript is wrong, or a withdrawal if it should not be there.',
] as const
