/**
 * @jest-environment node
 */
import { unzipSync, strFromU8 } from 'fflate'
import {
  activityToH5p,
  buildH5pPackage,
  courseMediaIds,
  courseToInteractiveBook,
  libraryString,
  questionToH5p,
  type ExportContext,
  type ExportCourse,
} from '@/lib/course-builder/h5p-export'
import type { Question } from '@/lib/course-builder/schemas'

const VIDEO = '3f1c2b4a-1111-4222-8333-444455556666'
const IMAGE = '9a9a9a9a-2222-4333-8444-555566667777'

function ctx(): ExportContext {
  let n = 0
  return {
    mediaPath: (id) => (id === VIDEO ? 'videos/v.mp4' : id === IMAGE ? 'images/i.png' : null),
    mediaMime: (id) => (id === VIDEO ? 'video/webm' : null),
    newId: () => `id-${++n}`,
  }
}

const q = (over: Partial<Question>): Question => ({ id: 'q', kind: 'MULTIPLE_CHOICE', prompt: 'Pick <one>', options: ['A', 'B'], correct: [1], acceptedAnswers: [], explanation: 'Because', ...over })

describe('questionToH5p', () => {
  it('maps multiple choice onto H5P.MultiChoice with escaped HTML', () => {
    const out = questionToH5p(q({}), ctx())
    expect(out.library).toBe(libraryString('MultiChoice'))
    expect(out.params.question).toBe('<p>Pick &lt;one&gt;</p>')
    expect((out.params.answers as any[]).map((a) => a.correct)).toEqual([false, true])
    expect((out.params.behaviour as any).singleAnswer).toBe(true)
  })

  it('maps multi-select with singleAnswer off', () => {
    const out = questionToH5p(q({ kind: 'MULTI_SELECT', correct: [0, 1] }), ctx())
    expect((out.params.behaviour as any).singleAnswer).toBe(false)
  })

  it('maps true/false', () => {
    expect(questionToH5p(q({ kind: 'TRUE_FALSE', options: [], correct: [0] }), ctx()).params.correct).toBe('true')
    expect(questionToH5p(q({ kind: 'TRUE_FALSE', options: [], correct: [1] }), ctx()).params.correct).toBe('false')
  })

  it('maps fill-in-the-blank and strips characters that would break Blanks syntax', () => {
    const out = questionToH5p(q({ kind: 'FILL_BLANK', options: [], correct: [], acceptedAnswers: ['grace', 'a*b/c'] }), ctx())
    expect(out.library).toBe(libraryString('Blanks'))
    expect((out.params.questions as string[])[0]).toBe('<p>Pick &lt;one&gt; *grace/a b c*</p>')
  })
})

describe('activityToH5p', () => {
  it('maps a quiz onto a question set with its pass mark', () => {
    const out = activityToH5p('QUIZ', 'Check', { passMarkPct: 80, questions: [q({})] }, ctx())
    expect(out.library).toBe(libraryString('QuestionSet'))
    expect(out.params.passPercentage).toBe(80)
    expect((out.params.questions as any[])).toHaveLength(1)
  })

  it('maps reflection prompts onto essays that are not scored', () => {
    const out = activityToH5p('REFLECTION', 'Reflect', { prompts: [{ id: 'p', text: 'How do you feel?' }, { id: 'e', text: ' ' }] }, ctx())
    const content = out.params.content as any[]
    expect(content).toHaveLength(1)
    expect(content[0].content.library).toBe(libraryString('Essay'))
    expect(content[0].content.params.behaviour.ignoreScoring).toBe(true)
  })

  it('maps journals and worksheets onto the documentation tool', () => {
    const j = activityToH5p('JOURNAL', 'Journal', { prompts: [{ id: 'p', text: 'Write' }] }, ctx())
    expect(j.library).toBe(libraryString('DocumentationTool'))
    const w = activityToH5p('WORKSHEET', 'Sheet', { fields: [{ id: 'f', label: 'Goals', kind: 'CHECKLIST', options: ['a', 'b'] }] }, ctx())
    const page = (w.params.pagesList as any[])[0]
    expect(page.params.elementList[0].params.taskDescription).toBe('Goals (a, b)')
  })

  it('maps flashcards onto dialog cards', () => {
    const out = activityToH5p('FLASHCARDS', 'Cards', { cards: [{ id: 'c', front: 'F', back: 'B' }] }, ctx())
    expect(out.library).toBe(libraryString('Dialogcards'))
    expect(out.params.dialogs).toEqual([{ text: '<p>F</p>', answer: '<p>B</p>', tips: {} }])
  })

  it('maps a video with checkpoints onto interactive video using the stored content type', () => {
    const out = activityToH5p('VIDEO', 'Watch', { mediaId: VIDEO, checkpoints: [{ id: 'c', atSeconds: 30, question: q({}) }] }, ctx())
    const iv = (out.params as any).interactiveVideo
    expect(iv.video.files[0]).toMatchObject({ path: 'videos/v.mp4', mime: 'video/webm' })
    expect(iv.assets.interactions[0].duration.from).toBe(30)
    expect(iv.assets.interactions[0].pause).toBe(true)
  })

  it('refuses to export a video with no file', () => {
    expect(() => activityToH5p('VIDEO', 'Watch', { mediaId: null }, ctx())).toThrow(/video file is missing/)
  })

  it('refuses to export invalid content', () => {
    expect(() => activityToH5p('LESSON', 'Bad', { body: 'x' }, ctx())).toThrow(/Cannot export "Bad"/)
  })
})

const course: ExportCourse = {
  title: 'Managing Anxiety',
  description: 'An 8-module course',
  sections: [
    {
      title: 'Understanding',
      lessons: [
        {
          title: 'What is anxiety?',
          activities: [
            { type: 'LESSON', title: 'Read', content: { body: { type: 'doc', content: [{ type: 'image', attrs: { mediaId: IMAGE } }] } } },
            { type: 'VIDEO', title: 'Watch', content: { mediaId: VIDEO } },
          ],
        },
      ],
    },
  ],
}

describe('course export', () => {
  it('makes one interactive-book chapter per lesson', () => {
    const book = courseToInteractiveBook(course, ctx())
    expect((book.chapters as any[])).toHaveLength(1)
    expect((book.chapters as any[])[0].metadata.title).toBe('Understanding: What is anxiety?')
  })

  it('finds every media file the course references', () => {
    expect(courseMediaIds(course).sort()).toEqual([VIDEO, IMAGE].sort())
  })

  it('builds a .h5p zip with h5p.json, content.json and the media', () => {
    const zip = buildH5pPackage(course, [
      { mediaId: VIDEO, filename: 'v1.mp4', contentType: 'video/mp4', bytes: new Uint8Array([1, 2, 3]) },
      { mediaId: IMAGE, filename: 'i1.png', contentType: 'image/png', bytes: new Uint8Array([4]) },
    ])
    const files = unzipSync(zip)
    expect(Object.keys(files).sort()).toEqual(['content/content.json', 'content/images/i1.png', 'content/videos/v1.mp4', 'h5p.json'])
    const h5p = JSON.parse(strFromU8(files['h5p.json']))
    expect(h5p.mainLibrary).toBe('H5P.InteractiveBook')
    const content = strFromU8(files['content/content.json'])
    expect(content).toContain('images/i1.png')
    expect(content).toContain('videos/v1.mp4')
  })

  it('fails rather than export a package with missing media', () => {
    expect(() => buildH5pPackage(course, [])).toThrow(/media file\(s\) are unavailable/)
  })
})
