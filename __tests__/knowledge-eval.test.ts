import {
  attributionAccuracy,
  citationAccuracy,
  CORRECTNESS_GATES,
  evaluateQualityGates,
  mrr,
  parseEvalSet,
  QUALITY_GATES,
  recallAt,
  rejectedCitationRate,
  type EvalResult,
  type EvalSet,
} from '@/lib/knowledge/eval'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

/**
 * The metrics, and specifically the ways each one can be made to look better
 * than it is.
 *
 * Every test below that says REGRESSION names a definition choice that would
 * inflate a number. They are not pedantry: an evaluation harness whose numbers
 * drift upward for free is worse than no harness, because it retires the
 * question of whether the system actually works.
 */
function set(questions: Array<{ id: string; relevant: string[] }>): EvalSet {
  return {
    placeholder: false,
    authoredBy: 'Test author',
    tradition: 'Test tradition',
    questions: questions.map((q) => ({
      id: q.id,
      ownerId: 'owner-1',
      question: `Question ${q.id}?`,
      relevantChunkIds: q.relevant,
    })),
  }
}

function result(questionId: string, retrieved: string[], over: Partial<EvalResult> = {}): EvalResult {
  return { questionId, retrievedChunkIds: retrieved, ...over }
}

describe('recallAt', () => {
  it('scores the share of answering passages found in the top k', () => {
    const s = set([{ id: 'q1', relevant: ['a', 'b'] }])
    expect(recallAt(5, [result('q1', ['a', 'x', 'b'])], s)).toBe(1)
    expect(recallAt(5, [result('q1', ['a', 'x', 'y'])], s)).toBe(0.5)
    expect(recallAt(5, [result('q1', ['x', 'y'])], s)).toBe(0)
  })

  it('honours k', () => {
    const s = set([{ id: 'q1', relevant: ['a', 'b'] }])
    expect(recallAt(1, [result('q1', ['a', 'b'])], s)).toBe(0.5)
    expect(recallAt(2, [result('q1', ['a', 'b'])], s)).toBe(1)
  })

  // Pooling hits across questions lets one question with twelve answering
  // passages outweigh eleven questions with one each, so a system that only
  // does well on verbose questions reports as good overall.
  it('REGRESSION: averages per question rather than pooling hits', () => {
    const s = set([
      { id: 'wide', relevant: ['a', 'b', 'c', 'd'] },
      { id: 'narrow', relevant: ['z'] },
    ])
    const results = [result('wide', ['a', 'b', 'c', 'd']), result('narrow', ['x'])]
    // Pooled would be 4/5 = 0.8. Per question it is (1.0 + 0.0) / 2.
    expect(recallAt(10, results, s)).toBe(0.5)
  })

  // A question with no answer in the corpus is a real case to measure, but
  // counting it as a hit would let a set of unanswerable questions score 100%.
  it('REGRESSION: excludes a question with no answering passage rather than scoring it 1', () => {
    const s = set([
      { id: 'answerable', relevant: ['a'] },
      { id: 'unanswerable', relevant: [] },
    ])
    const results = [result('answerable', ['x']), result('unanswerable', ['x'])]
    expect(recallAt(10, results, s)).toBe(0)
  })

  // Null, not zero: nothing to average is a different statement from averaging
  // to nothing, and the gate reports one as unmeasured and the other as failed.
  it('REGRESSION: returns null when there is nothing to average', () => {
    expect(recallAt(10, [], set([{ id: 'q1', relevant: ['a'] }]))).toBeNull()
    expect(recallAt(10, [result('q1', ['a'])], set([{ id: 'q1', relevant: [] }]))).toBeNull()
  })

  it('ignores a result for a question not in the set', () => {
    expect(recallAt(10, [result('ghost', ['a'])], set([{ id: 'q1', relevant: ['a'] }]))).toBeNull()
  })

  it('refuses a k below 1 rather than dividing by a slice of nothing', () => {
    expect(() => recallAt(0, [], set([]))).toThrow(/k >= 1/)
  })
})

describe('mrr', () => {
  it('scores the reciprocal rank of the first answering passage', () => {
    const s = set([{ id: 'q1', relevant: ['b'] }])
    expect(mrr([result('q1', ['b', 'x'])], s)).toBe(1)
    expect(mrr([result('q1', ['x', 'b'])], s)).toBe(0.5)
    expect(mrr([result('q1', ['x', 'y', 'b'])], s)).toBeCloseTo(1 / 3, 12)
  })

  // Unlike recall, a complete miss is a result here: excluding it would let a
  // system answering two questions brilliantly and eight not at all report the
  // same MRR as one answering all ten well.
  it('REGRESSION: scores a complete miss as 0 rather than excluding it', () => {
    const s = set([{ id: 'hit', relevant: ['a'] }, { id: 'miss', relevant: ['z'] }])
    const results = [result('hit', ['a']), result('miss', ['x', 'y'])]
    expect(mrr(results, s)).toBe(0.5)
  })

  it('returns null with nothing to average', () => {
    expect(mrr([], set([]))).toBeNull()
  })
})

describe('citationAccuracy', () => {
  it('scores over citations, not over answers', () => {
    const results = [
      result('q1', [], { citations: ['A 1:1', 'B 2:2'], rejectedCitations: ['B 2:2'] }),
      result('q2', [], { citations: ['C 3:3'], rejectedCitations: [] }),
    ]
    // Two of three citations stood. Per answer it would be one of two.
    expect(citationAccuracy(results)).toBeCloseTo(2 / 3, 12)
  })

  // Citing nothing is not a citation error, but counting it as a success lets
  // a system that never cites anything score 100%.
  it('REGRESSION: returns null rather than 1 when nothing was cited', () => {
    expect(citationAccuracy([result('q1', []), result('q2', [])])).toBeNull()
    expect(citationAccuracy([])).toBeNull()
  })

  it('scores a clean run as 1', () => {
    expect(citationAccuracy([result('q1', [], { citations: ['A 1:1'] })])).toBe(1)
  })
})

describe('attributionAccuracy', () => {
  it('scores attributions against the sources retrieval supplied', () => {
    const results = [
      result('q1', [], { suppliedSources: ['"A" by X'], attributedSources: ['"A" by X'] }),
      result('q2', [], { suppliedSources: ['"B" by Y'], attributedSources: ['"Invented" by Z'] }),
    ]
    expect(attributionAccuracy(results)).toBe(0.5)
  })

  // 100% by construction today, because the schema narrows attribution to an
  // enum. That is a claim about a schema which could be loosened in one line,
  // which is why the number is watched rather than assumed.
  it('scores a turn that attributed nothing as unmeasured', () => {
    expect(attributionAccuracy([result('q1', [], { suppliedSources: ['"A" by X'] })])).toBeNull()
  })
})

describe('rejectedCitationRate', () => {
  it('scores the share of answers in which a citation was rejected', () => {
    const results = [
      result('q1', [], { rejectedCitations: ['A 1:1'] }),
      result('q2', [], { rejectedCitations: [] }),
      result('q3', []),
      result('q4', []),
    ]
    expect(rejectedCitationRate(results)).toBe(0.25)
  })

  it('returns null with no answers', () => {
    expect(rejectedCitationRate([])).toBeNull()
  })
})

describe('evaluateQualityGates', () => {
  // The one-line mistake this function exists to prevent: `(value ?? 1) >=
  // gate`, which turns an unmeasured system into a green one.
  it('REGRESSION: reports an unmeasured metric as unmeasured, never as met', () => {
    const verdicts = evaluateQualityGates({ 'Recall@10': null }, { placeholder: false })
    const recall = verdicts.find((v) => v.metric === 'Recall@10')
    expect(recall?.status).toBe('not_measured')
    expect(verdicts.some((v) => v.status === 'met')).toBe(false)
  })

  // A committed example set gets run, produces numbers, and the numbers get
  // quoted. So a placeholder set measures nothing, whatever it contains.
  it('REGRESSION: refuses to score a placeholder set even when it has numbers', () => {
    const verdicts = evaluateQualityGates(
      { 'Recall@10': 1, 'Citation correctness': 1, 'Ingestion jobs succeeding': 1 },
      { placeholder: true }
    )
    expect(verdicts.every((v) => v.status === 'not_measured')).toBe(true)
    for (const v of verdicts) {
      if (v.status === 'not_measured') expect(v.reason).toMatch(/placeholder/)
    }
  })

  it('distinguishes met from missed on real numbers', () => {
    const verdicts = evaluateQualityGates(
      { 'Recall@10': 0.95, 'Citation correctness': 0.9, 'Ingestion jobs succeeding': 0.99 },
      { placeholder: false }
    )
    expect(verdicts.find((v) => v.metric === 'Recall@10')?.status).toBe('met')
    expect(verdicts.find((v) => v.metric === 'Citation correctness')?.status).toBe('missed')
  })

  it('treats the threshold as inclusive', () => {
    const verdicts = evaluateQualityGates({ 'Recall@10': 0.9 }, { placeholder: false })
    expect(verdicts.find((v) => v.metric === 'Recall@10')?.status).toBe('met')
  })
})

/**
 * The correctness gates, bound to the suites that prove them.
 *
 * "Zero cross-owner leaks" is not enforced by hoping somebody keeps the
 * isolation suite around. CI runs the suites; this asserts they still exist.
 * Deleting the suite that proves a gate now breaks the build as loudly as
 * breaking the property it proved.
 */
describe('the correctness gates name suites that exist', () => {
  it('REGRESSION: every gate points at a suite on disk', () => {
    const missing: string[] = []
    for (const { gate, suites } of CORRECTNESS_GATES) {
      for (const suite of suites) {
        if (!existsSync(join(process.cwd(), suite))) missing.push(`${gate} -> ${suite}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('gives every gate at least one suite', () => {
    for (const { gate, suites } of CORRECTNESS_GATES) {
      expect(suites.length).toBeGreaterThan(0)
      expect(gate.length).toBeGreaterThan(0)
    }
  })

  // The doc is what a reader trusts; the constants are what runs. A threshold
  // that differs between them means one of the two is lying.
  it('REGRESSION: the documented thresholds match the ones that run', () => {
    const doc = readFileSync(join(process.cwd(), 'docs/knowledge-platform-eval.md'), 'utf8')
    for (const { metric, atLeast } of QUALITY_GATES) {
      const percent = `${Math.round(atLeast * 100)}%`
      expect(doc).toContain(metric)
      expect(doc).toMatch(new RegExp(`${metric.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*${percent}`))
    }
    for (const { gate } of CORRECTNESS_GATES) {
      expect(doc).toContain(gate.split(':')[0])
    }
  })
})

/**
 * What the harness refuses to call evaluation data.
 *
 * Every refusal here exists because of a social failure mode rather than a
 * technical one: a committed example set gets run, produces numbers, and the
 * numbers get quoted in a conversation where nobody remembers where they came
 * from. A set that cannot say who wrote it is not evidence about anything.
 */
describe('parseEvalSet', () => {
  const valid = {
    placeholder: false,
    authoredBy: 'A Person, elder',
    tradition: 'Churches of Christ',
    questions: [
      { id: 'q1', ownerId: 'o1', question: 'What?', relevantChunkIds: ['c1'] },
    ],
  }

  it('accepts a set that says who wrote it', () => {
    expect(parseEvalSet(valid).questions).toHaveLength(1)
  })

  // Not defaulted to false. A set that forgot to say would be scored as real
  // data, which is the one mistake this field exists to prevent.
  it('REGRESSION: refuses a set that does not say whether it is a placeholder', () => {
    expect(() => parseEvalSet({ ...valid, placeholder: undefined })).toThrow(/placeholder/)
  })

  it('REGRESSION: refuses a set with no author or no tradition', () => {
    expect(() => parseEvalSet({ ...valid, authoredBy: '  ' })).toThrow(/who authored it/)
    expect(() => parseEvalSet({ ...valid, tradition: '' })).toThrow(/which tradition/)
  })

  it('refuses a set with no questions', () => {
    expect(() => parseEvalSet({ ...valid, questions: [] })).toThrow(/no questions/)
  })

  it('names the question that is malformed', () => {
    expect(() =>
      parseEvalSet({
        ...valid,
        questions: [{ id: 'q7', ownerId: 'o1', question: 'What?' }],
      })
    ).toThrow(/q7/)
  })

  // Results are matched to questions by id, so a duplicate silently drops one
  // question's score instead of failing.
  it('REGRESSION: refuses a duplicate question id', () => {
    expect(() =>
      parseEvalSet({ ...valid, questions: [valid.questions[0], valid.questions[0]] })
    ).toThrow(/appears twice/)
  })

  it('refuses something that is not an object at all', () => {
    expect(() => parseEvalSet(null)).toThrow(/not an object/)
    expect(() => parseEvalSet('a set')).toThrow()
  })
})

/**
 * The committed example set must stay a placeholder.
 *
 * It exists to show the shape. If someone fills it in with real ids and flips
 * the flag, it becomes a question set authored inside this repository, which is
 * the thing docs/knowledge-platform-eval.md says measures nothing.
 */
describe('the example set', () => {
  it('REGRESSION: is marked as a placeholder and parses', () => {
    const raw = JSON.parse(
      readFileSync(join(process.cwd(), 'docs/examples/eval-set.example.json'), 'utf8')
    )
    const set = parseEvalSet(raw)
    expect(set.placeholder).toBe(true)
    expect(set.questions.length).toBeGreaterThan(0)
  })
})
