/**
 * Reading level, computed rather than asked of a model: the Flesch-Kincaid
 * grade is arithmetic, so the reviewer reports the same number for the same
 * text every time.
 *
 * Syllables are counted with the usual English heuristic (vowel groups, a
 * silent final "e", a minimum of one). It is an estimate, as every
 * Flesch-Kincaid implementation is, and good enough to tell a coach that a
 * lesson written for "Couples" reads at a graduate level.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return 0
  if (w.length <= 3) return 1
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '')
  const groups = trimmed.match(/[aeiouy]{1,2}/g)
  return Math.max(1, groups ? groups.length : 1)
}

export type Readability = { words: number; sentences: number; grade: number }

export function readability(text: string): Readability {
  const words = text.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? []
  const sentences = Math.max(1, (text.match(/[.!?]+(?=\s|$)/g) ?? []).length)
  if (words.length === 0) return { words: 0, sentences: 0, grade: 0 }
  const syllables = words.reduce((n, w) => n + countSyllables(w), 0)
  const grade = 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59
  return { words: words.length, sentences, grade: Math.max(0, Math.round(grade * 10) / 10) }
}

/**
 * The grade a course should not exceed. General audiences: about 8th grade,
 * the level most health-literacy guidance recommends for the public.
 * Clinician-facing courses may be denser. Tunable per deployment.
 */
export function targetGrade(audience: string | null | undefined, env: NodeJS.ProcessEnv = process.env): number {
  const clinical = /clinic|counsel|therap|pastor|professional/i.test(audience ?? '')
  const raw = Number.parseFloat((clinical ? env.COURSE_READING_GRADE_PROFESSIONAL : env.COURSE_READING_GRADE_GENERAL) ?? '')
  if (Number.isFinite(raw) && raw > 0) return raw
  return clinical ? 14 : 8
}
