/**
 * The judgement queue, and the evaluation set it exports.
 *
 * A leader is shown a question a member actually asked and a pool of candidate
 * passages from their own library, and marks which ones answer it. That
 * produces `relevantChunkIds` authored by someone inside the tradition, which
 * is the one thing nobody in this repository can supply.
 *
 * The pool is the part most easily got wrong, and getting it wrong inflates
 * recall for free.
 *
 * Judging only what the system RETURNED can never reveal a passage retrieval
 * missed, because a missed passage is never put in front of anyone. Recall
 * then measures "of the passages we found and a leader liked, how many did we
 * find", which is close to 100% by construction. The standard mitigation is
 * pooling: gather candidates from every arm at a depth well beyond what the
 * system returns, so the judged pool contains passages the fused answer did
 * not. It is cheap here precisely because the three arms fail differently --
 * the keyword arm surfaces exact phrases the vector arm buries, and the
 * citation arm surfaces references neither would rank.
 *
 * It is still not perfect, and the honest statement of the limit is in
 * docs/knowledge-platform-eval.md: a passage no arm surfaces at this depth
 * stays invisible to the measurement.
 */
import { prisma } from '@/lib/prisma'
import { citationArm, keywordArm, vectorArm, type SearchArm } from '@/lib/sermons/search'
import { scriptureContextFor } from '@/lib/knowledge/tradition'
import { formatCitation, parseCitations } from '@/lib/scripture/citations'
import type { EvalSet } from '@/lib/knowledge/eval'

/**
 * How deep each arm is read when building a pool to judge.
 *
 * Far wider than a turn's six, and wider than the ten Recall@10 needs. The
 * whole purpose is to put passages in front of a judge that the answer did not
 * use, so a depth near the answer's own would defeat it.
 */
export const POOL_DEPTH_PER_ARM = 25

/** The minimum a set needs before its numbers mean anything. */
export const MIN_JUDGED_QUESTIONS = 100

/** A passage's identity for evaluation: stable across re-embedding. */
export function passageKey(documentId: string, ordinal: number): string {
  return `${documentId}:${ordinal}`
}

export function parsePassageKey(key: string): { documentId: string; ordinal: number } | null {
  const at = key.lastIndexOf(':')
  if (at <= 0) return null
  const ordinal = Number(key.slice(at + 1))
  if (!Number.isInteger(ordinal) || ordinal < 0) return null
  return { documentId: key.slice(0, at), ordinal }
}

export interface PoolCandidate {
  passageKey: string
  documentId: string
  ordinal: number
  documentTitle: string
  author: string | null
  content: string
  /** Which arms surfaced it, so a judge can see why it is here. */
  foundBy: SearchArm[]
  /** The verdict already recorded, if this question has been judged before. */
  verdict: boolean | null
}

/**
 * The candidates for one question, pooled across every arm.
 *
 * Deliberately NOT searchSermons. Two reasons, and both matter.
 *
 * Fusion would collapse the arms into one ranked list and cut it to a limit,
 * which is the pool bias this function exists to avoid. And screening would
 * remove the sentences a verifier could not vouch for -- correct for an answer
 * a member reads, wrong here, because a judge deciding whether a passage
 * answers a question should see the passage as it was written. A passage whose
 * scripture was cut might still be the right one, and hiding that from the
 * judge would quietly bias the set towards passages that happen to quote
 * cleanly.
 */
export async function poolCandidates(questionId: string): Promise<PoolCandidate[]> {
  const question = await prisma.evalQuestion.findUnique({
    where: { id: questionId },
    select: { id: true, ownerId: true, questionText: true },
  })
  if (!question) return []

  const { embedQuery } = await import('@/lib/knowledge/eval-embed')
  const queryEmbedding = await embedQuery(question.questionText)

  const scripture = await scriptureContextFor(question.ownerId)
  const citations = parseCitations(question.questionText, scripture.canon).map(formatCitation)

  const [vector, keyword, citation] = await Promise.all([
    vectorArm({ ownerId: question.ownerId, queryEmbedding, candidates: POOL_DEPTH_PER_ARM }),
    keywordArm({
      ownerId: question.ownerId,
      queryText: question.questionText,
      queryEmbedding,
      candidates: POOL_DEPTH_PER_ARM,
    }),
    citationArm({
      ownerId: question.ownerId,
      citations,
      queryEmbedding,
      candidates: POOL_DEPTH_PER_ARM,
    }),
  ])

  const byKey = new Map<string, PoolCandidate>()
  const arms: Array<{ arm: SearchArm; rows: typeof vector }> = [
    { arm: 'vector', rows: vector },
    { arm: 'keyword', rows: keyword },
    { arm: 'citation', rows: citation },
  ]

  for (const { arm, rows } of arms) {
    for (const row of rows) {
      const key = passageKey(row.sermonId, row.ordinal)
      const existing = byKey.get(key)
      if (existing) {
        if (!existing.foundBy.includes(arm)) existing.foundBy.push(arm)
        continue
      }
      byKey.set(key, {
        passageKey: key,
        documentId: row.sermonId,
        ordinal: row.ordinal,
        documentTitle: row.sermonTitle,
        author: row.author,
        content: row.content,
        foundBy: [arm],
        verdict: null,
      })
    }
  }

  const already = await prisma.evalJudgement.findMany({
    where: { questionId },
    select: { passageKey: true, relevant: true },
  })
  const verdicts = new Map(already.map((j) => [j.passageKey, j.relevant]))
  for (const candidate of byKey.values()) {
    candidate.verdict = verdicts.get(candidate.passageKey) ?? null
  }

  // Passages more than one arm found first: agreement between a semantic and a
  // lexical match is the best signal available before a person looks.
  return [...byKey.values()].sort(
    (a, b) => b.foundBy.length - a.foundBy.length || a.passageKey.localeCompare(b.passageKey)
  )
}

/**
 * Questions waiting to be judged, for one library.
 *
 * Selects the question text and never the subjectId. The column exists so a
 * withdrawal can find what to purge, not so a leader can work out who asked;
 * __tests__/eval-judging.integration.test.ts asserts it stays unselected.
 */
export async function judgingQueue(input: { ownerId: string; max?: number }) {
  return prisma.evalQuestion.findMany({
    where: { ownerId: input.ownerId, judgements: { none: {} } },
    orderBy: { capturedAt: 'asc' },
    take: input.max ?? 25,
    select: { id: true, questionText: true, capturedAt: true },
  })
}

export class EvalJudgementError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EvalJudgementError'
  }
}

/**
 * Records one verdict, or corrects an earlier one.
 *
 * An upsert rather than an insert: a leader changing their mind should replace
 * the verdict, not leave two rows disagreeing with each other about the same
 * passage.
 *
 * The cross-library check is a database trigger, so this does not repeat it.
 * What this does check is that the passage key is well formed, because a
 * malformed one would store a judgement nothing could ever match and quietly
 * shrink the set.
 */
export async function recordJudgement(input: {
  questionId: string
  passageKey: string
  relevant: boolean
  judgedByUserId: string
}): Promise<void> {
  const parsed = parsePassageKey(input.passageKey)
  if (!parsed) throw new EvalJudgementError('That passage key is not a documentId:ordinal pair.')

  await prisma.evalJudgement.upsert({
    where: {
      questionId_passageKey: { questionId: input.questionId, passageKey: input.passageKey },
    },
    create: {
      questionId: input.questionId,
      passageKey: input.passageKey,
      documentId: parsed.documentId,
      relevant: input.relevant,
      judgedByUserId: input.judgedByUserId,
    },
    update: {
      relevant: input.relevant,
      judgedByUserId: input.judgedByUserId,
      judgedAt: new Date(),
    },
  })
}

/**
 * Builds a library's evaluation set from the judgements recorded against it.
 *
 * `placeholder` is true until MIN_JUDGED_QUESTIONS questions have been judged,
 * and the harness refuses to score a placeholder set. So a set that is being
 * filled in reports NOT MEASURED rather than a number off twelve questions,
 * which is the behaviour the whole acceptance bar rests on: below a hundred,
 * one question moves Recall@10 by a full percentage point and the gate is
 * noise.
 *
 * A question judged and found to have NO relevant passage is kept, with an
 * empty list. That is a real result about the corpus, and recallAt excludes it
 * rather than scoring it, which is the honest treatment of a question the
 * library simply cannot answer.
 */
export async function exportEvalSet(ownerId: string): Promise<EvalSet> {
  const [profile, questions] = await Promise.all([
    prisma.ownerTraditionProfile.findUnique({
      where: { ownerId },
      select: { tradition: true },
    }),
    prisma.evalQuestion.findMany({
      where: { ownerId, judgements: { some: {} } },
      orderBy: { capturedAt: 'asc' },
      select: {
        id: true,
        questionText: true,
        judgements: {
          select: { passageKey: true, relevant: true, judgedBy: { select: { id: true } } },
        },
      },
    }),
  ])

  const judges = new Set<string>()
  for (const q of questions) for (const j of q.judgements) judges.add(j.judgedBy.id)

  return {
    placeholder: questions.length < MIN_JUDGED_QUESTIONS,
    // Named by count rather than by name: the set travels, and a leader's
    // identity is not something to carry into an exported file.
    authoredBy:
      judges.size === 0
        ? 'nobody yet'
        : `${judges.size} judge${judges.size === 1 ? '' : 's'} from this library`,
    tradition: profile?.tradition?.trim() || 'not stated by the library',
    questions: questions.map((q) => ({
      id: q.id,
      ownerId,
      question: q.questionText,
      relevantChunkIds: q.judgements.filter((j) => j.relevant).map((j) => j.passageKey),
    })),
  }
}
