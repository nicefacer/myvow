/**
 * The rights gate for contributed material.
 *
 * These are the tests that matter most in the subsystem. Everything else
 * decides where a sermon is in a pipeline; this decides whether MyVow may use
 * somebody's work at all, and whether the record of their saying so is worth
 * anything.
 */
import {
  buildGrantTerms,
  creditLineFor,
  GRANT_TERMS_VERSION,
  grantInForce,
  INDEX_AND_QUOTE_ONLY,
  NO_PERMISSIONS,
  PERMISSION_COPY,
  permits,
  suggestAttribution,
  validateGrant,
  type GrantPermissions,
  type LiveGrant,
} from '@/lib/knowledge/permission-grant'
import { hashTerms } from '@/lib/pricing/rosca'

const BASE = {
  contributorName: 'Central Church of Christ',
  denominationName: 'Churches of Christ',
  resourceTitle: 'The Cost of Discipleship',
  authorNames: ['Marshall Keeble'],
  licenseKind: 'PERMISSION_GRANTED' as const,
  rightsBasis: 'ESTATE_PERMISSION' as const,
  permissions: INDEX_AND_QUOTE_ONLY,
  attributionText: 'Marshall Keeble, 1953, courtesy of Central Church of Christ',
}

function validate(overrides: Partial<Parameters<typeof validateGrant>[0]> = {}) {
  const termsText = overrides.termsText ?? buildGrantTerms(BASE)
  return validateGrant({
    termsText,
    termsHash: overrides.termsHash ?? hashTerms(termsText),
    acknowledged: overrides.acknowledged ?? true,
    grantedByName: overrides.grantedByName ?? 'J. Carter',
    permissions: overrides.permissions ?? INDEX_AND_QUOTE_ONLY,
  })
}

describe('NO_PERMISSIONS', () => {
  // The default is the whole safety property of this subsystem: a grant that
  // is silent permits nothing. If a permission is ever added to the type
  // without being added here, this fails rather than defaulting to true by
  // being undefined.
  it('has every permission off, and one entry per permission', () => {
    const values = Object.values(NO_PERMISSIONS)
    expect(values).not.toHaveLength(0)
    expect(values.every((v) => v === false)).toBe(true)
    expect(Object.keys(NO_PERMISSIONS).sort()).toEqual(Object.keys(PERMISSION_COPY).sort())
  })

  it('REGRESSION: the starting point never includes training', () => {
    expect(INDEX_AND_QUOTE_ONLY.allowModelTraining).toBe(false)
    expect(INDEX_AND_QUOTE_ONLY.allowCommercialUse).toBe(false)
    expect(INDEX_AND_QUOTE_ONLY.allowRedistribution).toBe(false)
  })
})

describe('PERMISSION_COPY', () => {
  // The copy IS the consent. A contributor who ticks "use it to train the
  // model" without being told that a trained model cannot unlearn has not been
  // told the one thing about that box that matters.
  it('warns that training cannot be undone', () => {
    expect(PERMISSION_COPY.allowModelTraining.detail).toMatch(/cannot be undone/i)
    expect(PERMISSION_COPY.allowModelTraining.detail).toMatch(/unlearn/i)
  })

  it('says indexing is the precondition for the rest', () => {
    expect(PERMISSION_COPY.allowIndexing.detail).toMatch(/nothing else/i)
  })
})

describe('buildGrantTerms', () => {
  it('names the contributor, the author, the title and the corpus', () => {
    const terms = buildGrantTerms(BASE)
    expect(terms).toContain('Central Church of Christ')
    expect(terms).toContain('Marshall Keeble')
    expect(terms).toContain('The Cost of Discipleship')
    expect(terms).toContain('Churches of Christ')
  })

  // The substance has to survive any rewrite by counsel. Wording may change --
  // which changes the hash and must bump the version -- but a grant that did
  // not state these six things would not be the grant this product describes.
  it('states the rights basis, the licence, the uses, the credit, the no-tracking promise, withdrawal and indemnity', () => {
    const terms = buildGrantTerms(BASE)
    expect(terms).toMatch(/estate or family/i)
    expect(terms).toMatch(/copyright of its owner/i)
    expect(terms).toMatch(/and nothing else/i)
    expect(terms).toMatch(/credit it as/i)
    expect(terms).toMatch(/will not tell the contributor who asked/i)
    expect(terms).toMatch(/withdrawal/i)
    expect(terms).toMatch(/indemnif/i)
  })

  // Both halves, because the record has to show what was refused as well as
  // what was allowed. A grant listing only the permissions granted cannot
  // later answer "did they say no to training, or were they never asked?"
  it('states the permissions NOT granted as well as those granted', () => {
    const terms = buildGrantTerms(BASE)
    expect(terms).toMatch(/NO {3}Do not use it to train any model\./)
    expect(terms).toMatch(/YES {2}Index the text so it can be found\./)
  })

  it('is deterministic, so the hash is stable', () => {
    expect(buildGrantTerms(BASE)).toBe(buildGrantTerms(BASE))
  })

  // Two grants differing only in a permission must differ in their text, or
  // the hash would vouch for wording that said something else.
  it('REGRESSION: changing one permission changes the wording and so the hash', () => {
    const withTraining = buildGrantTerms({
      ...BASE,
      permissions: { ...BASE.permissions, allowModelTraining: true },
    })
    expect(withTraining).not.toBe(buildGrantTerms(BASE))
    expect(hashTerms(withTraining)).not.toBe(hashTerms(buildGrantTerms(BASE)))
  })

  it('carries its version, so old records keep the wording they were agreed against', () => {
    expect(buildGrantTerms(BASE)).toContain(`version ${GRANT_TERMS_VERSION}`)
  })
})

describe('validateGrant', () => {
  it('accepts a ticked box with a matching hash and a named grantor', () => {
    expect(validate().status).toBe('ACCEPTED')
  })

  it('REGRESSION: rejects when the box was not ticked', () => {
    const result = validate({ acknowledged: false })
    expect(result.status).toBe('REJECTED')
    if (result.status === 'REJECTED') expect(result.reason).toMatch(/tick/i)
  })

  // Guards a client posting wording other than what it displayed. Without
  // this the stored "evidence" would be whatever the client chose to send.
  it('REGRESSION: rejects when the hash does not match the text', () => {
    const result = validate({ termsHash: 'deadbeef'.repeat(8) })
    expect(result.status).toBe('REJECTED')
    if (result.status === 'REJECTED') expect(result.reason).toMatch(/match|displayed/i)
  })

  // "Granted by admin" records nothing about who agreed, which is the entire
  // purpose of keeping the row.
  it('REGRESSION: rejects an unnamed grantor', () => {
    const result = validate({ grantedByName: '   ' })
    expect(result.status).toBe('REJECTED')
    if (result.status === 'REJECTED') expect(result.reason).toMatch(/name/i)
  })

  // An all-false grant means material nobody may read. Almost always an
  // unfinished form, so it is refused with an explanation rather than stored
  // as a resource that silently does nothing.
  it('REGRESSION: rejects a grant that permits nothing', () => {
    const termsText = buildGrantTerms({ ...BASE, permissions: NO_PERMISSIONS })
    const result = validateGrant({
      termsText,
      termsHash: hashTerms(termsText),
      acknowledged: true,
      grantedByName: 'J. Carter',
      permissions: NO_PERMISSIONS,
    })
    expect(result.status).toBe('REJECTED')
    if (result.status === 'REJECTED') expect(result.reason).toMatch(/permits nothing/i)
  })

  // The database refuses this too (a CHECK constraint). Refusing it here as
  // well means the contributor gets a sentence instead of a 500.
  it('REGRESSION: rejects quotation without indexing', () => {
    const permissions: GrantPermissions = {
      ...NO_PERMISSIONS,
      allowQuotation: true,
      allowFullTextDisplay: true,
    }
    const termsText = buildGrantTerms({ ...BASE, permissions })
    const result = validateGrant({
      termsText,
      termsHash: hashTerms(termsText),
      acknowledged: true,
      grantedByName: 'J. Carter',
      permissions,
    })
    expect(result.status).toBe('REJECTED')
    if (result.status === 'REJECTED') expect(result.reason).toMatch(/indexed/i)
  })
})

describe('grantInForce and permits', () => {
  const live: LiveGrant = {
    ...INDEX_AND_QUOTE_ONLY,
    embargoUntil: null,
    expiresAt: null,
    attributionRequired: true,
    attributionText: 'Marshall Keeble, courtesy of Central',
  }
  const at = (iso: string) => new Date(iso)

  it('is in force with no window', () => {
    expect(grantInForce(live, at('2026-11-14T00:00:00Z'))).toBe(true)
  })

  it('REGRESSION: an embargoed grant permits nothing before the date', () => {
    const embargoed = { ...live, embargoUntil: at('2027-01-01T00:00:00Z') }
    expect(grantInForce(embargoed, at('2026-11-14T00:00:00Z'))).toBe(false)
    expect(permits(embargoed, 'allowIndexing', at('2026-11-14T00:00:00Z'))).toBe(false)
    // And lifts by itself, with nobody having to remember.
    expect(permits(embargoed, 'allowIndexing', at('2027-01-02T00:00:00Z'))).toBe(true)
  })

  it('REGRESSION: an expired grant permits nothing, including a ticked permission', () => {
    const expired = { ...live, expiresAt: at('2026-01-01T00:00:00Z') }
    expect(expired.allowQuotation).toBe(true)
    expect(permits(expired, 'allowQuotation', at('2026-11-14T00:00:00Z'))).toBe(false)
  })

  it('at exactly the embargo it has lifted; at exactly the expiry it has not expired', () => {
    const moment = at('2026-06-01T00:00:00Z')
    expect(grantInForce({ ...live, embargoUntil: moment }, moment)).toBe(true)
    expect(grantInForce({ ...live, expiresAt: moment }, moment)).toBe(true)
  })

  // The function exists so no caller can read a boolean without the window
  // check. A missing grant is not permission.
  it('REGRESSION: no grant permits nothing', () => {
    expect(permits(null, 'allowIndexing')).toBe(false)
    expect(permits(null, 'allowModelTraining')).toBe(false)
  })

  it('never lets one permission imply another', () => {
    expect(permits(live, 'allowModelTraining')).toBe(false)
    expect(permits(live, 'allowCommercialUse')).toBe(false)
    expect(permits(live, 'allowRedistribution')).toBe(false)
  })
})

describe('creditLineFor', () => {
  const grant: LiveGrant = {
    ...INDEX_AND_QUOTE_ONLY,
    embargoUntil: null,
    expiresAt: null,
    attributionRequired: true,
    attributionText: 'Marshall Keeble, courtesy of Central',
  }

  it('returns the stored line, not a rebuilt one', () => {
    expect(creditLineFor(grant)).toBe('Marshall Keeble, courtesy of Central')
  })

  it('returns null when attribution is not required', () => {
    expect(creditLineFor({ ...grant, attributionRequired: false })).toBeNull()
  })

  // A required credit line that renders blank is worse than none: the use
  // would look properly attributed on the contributor's report.
  it('REGRESSION: returns null rather than whitespace', () => {
    expect(creditLineFor({ ...grant, attributionText: '   ' })).toBeNull()
  })

  it('returns null with no grant', () => {
    expect(creditLineFor(null)).toBeNull()
  })
})

describe('suggestAttribution', () => {
  it("prefers the contributor's own wording outright", () => {
    expect(
      suggestAttribution({
        authorNames: ['Marshall Keeble'],
        contributorName: 'Central',
        contributorPreferred: 'Courtesy of the Central archive',
      })
    ).toBe('Courtesy of the Central archive')
  })

  // The author wrote it; the contributor is why anyone can read it. Both
  // appear, in that order.
  it('names the author first and the contributor second', () => {
    const line = suggestAttribution({
      authorNames: ['Marshall Keeble'],
      contributorName: 'Central Church of Christ',
      issuedOn: new Date('1953-04-12T00:00:00Z'),
    })
    expect(line).toBe('Marshall Keeble, 1953, courtesy of Central Church of Christ')
  })

  it('still produces a usable line with no author named', () => {
    expect(suggestAttribution({ authorNames: [], contributorName: 'Central' })).toBe(
      'courtesy of Central'
    )
  })

  it('stays within the column width', () => {
    const line = suggestAttribution({
      authorNames: ['A'.repeat(400)],
      contributorName: 'B'.repeat(400),
    })
    expect(line.length).toBeLessThanOrEqual(300)
  })
})
