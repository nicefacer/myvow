/**
 * @jest-environment node
 */

/**
 * The gate between "we are building a model for students" and "a student may
 * use this today".
 *
 * Both are true statements about MyVow, and a published agreement that blurs
 * them is the one failure in the K-12 pair that could actually matter: a
 * district reading a grant of student use into a document written for an adult
 * product, provisioning on the strength of it, and putting a fourteen-year-old
 * in front of a safety layer tuned for a spouse in crisis.
 *
 * So the roadmap is written down once, the grant is gated on one flag, and
 * these tests fail the build if either the gate or the sentence behind it goes
 * missing. The flag is the deployment switch -- flipping it is a product
 * decision with five preconditions attached (section A.2 of /k12-terms), not a
 * copy edit -- so the test asserts its current value too, and whoever flips it
 * has to come here and say so deliberately.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  K12_STUDENT_SERVICE_AVAILABLE,
  K12_STUDENT_SERVICE_STATUS,
} from '@/lib/k12-student-service'

const ROOT = join(__dirname, '..')
const source = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

const TERMS = 'src/app/(main)/k12-terms/page.tsx'
const DPA = 'src/app/(main)/k12-dpa/page.tsx'

describe('the K-12 student-service gate', () => {
  it('is closed: no student use is licensed yet', () => {
    expect(K12_STUDENT_SERVICE_AVAILABLE).toBe(false)
    expect(K12_STUDENT_SERVICE_STATUS).toContain('not yet available')
  })

  it.each([TERMS, DPA])('%s reads the flag rather than hard-coding the roadmap', (page) => {
    const text = source(page)
    expect(text).toContain("from '@/lib/k12-student-service'")
    expect(text).toContain('K12_STUDENT_SERVICE_AVAILABLE')
    expect(text).toContain('K12_STUDENT_SERVICE_STATUS')
  })

  it('refuses student use in the agreement while the flag is closed', () => {
    const text = source(TERMS)
    // The sentence a district's counsel needs to find, and the one a future
    // edit is most likely to drop while leaving the roadmap prose in place.
    expect(text).toContain('nothing in this agreement licenses student use')
    // Still a term of the agreement today, not just a caution.
    expect(text).toContain('Customer will not create, request or permit an account for a student')
  })

  it('names the conditions that have to be met before the flag opens', () => {
    const terms = source(TERMS)
    expect(terms).toContain('A.2 The student-facing service')
    for (const condition of [
      'A model evaluated for that audience',
      'A safety layer with age-appropriate thresholds',
      'A signed student-data rider',
      'Consent handled properly',
      'Separate accounts',
    ]) {
      expect(terms).toContain(condition)
    }
    // And the DPA says its own schedule is amended before any student is processed.
    expect(source(DPA)).toContain('before a single student uses the service')
  })

  it('claims no certification it does not hold', () => {
    const dpa = source(DPA)
    // SOC 2 and ISO 27001 may only appear as roadmap, never as held.
    expect(dpa).toContain('What is on the roadmap and not yet in hand')
    expect(dpa).toContain('today we hold none of them')
    expect(dpa).not.toMatch(/we (hold|have) (a )?(SOC 2|ISO 27001)[^.]*(report|certification)\./)
    // Same posture on accessibility in the terms.
    expect(source(TERMS)).toContain('are on our roadmap and are not done yet')
  })
})
