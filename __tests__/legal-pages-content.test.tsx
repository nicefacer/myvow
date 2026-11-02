import { render, screen } from '@testing-library/react'

/**
 * The commitments on the new policy pages, pinned.
 *
 * Not a spell-check of the prose. Each assertion below is a sentence a reader
 * can act on and a sentence that would be expensive to lose quietly: a
 * securities disclaimer on a public funding narrative, a statement that a seat
 * cannot be shared, a refusal to let the model decide a refund, an admission
 * that our published benchmark figures are placeholders. Prose gets rewritten;
 * these are the parts that must survive the rewrite, or be removed
 * deliberately with this file in the diff.
 *
 * The pages read from src/lib (pricing, the model card, the cookie modules) so
 * that a claim cannot drift from the code. These tests cover the other
 * direction: the claims the code cannot express.
 */
jest.mock('@/lib/prisma', () => ({ prisma: {} }))

import SiteTermsPage from '@/app/(main)/site-terms/page'
import LicensePage from '@/app/(main)/license/page'
import ResponsibleAiPage from '@/app/(main)/responsible-ai/page'
import CookiePreferencesPage from '@/app/(main)/cookie-preferences/page'
import LegalIndexPage from '@/app/(main)/legal/page'
import PrivacyPolicyPage from '@/app/(main)/privacy/page'
import { LEGAL_LINKS } from '@/lib/footer-links'

/** Text can be split across elements by inline markup; match on the document's text. */
function says(pattern: RegExp) {
  expect(screen.getAllByText(pattern).length).toBeGreaterThan(0)
}

describe('the Site Terms', () => {
  beforeEach(() => {
    render(<SiteTermsPage />)
  })

  it('separates itself from the account agreement, and says which wins', () => {
    says(/apply whether or not you hold an account/i)
    says(/the Terms &amp;? ?Conditions prevail|Terms & Conditions prevail/i)
  })

  it('disclaims the funding pages as an offer of securities', () => {
    says(/Nothing on this Site is an offer to sell, or a solicitation of an offer to buy/i)
    says(/No offer will be made except through documents delivered directly/i)
  })

  it('does not let a forward-looking roadmap read as a promise', () => {
    says(/They are not promises/i)
    says(/marks a capability as/i)
  })

  it('says published benchmark figures may be placeholders, and unverified', () => {
    says(/provisional/i)
    says(/No independent third-party verification/i)
  })

  it('refuses scraping for model training, whatever the robots file says', () => {
    says(/to train or evaluate a\s+machine-learning model/i)
  })

  it('protects a security researcher who reports before disclosing', () => {
    says(/will not\s+pursue a researcher who follows this/i)
  })
})

describe('the License', () => {
  beforeEach(() => {
    render(<LicensePage />)
  })

  it('says plainly that this is access and not a sale', () => {
    says(/What we sell is access, not software/i)
    says(/Nothing you buy transfers ownership/i)
  })

  it('names the shape of the individual grant', () => {
    says(/non-transferable/i)
    says(/One person, one account/i)
  })

  it('says a seat cannot be shared or rotated', () => {
    says(/two people may never share one/i)
    says(/rotated between people/i)
  })

  it('licenses nothing that cannot be bought today', () => {
    says(/The API is not open/i)
    says(/No plan delivers weights/i)
  })

  it('claims no ownership of the output, and says why that is not exclusivity', () => {
    says(/We claim no ownership of what ChatRestore writes back to you/i)
    says(/Output is not unique/i)
  })

  it('does not promise what the training pipeline contradicts', () => {
    says(/not training data unless you opt in/i)
    says(/a curator has approved them/i)
  })

  it('discloses the licences underneath: the base model and the public-domain Scripture', () => {
    says(/Qwen3\.6-35B-A3B/i)
    says(/Apache License 2\.0/i)
    says(/World English Bible/i)
  })

  it('withholds the brand', () => {
    says(/you may not use the marks in your own product\s+name/i)
  })
})

describe('the Responsible AI Policy', () => {
  beforeEach(() => {
    render(<ResponsibleAiPage />)
  })

  it('leads with what ChatRestore is not, and where to go in danger', () => {
    says(/not a licensed therapist/i)
    says(/contact your local emergency number or a crisis line now/i)
  })

  it('separates what ships from what is only in development', () => {
    says(/What is not shipped/i)
    says(/in development/i)
  })

  it('says the safety decision is not the model, and is never paywalled', () => {
    says(/A deterministic classifier runs in front of it/i)
    says(/never a paid feature and will never sit behind a paywall/i)
  })

  it('forbids the model deciding money, access or membership', () => {
    says(/Decide a refund, a dispute between a buyer and a seller, or a payout/i)
    says(/Deny you access to the Service, or set your price/i)
    says(/Every escalation is reviewed by a person/i)
  })

  it('admits the published figures are placeholders, and unverified', () => {
    says(/provisional placeholders/i)
    says(/Independent verification/i)
    says(/rather publish an empty column than a number nobody ran/i)
  })

  it('states the limitations including its own doctrinal position', () => {
    says(/It can be confidently wrong/i)
    says(/It has a position/i)
    says(/Safety detection is imperfect in both directions/i)
  })

  it('forbids using the model against another person', () => {
    says(/to build a case against a spouse, to coerce/i)
  })
})

describe('the Cookie Preferences page', () => {
  beforeEach(() => {
    render(<CookiePreferencesPage />)
  })

  it('explains the absence of a banner rather than faking a consent panel', () => {
    says(/no cookie banner on MyVow and no panel of switches/i)
    says(/Why there is nothing to consent to/i)
  })

  it('names the cookies it actually sets', () => {
    says(/next-auth\.session-token/)
    says(/myvow_device/)
    says(/myvow_roadmap/)
  })

  it('gives the real control over the one optional cookie', () => {
    says(/reset your password/i)
    says(/revokes/i)
  })

  it('rules out the categories that would need consent', () => {
    says(/No analytics cookies/i)
    says(/No advertising or cross-site tracking cookies/i)
    says(/No third-party captcha cookie/i)
  })

  it('says what refusing cookies costs, without overstating it', () => {
    says(/makes\s+sign-in impossible/i)
    says(/needs\s+no cookies at all/i)
  })

  it('promises to become a set of switches if that ever changes', () => {
    says(/we will ask for your consent\s+before setting it/i)
  })
})

describe('the Legal hub', () => {
  beforeEach(() => {
    render(<LegalIndexPage />)
  })

  it('links every policy in the footer list', () => {
    for (const link of LEGAL_LINKS) {
      if (link.href === '/legal') continue
      const anchors = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
      expect(anchors).toContain(link.href)
    }
  })

  it('names the operating entity and its mission lock', () => {
    says(/MyVow Global Tech Corporation/i)
    says(/mission-locked/i)
  })

  it('routes a reader to the right mailbox instead of one catch-all address', () => {
    says(/privacy@myvow\.online/i)
    says(/support@myvow\.online/i)
    says(/A security vulnerability, before you disclose it anywhere else/i)
  })

  it('does not dress the ask-us-first request up as a waiver of rights', () => {
    says(/It is a\s+request, not a waiver/i)
  })
})

describe('the Privacy Policy, after this revision', () => {
  beforeEach(() => {
    render(<PrivacyPolicyPage />)
  })

  it('no longer claims a reCAPTCHA cookie it never set', () => {
    // The only reCAPTCHA anywhere in this repository was this sentence. The
    // captcha is self-hosted and proof-of-work based, which the same policy
    // said two sections further down -- so the page contradicted itself and
    // named a third party that receives nothing.
    expect(screen.queryByText(/reCAPTCHA/i)).toBeNull()
    says(/self-hosted and proof-of-work based/i)
  })

  it('lists the cookies it used to omit', () => {
    says(/myvow_device/)
    says(/myvow_roadmap/)
    says(/remember this device/i)
  })

  it('states the California deadlines as well as the GDPR one', () => {
    says(/Within 10 business days/i)
    says(/Within 45 calendar days/i)
    says(/Within one month/i)
  })

  it('addresses the CPRA rights it had left out', () => {
    says(/limit our use of sensitive personal information/i)
    says(/Global Privacy Control/i)
    says(/An authorised agent/i)
    says(/No financial incentive/i)
  })

  it('reaches the policies published alongside it', () => {
    const anchors = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    for (const href of ['/license', '/responsible-ai', '/cookie-preferences', '/legal']) {
      expect(anchors).toContain(href)
    }
  })
})
