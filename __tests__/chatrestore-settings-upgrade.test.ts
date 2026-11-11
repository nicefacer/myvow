/**
 * ChatRestore's settings and plans pages, and the payment return.
 *
 * The return URL is the part worth pinning. The checkout route's success_url
 * and cancel_url were `${NEXT_PUBLIC_APP_URL}/chatrestore/chat` for everybody,
 * which is the MAIN site -- so a member who bought a ChatRestore tier on
 * chatrestore.<host> was handed back to a different product after paying, and
 * on their own host that path rewrites into the /ai tree where it does not
 * exist. It is the third instance of one bug: a link built from one product's
 * origin and given to the other's customer. The brand comes from the same
 * Host-header seam the account mail uses, so this asserts the two agree.
 */

import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { brandForHost } from '@/lib/auth-brand'
import { MYVOW_AI_TIERS } from '@/lib/pricing'
import { PLAN_LABEL, PLAN_RANK, type Plan } from '@/lib/plans'
import { PLAN_MESSAGE_CAP } from '@/lib/chatrestore/caps'

const REPO = join(__dirname, '..')
const read = (p: string) => readFileSync(join(REPO, p), 'utf8')

/**
 * The file with its comments removed.
 *
 * These files explain at length which membership surfaces they deliberately do
 * NOT carry, so a naive search for "Boost store" or "retreats" finds the
 * sentence saying it is absent and reports it as present. Asserting on code
 * rather than prose is the point: a comment naming what was left out is
 * exactly what should be there.
 */
const code = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')

describe('the payment return', () => {
  const route = read('src/app/api/stripe/checkout/route.ts')

  it('no longer hardcodes the main site for everybody', () => {
    expect(route).not.toContain('`${baseUrl}/chatrestore/chat?upgraded=1`')
    expect(route).not.toMatch(/const baseUrl = process\.env\.NEXT_PUBLIC_APP_URL/)
  })

  it('decides the return host from the request, through the shared brand seam', () => {
    expect(route).toContain("from '@/lib/auth-brand'")
    expect(route).toContain('brandForRequest(req)')
  })

  it('returns a ChatRestore buyer to ChatRestore, and a MyVow buyer to the main site', () => {
    // ChatRestore lands in the workspace; a cancelled checkout comes back to
    // the page they were choosing from rather than dumping them in the chat.
    expect(route).toContain("chatrestoreSiteHref('/app?upgraded=1')")
    expect(route).toContain("chatrestoreSiteHref('/app/upgrade')")
    expect(route).toContain('mainSiteUrl()')
  })

  it('keeps the webhook as the only thing that grants a tier', () => {
    // The route starts a session and nothing more. If this ever changes, a
    // client could self-grant by calling it.
    expect(route).toContain("metadata: { type: 'ai_subscription', userId, tier }")
    expect(route).not.toMatch(/covenantSubscription\.(update|upsert|create)/)
  })

  // The seam itself, so the route and the mail cannot drift apart about which
  // host is which product.
  it('agrees with the account mail about which host is ChatRestore', () => {
    expect(brandForHost('chatrestore.localhost:3000')).toBe('CHATRESTORE')
    expect(brandForHost('localhost:3000')).toBe('MYVOW')
  })
})

describe('the pages', () => {
  it('exist on disk', () => {
    expect(existsSync(join(REPO, 'src/app/ai/app/settings/page.tsx'))).toBe(true)
    expect(existsSync(join(REPO, 'src/app/ai/app/upgrade/page.tsx'))).toBe(true)
  })

  // Both are reached from the account menu rather than the six-item product
  // nav, so WORKSPACE_NAV must stay at six -- chatrestore-workspace.test.ts
  // asserts every nav item has a page, and adding these would change what that
  // test is about.
  it('are offered from the account menu, not the product nav', () => {
    const menu = read('src/components/ai/WorkspaceAccountMenu.tsx')
    expect(menu).toContain('/app/settings')
    expect(menu).toContain('/app/upgrade')

    const nav = read('src/lib/chatrestore/workspace.ts')
    expect(nav).not.toContain("'/app/settings'")
    expect(nav).not.toContain("'/app/upgrade'")
  })

  // One account menu, used by both sidebars. Two copies is how the chat's menu
  // and the one on Collections start offering different things.
  it('share one account menu between the chat and the other pages', () => {
    for (const f of ['src/components/ai/Workspace.tsx', 'src/components/ai/WorkspaceShell.tsx']) {
      expect(read(f)).toContain('WorkspaceAccountMenu')
    }
  })
})

describe('the settings page', () => {
  const page = read('src/app/ai/app/settings/page.tsx')
  const body = read('src/components/ai/ChatRestoreSettings.tsx')

  // The main site's AccountSettings is light-themed and lists Events, Shop
  // purchases and the Boost store. Those describe the membership, not
  // ChatRestore, and showing them here would be the same mistake as sending a
  // ChatRestore signup MyVow's welcome mail.
  it('is ChatRestores own, not the membership settings component', () => {
    // It names AccountSettings in a comment, explaining why it is not used.
    // What must not appear is an import of it.
    expect(page).not.toMatch(/import .*AccountSettings/)
    expect(code('src/components/ai/ChatRestoreSettings.tsx')).not.toMatch(
      /BoostStore|ShopPurchases|eventRegistration/
    )
  })

  it('reuses the existing account endpoints rather than new ones', () => {
    expect(body).toContain('/api/chatrestore/account/export')
    expect(body).toContain('/api/chatrestore/account')
    expect(body).toContain('/api/chatrestore/subscription/cancel')
  })

  it('shows usage against the same window the rate limiter counts by', () => {
    expect(page).toContain('ROLLING_WINDOW_MS')
    expect(page).toContain('chatUsageEvent')
    expect(page).toContain('PLAN_MESSAGE_CAP')
  })

  // A comped or referral-floored member has a tier with no Stripe subscription
  // behind it; offering them a cancel button would offer to cancel nothing.
  it('only offers cancellation where Stripe is actually billing', () => {
    expect(page).toContain('subscription?.stripeSubId ?')
  })

  it('requires typing DELETE before it will delete an account', () => {
    expect(body).toContain("deleteText !== 'DELETE'")
  })
})

describe('the upgrade page', () => {
  const body = read('src/components/ai/ChatRestoreUpgrade.tsx')

  it('shows ChatRestores own tiers, not the membership feature list', () => {
    expect(body).toContain('MYVOW_AI_TIERS')
    // The membership's own panel hardcodes PLAN_FEATURES (The Village,
    // Learning Path, retreats). This page must take its features from the
    // ChatRestore tier table instead of carrying a second list.
    const src = code('src/components/ai/ChatRestoreUpgrade.tsx')
    expect(src).not.toContain('PLAN_FEATURES')
    expect(src).not.toMatch(/UpgradePanel/)
    expect(src).toContain('tier.features.map')
  })

  it('posts to the one shared checkout route', () => {
    expect(body).toContain("'/api/stripe/checkout'")
  })

  it('covers the three tiers the product sells', () => {
    expect(MYVOW_AI_TIERS.map((t) => t.id)).toEqual(['FREE', 'STANDER', 'MIRACLE'])
  })

  // Free is a real tier here, not a teaser, and crisis escalation is on it.
  it('treats Free as a tier rather than something to buy', () => {
    const free = MYVOW_AI_TIERS.find((t) => t.id === 'FREE')!
    expect(free.price).toBe('$0')
    expect(PLAN_MESSAGE_CAP.FREE).not.toBeNull()
    expect(body).toContain("tier === 'FREE'")
  })

  it('does not offer a tier below the one the member already has', () => {
    expect(body).toContain('PLAN_RANK')
    expect(PLAN_RANK.FREE).toBeLessThan(PLAN_RANK.STANDER)
    expect(PLAN_RANK.STANDER).toBeLessThan(PLAN_RANK.MIRACLE)
  })

  it('labels every tier it can show', () => {
    for (const tier of MYVOW_AI_TIERS) {
      expect(PLAN_LABEL[tier.id as Plan]).toBeTruthy()
    }
  })
})
