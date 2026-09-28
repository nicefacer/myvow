/**
 * H5P export: our activity model -> H5P content types.
 *
 * H5P is an EXPORT format here, never storage (the architectural principle in
 * the Phase 2 roadmap). Coaches author in MyVow's own Course -> Section ->
 * Lesson -> Activity model; this module maps that model onto the H5P content
 * types the brief lists, so a course can be opened in any H5P host (Moodle,
 * WordPress H5P, Lumi) without the counsellor ever seeing H5P internals:
 *
 *   QUIZ        -> H5P.QuestionSet  (MultiChoice / TrueFalse / Blanks)
 *   REFLECTION  -> H5P.Essay (one per prompt, in a Column)
 *   JOURNAL     -> H5P.DocumentationTool
 *   WORKSHEET   -> H5P.DocumentationTool
 *   VIDEO       -> H5P.InteractiveVideo (checkpoints become pausing questions)
 *   FLASHCARDS  -> H5P.Dialogcards
 *   LESSON      -> H5P.AdvancedText
 *   ASSIGNMENT  -> H5P.AdvancedText (instructions; submission happens in MyVow)
 *   Course      -> H5P.InteractiveBook (one chapter per lesson)
 *
 * The package (buildH5pPackage) contains h5p.json and content/content.json and
 * the media the content references. Libraries themselves are not bundled: every
 * H5P host installs them from the H5P Hub, which is the standard way packages
 * without libraries are imported.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { zipSync, strToU8 } from 'fflate'
import { escapeHtml, richTextToHtml } from './rich-text-html'
import { emptyDoc, referencedMediaIds, type RichTextDoc } from './rich-text'
import { parseActivityContent, type ActivityContent, type ActivityType, type Question } from './schemas'

/** The H5P library versions this exporter writes params for. */
export const H5P_LIBRARIES = {
  InteractiveBook: { machineName: 'H5P.InteractiveBook', majorVersion: 1, minorVersion: 11 },
  Column: { machineName: 'H5P.Column', majorVersion: 1, minorVersion: 18 },
  AdvancedText: { machineName: 'H5P.AdvancedText', majorVersion: 1, minorVersion: 1 },
  QuestionSet: { machineName: 'H5P.QuestionSet', majorVersion: 1, minorVersion: 20 },
  MultiChoice: { machineName: 'H5P.MultiChoice', majorVersion: 1, minorVersion: 16 },
  TrueFalse: { machineName: 'H5P.TrueFalse', majorVersion: 1, minorVersion: 8 },
  Blanks: { machineName: 'H5P.Blanks', majorVersion: 1, minorVersion: 14 },
  Essay: { machineName: 'H5P.Essay', majorVersion: 1, minorVersion: 5 },
  DocumentationTool: { machineName: 'H5P.DocumentationTool', majorVersion: 1, minorVersion: 8 },
  StandardPage: { machineName: 'H5P.StandardPage', majorVersion: 1, minorVersion: 5 },
  TextInputField: { machineName: 'H5P.TextInputField', majorVersion: 1, minorVersion: 2 },
  InteractiveVideo: { machineName: 'H5P.InteractiveVideo', majorVersion: 1, minorVersion: 27 },
  Dialogcards: { machineName: 'H5P.Dialogcards', majorVersion: 1, minorVersion: 9 },
} as const

type LibKey = keyof typeof H5P_LIBRARIES

export function libraryString(key: LibKey): string {
  const lib = H5P_LIBRARIES[key]
  return `${lib.machineName} ${lib.majorVersion}.${lib.minorVersion}`
}

export type H5pSubContent = {
  library: string
  params: Record<string, unknown>
  subContentId: string
  metadata: { contentType: string; license: 'U'; title: string }
}

export type ExportContext = {
  /** Path of a media file inside the package, or null if it cannot be included. */
  mediaPath: (mediaId: string) => string | null
  /** The stored content type of a media file. */
  mediaMime: (mediaId: string) => string | null
  /** Deterministic ids keep exports diff-able and testable. */
  newId: () => string
}

function sub(ctx: ExportContext, key: LibKey, title: string, params: Record<string, unknown>): H5pSubContent {
  return {
    library: libraryString(key),
    params,
    subContentId: ctx.newId(),
    metadata: { contentType: H5P_LIBRARIES[key].machineName.replace('H5P.', ''), license: 'U', title },
  }
}

const p = (text: string) => `<p>${escapeHtml(text)}</p>`

function html(doc: RichTextDoc | undefined, ctx: ExportContext): string {
  return richTextToHtml(doc ?? emptyDoc(), { mediaPath: ctx.mediaPath })
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

export function questionToH5p(q: Question, ctx: ExportContext): H5pSubContent {
  switch (q.kind) {
    case 'TRUE_FALSE':
      return sub(ctx, 'TrueFalse', q.prompt, {
        question: p(q.prompt),
        correct: q.correct[0] === 0 ? 'true' : 'false',
        behaviour: { enableRetry: true, enableSolutionsButton: true, confirmCheckDialog: false },
        l10n: { trueText: 'True', falseText: 'False' },
      })
    case 'FILL_BLANK': {
      // H5P.Blanks marks a blank as *answer/alternative/...*. Asterisks and
      // slashes inside an accepted answer would break that syntax, so they are
      // removed from the answer text rather than escaped (Blanks has no escape).
      const answers = q.acceptedAnswers
        .map((a) => a.replace(/[*/]/g, ' ').trim())
        .filter(Boolean)
      return sub(ctx, 'Blanks', q.prompt, {
        text: p(q.explanation || 'Fill in the blank.'),
        questions: [`<p>${escapeHtml(q.prompt)} *${answers.join('/')}*</p>`],
        behaviour: { caseSensitive: false, enableRetry: true, enableSolutionsButton: true },
      })
    }
    case 'MULTIPLE_CHOICE':
    case 'MULTI_SELECT':
    default:
      return sub(ctx, 'MultiChoice', q.prompt, {
        question: p(q.prompt),
        answers: q.options.map((option, i) => ({
          text: `<div>${escapeHtml(option)}</div>`,
          correct: q.correct.includes(i),
          tipsAndFeedback: {
            tip: '',
            chosenFeedback: q.correct.includes(i) && q.explanation ? `<div>${escapeHtml(q.explanation)}</div>` : '',
            notChosenFeedback: '',
          },
        })),
        behaviour: {
          singleAnswer: q.kind === 'MULTIPLE_CHOICE',
          enableRetry: true,
          enableSolutionsButton: true,
          randomAnswers: false,
          type: 'auto',
        },
        overallFeedback: [{ from: 0, to: 100 }],
      })
  }
}

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------

export function activityToH5p(
  type: ActivityType,
  title: string,
  rawContent: unknown,
  ctx: ExportContext
): H5pSubContent {
  const parsed = parseActivityContent(type, rawContent)
  if (!parsed.ok) throw new Error(`Cannot export "${title}": ${parsed.error}`)
  const c = parsed.content

  switch (type) {
    case 'LESSON': {
      const lesson = c as ActivityContent['LESSON']
      return sub(ctx, 'AdvancedText', title, { text: html(lesson.body, ctx) })
    }
    case 'ASSIGNMENT': {
      const a = c as ActivityContent['ASSIGNMENT']
      const due = a.dueDaysAfterEnrollment ? p(`Due ${a.dueDaysAfterEnrollment} days after you enrol.`) : ''
      return sub(ctx, 'AdvancedText', title, { text: `<h3>${escapeHtml(title)}</h3>${html(a.instructions, ctx)}${due}` })
    }
    case 'QUIZ': {
      const quiz = c as ActivityContent['QUIZ']
      return sub(ctx, 'QuestionSet', title, {
        introPage: { showIntroPage: Boolean(quiz.instructions), title, introduction: quiz.instructions ? p(quiz.instructions) : '' },
        progressType: 'dots',
        passPercentage: quiz.passMarkPct,
        disableBackwardsNavigation: false,
        randomQuestions: quiz.shuffleQuestions,
        questions: quiz.questions.map((q) => questionToH5p(q, ctx)),
        endGame: {
          showResultPage: true,
          showSolutionButton: true,
          showRetryButton: true,
          noResultMessage: 'Finished',
          message: 'Your result:',
          overallFeedback: [{ from: 0, to: 100 }],
        },
      })
    }
    case 'REFLECTION': {
      const r = c as ActivityContent['REFLECTION']
      const content = [
        ...(r.intro ? [{ content: sub(ctx, 'AdvancedText', 'Introduction', { text: html(r.intro, ctx) }), useSeparator: 'auto' }] : []),
        ...r.prompts
          .filter((pr) => pr.text.trim())
          .map((pr) => ({
            content: sub(ctx, 'Essay', pr.text, {
              taskDescription: p(pr.text),
              keywords: [],
              behaviour: { minimumLength: 0, inputFieldSize: '10', enableRetry: true, ignoreScoring: true },
              solution: {},
            }),
            useSeparator: 'auto',
          })),
        ...(r.selfAssessment.length > 0
          ? [
              {
                content: sub(ctx, 'AdvancedText', 'Self-assessment', {
                  text:
                    `<h3>Self-assessment</h3><p>Rate each statement from 1 (${escapeHtml(r.scaleMinLabel)}) to 5 (${escapeHtml(r.scaleMaxLabel)}).</p><ul>` +
                    r.selfAssessment.map((s) => `<li>${escapeHtml(s.statement)}</li>`).join('') +
                    '</ul>',
                }),
                useSeparator: 'auto',
              },
            ]
          : []),
      ]
      return sub(ctx, 'Column', title, { content })
    }
    case 'JOURNAL':
    case 'WORKSHEET': {
      const fields =
        type === 'JOURNAL'
          ? (c as ActivityContent['JOURNAL']).prompts.map((pr) => pr.text)
          : (c as ActivityContent['WORKSHEET']).fields.map((f) =>
              f.kind === 'CHECKLIST' && f.options.length > 0 ? `${f.label} (${f.options.join(', ')})` : f.label
            )
      const intro =
        type === 'JOURNAL'
          ? (c as ActivityContent['JOURNAL']).intro
          : (c as ActivityContent['WORKSHEET']).instructions
      return sub(ctx, 'DocumentationTool', title, {
        taskDescription: `<h2>${escapeHtml(title)}</h2>`,
        pagesList: [
          sub(ctx, 'StandardPage', title, {
            elementList: [
              ...(intro ? [sub(ctx, 'AdvancedText', 'Instructions', { text: html(intro, ctx) })] : []),
              ...fields
                .filter((f) => f.trim())
                .map((label) =>
                  sub(ctx, 'TextInputField', label, {
                    taskDescription: escapeHtml(label),
                    placeholderText: '',
                    inputFieldSize: '10',
                    requiredField: false,
                  })
                ),
            ],
            helpTextLabel: 'More information',
            helpText: '',
          }),
        ],
      })
    }
    case 'FLASHCARDS': {
      const f = c as ActivityContent['FLASHCARDS']
      return sub(ctx, 'Dialogcards', title, {
        title: p(title),
        mode: 'normal',
        description: '',
        dialogs: f.cards.map((card) => ({ text: p(card.front), answer: p(card.back), tips: {} })),
        behaviour: { enableRetry: true, disableBackwardsNavigation: false, scaleTextNotCard: false, randomCards: false },
      })
    }
    case 'VIDEO': {
      const v = c as ActivityContent['VIDEO']
      const path = v.mediaId ? ctx.mediaPath(v.mediaId) : null
      if (!path) throw new Error(`Cannot export "${title}": the video file is missing.`)
      return sub(ctx, 'InteractiveVideo', title, {
        interactiveVideo: {
          video: {
            startScreenOptions: { title, hideStartTitle: false },
            textTracks: { videoTrack: [] },
            files: [{ path, mime: ctx.mediaMime(v.mediaId as string) ?? 'video/mp4', copyright: { license: 'U' } }],
          },
          assets: {
            interactions: v.checkpoints.map((cp) => ({
              x: 45,
              y: 40,
              width: 10,
              height: 10,
              duration: { from: cp.atSeconds, to: cp.atSeconds + 10 },
              pause: true,
              displayType: 'poster',
              buttonOnMobile: false,
              adaptivity: { correct: { allowOptOut: false, message: '' }, wrong: { allowOptOut: false, message: '' }, requireCompletion: false },
              label: '',
              action: questionToH5p(cp.question, ctx),
            })),
          },
          summary: { task: { library: 'H5P.Summary 1.10', params: { intro: 'Summary', summaries: [] }, subContentId: ctx.newId() }, displayAt: 3 },
        },
      })
    }
  }
}

// ---------------------------------------------------------------------------
// Course -> Interactive Book, and the .h5p package
// ---------------------------------------------------------------------------

export type ExportCourse = {
  title: string
  description: string
  sections: {
    title: string
    lessons: {
      title: string
      activities: { type: ActivityType; title: string; content: unknown }[]
    }[]
  }[]
}

export function courseToInteractiveBook(course: ExportCourse, ctx: ExportContext): Record<string, unknown> {
  const chapters: H5pSubContent[] = []
  for (const section of course.sections) {
    for (const lesson of section.lessons) {
      const chapterTitle = `${section.title}: ${lesson.title}`
      const content = [
        {
          content: sub(ctx, 'AdvancedText', lesson.title, { text: `<h2>${escapeHtml(lesson.title)}</h2>` }),
          useSeparator: 'disabled',
        },
        ...lesson.activities.map((a) => ({ content: activityToH5p(a.type, a.title, a.content, ctx), useSeparator: 'auto' })),
      ]
      chapters.push(sub(ctx, 'Column', chapterTitle, { content }))
    }
  }
  return {
    showCoverPage: true,
    bookCover: { coverDescription: p(course.description || course.title) },
    chapters,
    behaviour: { defaultTableOfContents: true, progressIndicators: true, progressAuto: true, displaySummary: true },
  }
}

/** Every library the export may reference, for h5p.json preloadedDependencies. */
function dependencies(): { machineName: string; majorVersion: number; minorVersion: number }[] {
  return Object.values(H5P_LIBRARIES).map((l) => ({ ...l }))
}

/** Media ids a course references, across rich text and video activities. */
export function courseMediaIds(course: ExportCourse): string[] {
  const ids = new Set<string>()
  for (const s of course.sections) {
    for (const l of s.lessons) {
      for (const a of l.activities) {
        const parsed = parseActivityContent(a.type, a.content)
        if (!parsed.ok) continue
        collectMedia(parsed.content as Record<string, unknown>, ids)
      }
    }
  }
  return [...ids]
}

function collectMedia(value: unknown, ids: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach((v) => collectMedia(v, ids))
    return
  }
  if (!value || typeof value !== 'object') return
  const obj = value as Record<string, unknown>
  if (obj.type === 'doc') {
    referencedMediaIds(obj as RichTextDoc).forEach((id) => ids.add(id))
    return
  }
  if (typeof obj.mediaId === 'string') ids.add(obj.mediaId)
  Object.values(obj).forEach((v) => collectMedia(v, ids))
}

export type PackageMedia = { mediaId: string; filename: string; contentType: string; bytes: Uint8Array }

/**
 * Build a .h5p package (a zip). `media` must contain every file the course
 * references; a missing one fails the export rather than producing a package
 * with broken images.
 */
export function buildH5pPackage(course: ExportCourse, media: PackageMedia[]): Uint8Array {
  const byId = new Map(media.map((m) => [m.mediaId, m]))
  let counter = 0
  const ctx: ExportContext = {
    mediaPath: (id) => {
      const m = byId.get(id)
      return m ? `${folderFor(m.filename)}/${m.filename}` : null
    },
    mediaMime: (id) => byId.get(id)?.contentType ?? null,
    newId: () => {
      counter += 1
      return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`
    },
  }
  const missing = courseMediaIds(course).filter((id) => !byId.has(id))
  if (missing.length > 0) throw new Error(`Cannot export: ${missing.length} media file(s) are unavailable.`)

  const content = courseToInteractiveBook(course, ctx)
  const h5pJson = {
    title: course.title,
    language: 'en',
    mainLibrary: H5P_LIBRARIES.InteractiveBook.machineName,
    embedTypes: ['div'],
    license: 'U',
    defaultLanguage: 'en',
    preloadedDependencies: dependencies(),
  }

  const files: Record<string, Uint8Array> = {
    'h5p.json': strToU8(JSON.stringify(h5pJson)),
    'content/content.json': strToU8(JSON.stringify(content)),
  }
  for (const m of media) files[`content/${folderFor(m.filename)}/${m.filename}`] = m.bytes
  return zipSync(files, { level: 6 })
}

function folderFor(filename: string): string {
  return /\.(mp4|webm|mov|m4v)$/i.test(filename) ? 'videos' : /\.(mp3|m4a|wav|ogg)$/i.test(filename) ? 'audios' : 'images'
}
