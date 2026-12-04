import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { ADMIN_PAGES, adminPageByKey, adminPageForPath } from '@/lib/admin-pages/registry'

describe('adminPageForPath', () => {
  it('matches a registry page at its exact path', () => {
    expect(adminPageForPath('/admin/chatrestore-cases')?.key).toBe('chatrestore-cases')
  })
  it('matches a sub-path of a registry page', () => {
    expect(adminPageForPath('/admin/course-reviews/abc')?.key).toBe('course-reviews')
  })
  it('does not match a path that merely starts with the same string', () => {
    expect(adminPageForPath('/admin/eventsomething')).toBeUndefined()
  })
  it('does not match a page outside the registry', () => {
    expect(adminPageForPath('/admin/users')).toBeUndefined()
  })
})

describe('ADMIN_PAGES', () => {
  // The spec's "never assignable" list made mechanical: these are money,
  // identity and access-control surfaces, where a grant is close to ADMIN. The
  // point is that adding one stops being a one-line edit and becomes a red test.
  it('never lists a money, identity or access-control surface', () => {
    const forbidden = ['users', 'staff', 'settings', 'audit-log', 'access-grants',
      'payouts', 'wallets', 'shop-fee', 'boost-pricing', 'chatrestore-revenue',
      'mission-critical', 'disputes', 'platform-fee']
    expect(ADMIN_PAGES.filter((p) => forbidden.includes(p.key))).toEqual([])
  })
  it('gives every page a unique key and a unique href', () => {
    expect(new Set(ADMIN_PAGES.map((p) => p.key)).size).toBe(ADMIN_PAGES.length)
    expect(new Set(ADMIN_PAGES.map((p) => p.href)).size).toBe(ADMIN_PAGES.length)
  })
  // Payroll is absent on purpose. Its endpoint returns every employee's record,
  // so a grant would hand the holder the team's salaries; the staff sidebar's
  // "My Payroll" was a different page from this one. Adding it back is for
  // whoever builds the version scoped to the signed-in person.
  // knowledge-review joined the wired list when the knowledge acquisition
  // network shipped, for the reason chatrestore-cases is on it: its handlers
  // gate on STAFF_ROLES, so the ADMIN floor on /api/admin would have made
  // every STAFF branch of them unreachable, and the review of a rights grant
  // is staff work by design.
  //
  // knowledge-submissions and knowledge-eval are the two queues this branch
  // adds, and they are separate pages from knowledge-review rather than
  // renamings of it: /admin/knowledge-review reads submissions awaiting
  // indexing, /admin/knowledge reads contributed material, and each has its
  // own API subtree. The keys differ because the uniqueness test above is
  // what caught them sharing one.
  it('wires exactly the round-one pages and the three knowledge queues, and not payroll', () => {
    expect(ADMIN_PAGES.filter((p) => p.wired).map((p) => p.key).sort())
      .toEqual([
        'beneficiaries',
        'chatrestore-cases',
        'events',
        'knowledge-eval',
        'knowledge-review',
        'knowledge-submissions',
        'reports',
      ])
    expect(adminPageByKey('payroll')?.wired).toBe(false)
  })
  // `wired` and `grantEnforced` are different claims and must stay different.
  // wired lets middleware admit the portal roles; grantEnforced says the page's
  // own guard then requires the grant. The case queue is wired and not enforced
  // until the gate flips (Task 13): offering a checkbox for it would write a
  // grant that opens nothing and whose removal closes nothing.
  it('enforces a grant on exactly the pages whose guards ask for one', () => {
    expect(ADMIN_PAGES.filter((p) => p.grantEnforced).map((p) => p.key).sort())
      .toEqual(['beneficiaries', 'events', 'knowledge-eval', 'knowledge-submissions', 'reports'])
  })
  // The list above is a claim about code that lives elsewhere, and a list can
  // be edited to say anything. This reads the guard off disk instead: a page
  // marked grantEnforced must have a layout beside it that calls
  // requireAdminPage with its own key. Setting the flag on a page with no such
  // guard -- or with another page's key in it, which would hand the holder of
  // one grant a different page -- fails here rather than in production.
  it('backs every grantEnforced page with a layout that requires that page', () => {
    for (const page of ADMIN_PAGES.filter((p) => p.grantEnforced)) {
      const layout = join(process.cwd(), 'src/app', page.href, 'layout.tsx')
      expect(existsSync(layout)).toBe(true)
      expect(readFileSync(layout, 'utf8')).toContain(`requireAdminPage('${page.key}')`)
    }
  })
  it('wires the case queue for middleware without enforcing a grant on it', () => {
    const queue = adminPageByKey('chatrestore-cases')
    expect(queue?.wired).toBe(true)
    expect(queue?.grantEnforced).toBe(false)
  })
  it('never enforces a grant on a page middleware does not admit', () => {
    expect(ADMIN_PAGES.filter((p) => p.grantEnforced && !p.wired)).toEqual([])
  })
  // Beneficiary names, contact details, demographics and needs assessments are
  // shown in plaintext with no reveal log. No dead link this plan repairs was an
  // ambassador's, so offering it to ambassadors would be new reach.
  it('offers beneficiaries to staff only', () => {
    expect(adminPageByKey('beneficiaries')?.portals).toEqual(['STAFF'])
  })
  // The clinical queue and everyone's pay are not ambassador work. This is what
  // stops either being widened to VOLUNTEER without someone noticing.
  it('keeps the clinical case queue and payroll staff-only', () => {
    expect(adminPageByKey('chatrestore-cases')?.portals).toEqual(['STAFF'])
    expect(adminPageByKey('payroll')?.portals).toEqual(['STAFF'])
  })
  it('never labels a page the same as a row the portal sidebars already carry', () => {
    // The labels that will still exist in a portal sidebar once this plan removes
    // the four hardcoded Administration rows (Beneficiaries, Events, Programs,
    // My Payroll at staff/dashboard/layout.tsx). "Beneficiaries" and "My Payroll"
    // are absent on purpose: the registry entries replace those rows, so no other
    // one remains. "Events" and "Programs" stay because the Explore section has
    // its own rows with those names. Do not add the removed rows back.
    const taken = ['Overview', 'ChatRestore', 'Journal', 'Community', 'Groups',
      'Prayer Circles', 'Friends', 'My Shop', 'Earnings', 'Blog', 'Events',
      'Programs', 'Referrals', 'Blog Drafts', 'Host Events', 'Testimonials',
      'Support', 'Group Oversight', 'Start Your Restoration']
    expect(ADMIN_PAGES.filter((p) => taken.includes(p.label))).toEqual([])
  })
})
