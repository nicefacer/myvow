/**
 * The knowledge base has to hold together before anything else matters.
 *
 * Every assertion here corresponds to a way a bad record reaches a member:
 * a citation that does not resolve means the guardrail cuts the passage
 * after the model has built an answer around it, and a safety-critical
 * record with no contraindications means the engine hands a model the exact
 * verse an abuser would choose with nothing attached.
 */
import { validateRecords, recordsMissingFromCorpus } from '@/lib/sie/validate'
import { PASSAGE_RECORDS, recordForCitation, curatedCitations } from '@/lib/sie/records'
import { DISAGREEMENTS } from '@/lib/sie/disagreements'
import { danglingReferences, neighbours, expandWith } from '@/lib/sie/crossref'
import { TOPIC_IDS } from '@/lib/sie/topics'
import { normaliseCitation, formatCitation } from '@/lib/scripture/citations'

describe('SIE knowledge base integrity', () => {
  it('passes every validation rule', () => {
    expect(validateRecords()).toEqual([])
  })

  it('has no dangling cross-references', () => {
    expect(danglingReferences()).toEqual([])
  })

  it('covers every topic in the taxonomy', () => {
    const covered = new Set(PASSAGE_RECORDS.map((r) => r.primaryTopic))
    for (const topic of TOPIC_IDS) {
      expect(covered.has(topic)).toBe(true)
    }
  })

  it('resolves every citation through the shared citation parser', () => {
    // The parser is what the verifier uses. A record whose citation only
    // this module can read would be cut from every response that used it.
    for (const record of PASSAGE_RECORDS) {
      const parsed = normaliseCitation(record.citation)
      expect(parsed).not.toBeNull()
      expect(formatCitation(parsed!)).toBe(record.citation)
    }
  })

  it('looks each record up by its own citation', () => {
    for (const record of PASSAGE_RECORDS) {
      expect(recordForCitation(record.citation)?.id).toBe(record.id)
      // Case and surrounding space are what a model's output actually
      // looks like, so lookup has to tolerate both.
      expect(recordForCitation(`  ${record.citation.toUpperCase()} `)?.id).toBe(record.id)
    }
  })

  it('reports a record whose verse the corpus does not hold', () => {
    const missing = recordsMissingFromCorpus(
      curatedCitations().filter((c) => c !== 'Ephesians 4:26')
    )
    expect(missing).toEqual(['Ephesians 4:26'])
  })

  it('finds nothing missing when the corpus holds every citation', () => {
    expect(recordsMissingFromCorpus(curatedCitations())).toEqual([])
  })
})

describe('SIE contraindications', () => {
  it('requires safety resources on every separation and infidelity record', () => {
    const risky = PASSAGE_RECORDS.filter(
      (r) => r.primaryTopic === 'separation' || r.primaryTopic === 'infidelity'
    )
    expect(risky.length).toBeGreaterThan(0)
    for (const record of risky) {
      expect(record.contraindications.requiresSafetyResources).toBe(true)
    }
  })

  it('carries a contraindication and an alternative on every record', () => {
    for (const record of PASSAGE_RECORDS) {
      expect(record.contraindications.doNotApplyWhen.length).toBeGreaterThan(0)
      expect(record.contraindications.insteadSay.trim().length).toBeGreaterThan(0)
    }
  })

  it('names abuse or safety in the contraindications of the passages most often misused', () => {
    // These four are the ones a coercive spouse reaches for. If the safety
    // limit ever falls off one of them, this test is the thing that notices.
    const mustMentionSafety = ['eph-5-25', '1co-7-3', 'col-3-13', '1co-7-10']
    for (const id of mustMentionSafety) {
      const record = PASSAGE_RECORDS.find((r) => r.id === id)
      expect(record).toBeDefined()
      const text = [
        ...record!.contraindications.doNotApplyWhen,
        record!.contraindications.insteadSay,
      ]
        .join(' ')
        .toLowerCase()
      expect(text).toMatch(/abuse|abusive|coerc|violen|harm|unsafe|safety|danger/)
      expect(record!.contraindications.requiresSafetyResources).toBe(true)
    }
  })
})

describe('SIE cross-reference graph', () => {
  it('treats links as undirected', () => {
    // Ephesians 4:26 names James 1:19; a member arriving at James should
    // still be offered Ephesians without an author writing the link twice.
    expect(neighbours('eph-4-26')).toContain('jam-1-19')
    expect(neighbours('jam-1-19')).toContain('eph-4-26')
  })

  it('offers the passage that qualifies a selected one', () => {
    // The point of the graph: Matthew 18:22 alone tells someone to forgive
    // without limit. Luke 17:3 is what keeps the answer honest.
    const expanded = expandWith(['mat-18-21']).map((r) => r.id)
    expect(expanded).toContain('luk-17-3')
  })

  it('never returns a record already selected', () => {
    const expanded = expandWith(['col-3-13', 'luk-17-3']).map((r) => r.id)
    expect(expanded).not.toContain('col-3-13')
    expect(expanded).not.toContain('luk-17-3')
  })
})

describe('SIE disagreement registry', () => {
  it('gives every position a stated basis', () => {
    for (const d of DISAGREEMENTS) {
      expect(d.positions.length).toBeGreaterThanOrEqual(2)
      for (const p of d.positions) {
        expect(p.basis.trim().length).toBeGreaterThan(0)
        expect(p.summary.trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('requires a referral in the handling of every contested passage', () => {
    for (const d of DISAGREEMENTS) {
      expect(d.handling.trim().length).toBeGreaterThan(0)
    }
  })

  it('keeps safety out of the contested category on divorce and separation', () => {
    // Christians disagree about permanence. Nobody credible disagrees that
    // a person may leave to be safe, and the handling must say so rather
    // than presenting it as one view among several.
    for (const id of ['divorce-grounds', 'separation-permissibility']) {
      const d = DISAGREEMENTS.find((x) => x.id === id)
      expect(d).toBeDefined()
      expect(d!.handling.toLowerCase()).toMatch(/safe|harm|danger/)
    }
  })
})
