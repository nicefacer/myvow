/**
 * @jest-environment node
 */
import type { ReactElement } from 'react'

jest.mock('@/lib/auth', () => ({ isSsoEnabled: () => false, authOptions: {} }))
jest.mock('@/components/auth/AuthShell', () => ({ AuthShell: () => null }))
jest.mock('@/components/auth/LoginForm', () => ({ LoginForm: () => null }))

/* eslint-disable @typescript-eslint/no-require-imports */
const Page = require('@/app/auth/c/login/page').default as (props: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>
}) => Promise<ReactElement>
/* eslint-enable @typescript-eslint/no-require-imports */

type El = ReactElement<{ children?: El | El[]; registerHref?: string; callbackUrl?: string }>

/** Walks the returned element tree to the LoginForm's props. */
function loginFormProps(root: El): { registerHref?: string; callbackUrl?: string } {
  const queue: El[] = [root]
  while (queue.length > 0) {
    const el = queue.shift()!
    if (el?.props && 'registerHref' in el.props) return el.props
    const kids = el?.props?.children
    if (Array.isArray(kids)) queue.push(...kids)
    else if (kids && typeof kids === 'object') queue.push(kids as El)
  }
  throw new Error('LoginForm not found in the rendered tree')
}

async function propsFor(callbackUrl?: string | string[]) {
  return loginFormProps((await Page({ searchParams: Promise.resolve({ callbackUrl }) })) as El)
}

describe('member login page: the registration return path', () => {
  it('REGRESSION: carries a validated callbackUrl through sign-up as ?next=', async () => {
    // Registration before contacting a coach is mandatory, so a first-time
    // visitor from a storefront registers here. Dropping the path lands them on
    // a dashboard instead of back on the coach.
    const props = await propsFor('/meet-your-coach/jane?chat=1')
    expect(props.callbackUrl).toBe('/meet-your-coach/jane?chat=1')
    expect(props.registerHref).toBe(`/register?next=${encodeURIComponent('/meet-your-coach/jane?chat=1')}`)
  })

  it('does not carry an unsafe callbackUrl (the guard is not bypassed)', async () => {
    for (const bad of ['https://evil.example/x', '//evil.example', '/\\evil.example']) {
      const props = await propsFor(bad)
      expect(props.registerHref).toBe('/register')
      expect(props.callbackUrl).toBe('/client/dashboard')
    }
  })

  it('adds no ?next= when there is no callbackUrl', async () => {
    const props = await propsFor(undefined)
    expect(props.registerHref).toBe('/register')
  })
})
