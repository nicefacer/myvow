/**
 * @jest-environment node
 */
import { snapshotFromTree, parseSnapshot, studentView, snapshotMediaIds, findActivity, ReleaseError } from '@/lib/course-builder/releases'

const U = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`
const MEDIA = '3f1c2b4a-1111-4222-8333-444455556666'
const note = { type: 'counsellingNote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'FACILITATOR ONLY' }] }] }
const para = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })
const question = { id: 'q1', kind: 'MULTIPLE_CHOICE', prompt: 'Which?', options: ['a', 'b'], correct: [1], acceptedAnswers: [], explanation: 'Because b.' }

function tree(activities: { id: string; type: string; title: string; content: unknown }[]) {
  return {
    title: 'Course',
    subtitle: null,
    description: 'D',
    audience: 'Couples',
    category: null,
    learningOutcomes: ['x'],
    thumbnailMediaId: MEDIA,
    sections: [{ id: U(1), title: 'S', description: null, lessons: [{ id: U(2), title: 'L', summary: null, lessonType: 'STANDARD', estimatedMinutes: 10, activities }] }],
  }
}

describe('snapshots', () => {
  it('build from the tree and round-trip through parse', () => {
    const snap = snapshotFromTree(tree([{ id: U(3), type: 'LESSON', title: 'Read', content: { body: { type: 'doc', content: [para('Hi')] } } }]))
    expect(parseSnapshot(JSON.parse(JSON.stringify(snap)))).toEqual(snap)
    expect(findActivity(snap, U(3))?.title).toBe('Read')
    expect(findActivity(snap, U(9))).toBeNull()
  })

  it('refuse a tree with invalid activity content', () => {
    expect(() => snapshotFromTree(tree([{ id: U(3), type: 'LESSON', title: 'Bad', content: { body: 'html' } }]))).toThrow(ReleaseError)
  })

  it('refuse an unreadable stored snapshot', () => {
    expect(() => parseSnapshot({ version: 2 })).toThrow(ReleaseError)
    expect(() => parseSnapshot(null)).toThrow(ReleaseError)
  })

  it('list every media file, cover included', () => {
    const snap = snapshotFromTree(
      tree([
        { id: U(3), type: 'VIDEO', title: 'V', content: { mediaId: U(20) } },
        { id: U(4), type: 'LESSON', title: 'R', content: { body: { type: 'doc', content: [{ type: 'image', attrs: { mediaId: U(21) } }] } } },
      ])
    )
    expect([...snapshotMediaIds(snap)].sort()).toEqual([MEDIA, U(20), U(21)].sort())
  })
})

describe('studentView', () => {
  const snap = snapshotFromTree(
    tree([
      { id: U(3), type: 'LESSON', title: 'Read', content: { body: { type: 'doc', content: [para('Public'), note] } } },
      { id: U(4), type: 'QUIZ', title: 'Quiz', content: { questions: [question] } },
      { id: U(5), type: 'VIDEO', title: 'Video', content: { mediaId: U(20), notes: { type: 'doc', content: [note] }, checkpoints: [{ id: 'c1', atSeconds: 5, question }] } },
      { id: U(6), type: 'REFLECTION', title: 'Reflect', content: { intro: { type: 'doc', content: [{ type: 'reflectionBlock', content: [para('Think'), note] }] }, prompts: [{ id: 'p', text: 'Why?' }] } },
    ])
  )
  const view = JSON.stringify(studentView(snap))

  it('never sends answer keys or explanations', () => {
    expect(view).not.toContain('"correct"')
    expect(view).not.toContain('acceptedAnswers')
    expect(view).not.toContain('Because b.')
    // The questions themselves are still there.
    expect(view).toContain('Which?')
  })

  it('never sends facilitator notes, at any depth', () => {
    expect(view).not.toContain('FACILITATOR ONLY')
    expect(view).not.toContain('counsellingNote')
    expect(view).toContain('Public')
    expect(view).toContain('Think')
  })

  it('leaves the author snapshot untouched', () => {
    expect(JSON.stringify(snap)).toContain('Because b.')
    expect(JSON.stringify(snap)).toContain('FACILITATOR ONLY')
  })
})
