import {
  scoreObjective,
  hasPassed,
  type ScorableQuestion,
} from '@/lib/courses/scoring'

const objective = (id: string, points = 1): ScorableQuestion => ({
  id,
  kind: 'OBJECTIVE',
  points,
})
const reflection = (id: string): ScorableQuestion => ({ id, kind: 'REFLECTION', points: 0 })

describe('scoreObjective', () => {
  it('scores a perfect paper', () => {
    expect(
      scoreObjective(
        [objective('a'), objective('b')],
        [
          { questionId: 'a', isCorrect: true },
          { questionId: 'b', isCorrect: true },
        ]
      )
    ).toEqual({ pointsAwarded: 2, pointsAvailable: 2, scoreBps: 10000 })
  })

  it('scores a half paper', () => {
    expect(
      scoreObjective(
        [objective('a'), objective('b')],
        [
          { questionId: 'a', isCorrect: true },
          { questionId: 'b', isCorrect: false },
        ]
      )
    ).toEqual({ pointsAwarded: 1, pointsAvailable: 2, scoreBps: 5000 })
  })

  it('weights questions by their points', () => {
    const result = scoreObjective(
      [objective('a', 3), objective('b', 1)],
      [
        { questionId: 'a', isCorrect: true },
        { questionId: 'b', isCorrect: false },
      ]
    )
    expect(result).toEqual({ pointsAwarded: 3, pointsAvailable: 4, scoreBps: 7500 })
  })

  // The rule that keeps the AI out of pass/fail entirely.
  it('REGRESSION: reflection questions never affect the score', () => {
    const withReflection = scoreObjective(
      [objective('a'), reflection('r1'), reflection('r2')],
      [
        { questionId: 'a', isCorrect: true },
        { questionId: 'r1', isCorrect: null },
        { questionId: 'r2', isCorrect: null },
      ]
    )
    expect(withReflection).toEqual({ pointsAwarded: 1, pointsAvailable: 1, scoreBps: 10000 })
  })

  it('REGRESSION: a reflection answer marked incorrect still cannot lower the score', () => {
    // Defensive: nothing should ever write isCorrect on a reflection answer,
    // but if something did, it must not cost the couple their certificate.
    expect(
      scoreObjective(
        [objective('a'), reflection('r1')],
        [
          { questionId: 'a', isCorrect: true },
          { questionId: 'r1', isCorrect: false },
        ]
      ).scoreBps
    ).toBe(10000)
  })

  it('treats an unanswered objective question as wrong', () => {
    expect(
      scoreObjective([objective('a'), objective('b')], [{ questionId: 'a', isCorrect: true }])
    ).toEqual({ pointsAwarded: 1, pointsAvailable: 2, scoreBps: 5000 })
  })

  // A purely reflective curriculum is a legitimate design; it should not need
  // a sham quiz bolted on to be completable.
  it('a course with no objective questions scores 100%', () => {
    expect(scoreObjective([reflection('r1')], [{ questionId: 'r1', isCorrect: null }])).toEqual({
      pointsAwarded: 0,
      pointsAvailable: 0,
      scoreBps: 10000,
    })
  })

  it('ignores answers to questions that are not on the paper', () => {
    expect(
      scoreObjective(
        [objective('a')],
        [
          { questionId: 'a', isCorrect: true },
          { questionId: 'ghost', isCorrect: false },
        ]
      ).scoreBps
    ).toBe(10000)
  })

  it('rejects negative points', () => {
    expect(() => scoreObjective([objective('a', -1)], [])).toThrow()
  })
})

describe('hasPassed', () => {
  it('passes exactly at the mark', () => {
    expect(hasPassed(7000, 7000)).toBe(true)
  })

  it('fails one basis point below', () => {
    expect(hasPassed(6999, 7000)).toBe(false)
  })

  it('passes above the mark', () => {
    expect(hasPassed(10000, 7000)).toBe(true)
  })

  it('a zero pass mark passes anything', () => {
    expect(hasPassed(0, 0)).toBe(true)
  })
})
