/**
 * @jest-environment node
 *
 * The middleware's part in the Help Center: /help is a shared path, so a
 * product subdomain serves the one copy rather than rewriting it into its own
 * tree, and the Chatwoot instance is allowed by the Content Security Policy
 * only when it is configured.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn().mockResolvedValue(null) }))

import { NextRequest } from 'next/server'
import { middleware } from '@/middleware'

function get(url: string) {
  return middleware(new NextRequest(url))
}

function csp(res: Response): string {
  return res.headers.get('content-security-policy') ?? res.headers.get('content-security-policy-report-only') ?? ''
}

afterEach(() => {
  delete process.env.CHATWOOT_BASE_URL
})

describe('Help Center routing', () => {
  it('serves /help on the coach host without rewriting it into /coach', async () => {
    const res = await get('http://coach.localhost/help/contact')
    expect(res.headers.get('x-middleware-rewrite') ?? '').not.toContain('/coach/help')
  })
})

describe('Content Security Policy and Chatwoot', () => {
  it('names no chat origin when Chatwoot is not configured', async () => {
    const policy = csp(await get('http://localhost/help'))
    expect(policy).not.toContain('chat.myvow.online')
    expect(policy).toMatch(/connect-src 'self'/)
  })

  it('allows the configured instance for frames, images and its websocket', async () => {
    process.env.CHATWOOT_BASE_URL = 'https://chat.myvow.online'
    const policy = csp(await get('http://localhost/help'))
    const directive = (name: string) => policy.split('; ').find((d) => d.startsWith(`${name} `)) ?? ''
    expect(directive('frame-src')).toContain('https://chat.myvow.online')
    expect(directive('img-src')).toContain('https://chat.myvow.online')
    expect(directive('connect-src')).toContain('https://chat.myvow.online')
    expect(directive('connect-src')).toContain('wss://chat.myvow.online')
    // Scripts stay nonce + strict-dynamic: no host is ever added there.
    expect(directive('script-src')).not.toContain('chat.myvow.online')
  })

  it('ignores a malformed origin rather than widening the policy', async () => {
    process.env.CHATWOOT_BASE_URL = "https://x.example 'unsafe-inline'"
    const policy = csp(await get('http://localhost/help'))
    expect(policy).not.toContain('x.example')
  })
})
