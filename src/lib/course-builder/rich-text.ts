/**
 * The rich-text contract for course content.
 *
 * Lessons are authored in TipTap and stored as TipTap/ProseMirror JSON -- never
 * as HTML. Every write passes through sanitizeRichText() below, which accepts
 * only the node and mark types the course editor can produce, keeps only the
 * attributes each one is known to carry, and bounds the document's size and
 * depth. The student renderer (src/components/course-builder/RichTextView.tsx)
 * walks the same allow-list and builds React elements, so no stored string is
 * ever handed to the browser as markup.
 *
 * Two platform rules live here rather than at each call site:
 *   - Media is referenced by MediaObject id, not URL. An image or video node
 *     carries `mediaId`; the renderer points it at the access-checked
 *     /api/media/objects/[id] route. A pasted external URL has nowhere to go.
 *   - External links are kept as TEXT. The owner's content policy is that
 *     MyVow never displays or unfurls other platforms' content, so the link
 *     mark keeps its href for the author's reference but the student renderer
 *     prints only the linked words.
 *
 * Pure and framework-free on purpose: the API routes, the AI agents and the
 * tests all import it, and none of them should pull in the editor.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type RichTextMark = { type: string; attrs?: Record<string, unknown> }

export type RichTextNode = {
  type: string
  attrs?: Record<string, unknown>
  content?: RichTextNode[]
  marks?: RichTextMark[]
  text?: string
}

export type RichTextDoc = { type: 'doc'; content: RichTextNode[] }

/** Counselling-specific blocks the course editor adds on top of StarterKit. */
export const COUNSELLING_BLOCKS = [
  'reflectionBlock',
  'journalPrompt',
  'counsellingNote',
  'worksheetBlock',
  'homework',
  'assignmentBlock',
  'learningObjective',
  'callout',
] as const

export type CounsellingBlock = (typeof COUNSELLING_BLOCKS)[number]

/** Human labels, shared by the editor toolbar and the renderer. */
export const COUNSELLING_BLOCK_LABEL: Record<CounsellingBlock, string> = {
  reflectionBlock: 'Reflection',
  journalPrompt: 'Journal prompt',
  counsellingNote: 'Facilitator note',
  worksheetBlock: 'Worksheet',
  homework: 'Homework',
  assignmentBlock: 'Assignment',
  learningObjective: 'Learning objective',
  callout: 'Callout',
}

export const CALLOUT_TONES = ['info', 'tip', 'warning', 'scripture'] as const
export type CalloutTone = (typeof CALLOUT_TONES)[number]

type AttrRule = (value: unknown) => unknown | undefined

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const int = (min: number, max: number): AttrRule => (v) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined
const bool: AttrRule = (v) => (typeof v === 'boolean' ? v : undefined)
const shortText = (max: number): AttrRule => (v) =>
  typeof v === 'string' ? v.slice(0, max) : undefined
const oneOf = (values: readonly string[]): AttrRule => (v) =>
  typeof v === 'string' && values.includes(v) ? v : undefined
const mediaId: AttrRule = (v) => (typeof v === 'string' && UUID_RE.test(v) ? v.toLowerCase() : undefined)
const align = oneOf(['left', 'center', 'right', 'justify'])

/**
 * Every node type the editor may emit, with the attributes kept for each.
 * Anything not listed is rejected; any attribute not listed is dropped.
 */
const NODE_ATTRS: Record<string, Record<string, AttrRule>> = {
  doc: {},
  paragraph: { textAlign: align },
  text: {},
  heading: { level: int(1, 4), textAlign: align },
  bulletList: {},
  orderedList: { start: int(1, 10_000) },
  listItem: {},
  taskList: {},
  taskItem: { checked: bool },
  blockquote: {},
  codeBlock: { language: shortText(30) },
  horizontalRule: {},
  hardBreak: {},
  table: {},
  tableRow: {},
  tableHeader: { colspan: int(1, 20), rowspan: int(1, 50) },
  tableCell: { colspan: int(1, 20), rowspan: int(1, 50) },
  image: { mediaId, alt: shortText(200) },
  video: { mediaId, caption: shortText(200) },
  reflectionBlock: {},
  journalPrompt: {},
  counsellingNote: {},
  worksheetBlock: {},
  homework: {},
  assignmentBlock: {},
  learningObjective: {},
  callout: { tone: oneOf(CALLOUT_TONES) },
}

/** Media nodes are meaningless without a valid mediaId and are refused without one. */
const REQUIRES_MEDIA = new Set(['image', 'video'])

const MARK_ATTRS: Record<string, Record<string, AttrRule>> = {
  bold: {},
  italic: {},
  underline: {},
  strike: {},
  code: {},
  highlight: {},
  link: {
    href: (v) => (typeof v === 'string' && /^(https?:|mailto:)/i.test(v) ? v.slice(0, 2000) : undefined),
  },
}

export const RICH_TEXT_LIMITS = {
  maxDepth: 16,
  maxNodes: 20_000,
  maxTextChars: 200_000,
} as const

export class RichTextError extends Error {
  readonly path: string
  constructor(message: string, path: string) {
    super(`${message} at ${path}`)
    this.name = 'RichTextError'
    this.path = path
  }
}

export function isRichTextNodeType(type: string): boolean {
  return Object.prototype.hasOwnProperty.call(NODE_ATTRS, type)
}

/** An empty document: one empty paragraph, which is what TipTap starts with. */
export function emptyDoc(): RichTextDoc {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

/**
 * Validate and normalise an untrusted TipTap document.
 *
 * Throws RichTextError naming the offending path for anything structurally
 * wrong (unknown node, missing mediaId, too large, too deep). Silently drops
 * unknown attributes and unknown marks: those are harmless to lose and appear
 * whenever an editor extension adds presentation-only state.
 */
export function sanitizeRichText(input: unknown): RichTextDoc {
  if (!isObject(input) || input.type !== 'doc') {
    throw new RichTextError('Expected a TipTap document', '$')
  }
  const counter = { nodes: 0, chars: 0 }
  const doc = sanitizeNode(input, '$', 0, counter)
  const content = doc.content && doc.content.length > 0 ? doc.content : emptyDoc().content
  return { type: 'doc', content }
}

function sanitizeNode(
  raw: unknown,
  path: string,
  depth: number,
  counter: { nodes: number; chars: number }
): RichTextNode {
  if (!isObject(raw) || typeof raw.type !== 'string') {
    throw new RichTextError('Node without a type', path)
  }
  if (depth > RICH_TEXT_LIMITS.maxDepth) throw new RichTextError('Document nests too deeply', path)
  counter.nodes += 1
  if (counter.nodes > RICH_TEXT_LIMITS.maxNodes) throw new RichTextError('Document is too large', path)

  const type = raw.type
  const rules = NODE_ATTRS[type]
  if (!rules) throw new RichTextError(`Unsupported block "${type.slice(0, 40)}"`, path)

  const node: RichTextNode = { type }

  if (type === 'text') {
    if (typeof raw.text !== 'string' || raw.text.length === 0) {
      throw new RichTextError('Text node without text', path)
    }
    counter.chars += raw.text.length
    if (counter.chars > RICH_TEXT_LIMITS.maxTextChars) {
      throw new RichTextError('Document has too much text', path)
    }
    node.text = raw.text
    const marks = sanitizeMarks(raw.marks)
    if (marks.length > 0) node.marks = marks
    return node
  }

  const attrs = sanitizeAttrs(raw.attrs, rules)
  if (REQUIRES_MEDIA.has(type) && !attrs?.mediaId) {
    throw new RichTextError(`${type} needs an uploaded file`, path)
  }
  if (attrs) node.attrs = attrs

  if (raw.content !== undefined) {
    if (!Array.isArray(raw.content)) throw new RichTextError('content must be a list', path)
    node.content = raw.content.map((child, i) =>
      sanitizeNode(child, `${path}.content[${i}]`, depth + 1, counter)
    )
  }
  return node
}

function sanitizeAttrs(
  raw: unknown,
  rules: Record<string, AttrRule>
): Record<string, unknown> | undefined {
  if (!isObject(raw)) return undefined
  const out: Record<string, unknown> = {}
  for (const [key, rule] of Object.entries(rules)) {
    const value = rule(raw[key])
    if (value !== undefined) out[key] = value
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function sanitizeMarks(raw: unknown): RichTextMark[] {
  if (!Array.isArray(raw)) return []
  const out: RichTextMark[] = []
  for (const mark of raw) {
    if (!isObject(mark) || typeof mark.type !== 'string') continue
    const rules = MARK_ATTRS[mark.type]
    if (!rules) continue
    const attrs = sanitizeAttrs(mark.attrs, rules)
    if (mark.type === 'link' && !attrs?.href) continue
    out.push(attrs ? { type: mark.type, attrs } : { type: mark.type })
  }
  return out
}

/** Plain text of a document, blocks separated by newlines. For AI prompts and search. */
export function richTextToPlainText(doc: RichTextDoc | RichTextNode, audience: 'student' | 'author' = 'author'): string {
  const parts: string[] = []
  const walk = (node: RichTextNode) => {
    if (audience === 'student' && node.type === 'counsellingNote') return
    if (node.type === 'text') {
      parts.push(node.text ?? '')
      return
    }
    if (node.type === 'hardBreak') {
      parts.push('\n')
      return
    }
    node.content?.forEach(walk)
    if (BLOCKISH.has(node.type)) parts.push('\n')
  }
  walk(doc as RichTextNode)
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim()
}

const BLOCKISH = new Set([
  'paragraph',
  'heading',
  'listItem',
  'taskItem',
  'blockquote',
  'codeBlock',
  'tableRow',
  ...COUNSELLING_BLOCKS,
])

export function countWords(text: string): number {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

/** Reading time at a conservative 200 words per minute, never less than 1 for non-empty text. */
export function readingMinutes(doc: RichTextDoc): number {
  const words = countWords(richTextToPlainText(doc, 'student'))
  return words === 0 ? 0 : Math.max(1, Math.ceil(words / 200))
}

/** Every mediaId a document references, for access checks and export. */
export function referencedMediaIds(doc: RichTextDoc | RichTextNode): string[] {
  const ids = new Set<string>()
  const walk = (node: RichTextNode) => {
    const id = node.attrs?.mediaId
    if (typeof id === 'string') ids.add(id)
    node.content?.forEach(walk)
  }
  walk(doc as RichTextNode)
  return [...ids]
}

/**
 * Build a document from plain paragraphs -- how AI output and imported
 * markdown-ish text enter the editor. Blank-line separated paragraphs; lines
 * starting "- " become a bullet list; "# " / "## " / "### " become headings.
 */
export function docFromPlainText(text: string): RichTextDoc {
  const blocks = text.replace(/\r\n/g, '\n').split(/\n{2,}/)
  const content: RichTextNode[] = []
  for (const block of blocks) {
    const trimmed = block.trim()
    if (!trimmed) continue
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (heading && !trimmed.includes('\n')) {
      content.push({
        type: 'heading',
        attrs: { level: heading[1].length + 1 },
        content: [{ type: 'text', text: heading[2].trim() }],
      })
      continue
    }
    const lines = trimmed.split('\n')
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      content.push({
        type: 'bulletList',
        content: lines.map((l) => ({
          type: 'listItem',
          content: [paragraph(l.replace(/^\s*[-*]\s+/, ''))],
        })),
      })
      continue
    }
    content.push(paragraph(lines.join(' ')))
  }
  return content.length > 0 ? { type: 'doc', content } : emptyDoc()
}

function paragraph(text: string): RichTextNode {
  const t = text.trim()
  return t ? { type: 'paragraph', content: [{ type: 'text', text: t }] } : { type: 'paragraph' }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
