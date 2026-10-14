/**
 * AccountSettings stays shared.
 *
 * Pinned review item: client, staff and ambassador settings must be unchanged
 * in behaviour now that the coach page passes two new props. This component is
 * shared by four role dashboards on purpose, and the risk of adding a prop for
 * one of them is that the default silently changes the other three.
 *
 * A source assertion rather than a render: AccountSettings is an async server
 * component reading sealed identity through getIdentity and withRls, so
 * rendering it here would need a database and would be testing Prisma rather
 * than the sharing rule.
 */
import fs from 'fs'
import path from 'path'

function read(relative: string): string {
  return fs.readFileSync(path.join(process.cwd(), relative), 'utf8')
}

const COMPONENT = 'src/components/account/AccountSettings.tsx'
const COACH = 'src/app/coach/provider-dashboard/settings/page.tsx'
const OTHER_ROLES = [
  'src/app/client/dashboard/settings/page.tsx',
  'src/app/staff/dashboard/settings/page.tsx',
  'src/app/ambassador/dashboard/settings/page.tsx',
]

describe('the new props default to the old behaviour', () => {
  const source = read(COMPONENT)

  it('defaults hideEvents to false, so an unaware caller keeps the Events card', () => {
    expect(source).toMatch(/hideEvents\s*=\s*false/)
  })

  it('leaves leadCard undefined by default, rendering nothing', () => {
    // `{leadCard}` with an undefined value renders nothing, so no caller needs
    // to pass it. If this became a required prop the other three pages would
    // stop compiling, which is the failure this guards.
    expect(source).toMatch(/leadCard\?:/)
  })

  it('still renders the Events card when it is not hidden', () => {
    expect(source).toContain('{!hideEvents && (')
  })
})

describe('only the coach dashboard opts out', () => {
  it('the coach page hides events and passes a lead card', () => {
    const source = read(COACH)
    expect(source).toContain('hideEvents')
    expect(source).toContain('leadCard')
  })

  it.each(OTHER_ROLES)('%s passes neither, so nothing about it changed', (file) => {
    const source = read(file)
    expect(source).not.toContain('hideEvents')
    expect(source).not.toContain('leadCard')
  })

  it.each(OTHER_ROLES)('%s still renders AccountSettings', (file) => {
    expect(read(file)).toContain('<AccountSettings')
  })
})

describe('the Events query is skipped when the card is hidden', () => {
  it('does not look up registrations for a card nobody will see', () => {
    // An email-keyed lookup against the sealed identity, for a card that is
    // not rendered. Cheap to skip and worth skipping, since it is a read of
    // identity-adjacent data.
    expect(read(COMPONENT)).toMatch(/hideEvents\s*\n?\s*\?\s*Promise\.resolve\(\[\]\)/)
  })
})
