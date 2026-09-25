import fs from 'fs'
import path from 'path'
import {
  MODEL_CLASSIFICATION,
  classifyModel,
  regionalModels,
} from '@/lib/residency/classification'

/** Every `model X {` in the schema, which is the source of truth. */
function modelsInSchema(): string[] {
  const schema = fs.readFileSync(
    path.join(process.cwd(), 'prisma', 'schema.prisma'),
    'utf8'
  )
  return [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1])
}

describe('classification completeness', () => {
  // THE test for this subsystem. Adding a model without deciding whether it
  // holds somebody's personal data becomes a build failure rather than a
  // discovery made mid-migration.
  it('REGRESSION: every model in schema.prisma is classified', () => {
    const unclassified = modelsInSchema().filter((m) => !(m in MODEL_CLASSIFICATION))
    expect(unclassified).toEqual([])
  })

  // The other direction: a renamed or deleted model must not linger in the map
  // and give a false sense of coverage.
  it('REGRESSION: every classification entry is a real model', () => {
    const models = new Set(modelsInSchema())
    const stale = Object.keys(MODEL_CLASSIFICATION).filter((m) => !models.has(m))
    expect(stale).toEqual([])
  })

  it('classifies a meaningful number of models', () => {
    // Sanity check that the schema parse actually found models rather than
    // silently matching nothing and passing both tests above.
    expect(modelsInSchema().length).toBeGreaterThan(50)
  })
})

describe('classifyModel', () => {
  it('treats records naming a person as regional', () => {
    for (const model of [
      'User',
      'UserPhi',
      'CounselingSession',
      'AiConversation',
      'JournalEntry',
      'EscrowTransaction',
      'CourseEnrollment',
      'Certificate',
      'ChurchMembership',
      // A pseudonym beside a church is still a row about a resolvable person.
      'ChurchMemberProxy',
      // Unsuppressed per-church counts: in a small congregation a count of one
      // describes somebody.
      'ChurchDashboardMetric',
      // Carries a named signer, their title, their email and the address they
      // signed from. A business contact is still a natural person.
      'BusinessAssociateAgreement',
    ]) {
      expect(classifyModel(model)).toBe('REGIONAL')
    }
  })

  it('treats curriculum and platform configuration as global', () => {
    for (const model of [
      'Course',
      'CourseModule',
      'CourseQuestion',
      'DisclosureDocument',
      'PlatformFeeSetting',
      'KnowledgeBaseArticle',
      'BoostPricing',
      'Church',
    ]) {
      expect(classifyModel(model)).toBe('GLOBAL')
    }
  })

  it('throws on a model it has never heard of', () => {
    expect(() => classifyModel('NotARealModel')).toThrow()
  })
})

describe('regionalModels', () => {
  it('returns only regional models, and a lot of them', () => {
    const regional = regionalModels()
    expect(regional).toContain('User')
    expect(regional).not.toContain('Course')
    expect(regional.length).toBeGreaterThan(20)
  })
})
