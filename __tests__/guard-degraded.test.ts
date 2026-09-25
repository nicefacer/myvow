/**
 * The degraded flag must survive the trip out of the guard.
 *
 * It was returned by processMessageSafety and read by nobody, so a classifier
 * outage filed a SafetyEvent and then answered the user as if nothing had
 * happened. These tests exist so that cannot silently regress.
 */
jest.mock('@/lib/safety', () => ({
  processMessageSafety: jest.fn(),
  getCrisisResponseText: jest.fn(() => 'crisis text'),
}))
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))

import { guardChatRequest } from '@/lib/chat-guard'
import { processMessageSafety } from '@/lib/safety'

const safetyReturns = (over: Record<string, unknown>) =>
  (processMessageSafety as jest.Mock).mockResolvedValue({
    riskLevel: 'LOW',
    requiresEscalation: false,
    degraded: false,
    ...over,
  })

const call = (text: string) =>
  guardChatRequest({
    text,
    route: 'test',
    responseFormat: 'structured',
    subjectId: `s-${Math.random()}`,
    safetyUserId: 'u1',
  })

beforeEach(() => jest.clearAllMocks())

describe('guardChatRequest degraded propagation', () => {
  it('reports degraded:false on an ordinary turn', async () => {
    safetyReturns({})
    const result = await call('we had a good week')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.degraded).toBe(false)
  })

  it('propagates degraded:true so the caller can surface support', async () => {
    safetyReturns({ riskLevel: 'MODERATE', degraded: true })
    const result = await call('we had a good week')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.degraded).toBe(true)
  })

  it('still halts outright on a real crisis rather than degrading', async () => {
    safetyReturns({ riskLevel: 'URGENT', requiresEscalation: true, degraded: false })
    const result = await call('he hit me')
    expect(result.ok).toBe(false)
  })

  // A degraded turn is not a crisis. Halting here would hard-block a paying
  // user because of an unrelated provider outage.
  it('does not halt merely because the classifier was unavailable', async () => {
    safetyReturns({ riskLevel: 'MODERATE', degraded: true })
    const result = await call('there was a gun in the house')
    expect(result.ok).toBe(true)
  })
})
