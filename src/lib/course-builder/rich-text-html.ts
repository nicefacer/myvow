/**
 * Serialise sanitised rich text to an HTML string, for EXPORT formats only
 * (H5P content.json, and later SCORM), which require HTML fragments.
 *
 * Never used to render inside MyVow -- the app renders TipTap JSON through
 * React (RichTextView), which cannot inject markup. Here every text run is
 * escaped, only allow-listed tags are emitted, no attribute carries user text
 * except escaped alt/caption, and links are emitted as plain text per the
 * platform's link policy.
 *
 * Media is written as a caller-supplied path (the file's location inside the
 * export package) so the package is self-contained.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { COUNSELLING_BLOCK_LABEL, type CounsellingBlock, type RichTextDoc, type RichTextNode } from './rich-text'

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export type HtmlOptions = {
  /** Where a media file lives inside the export; return null to omit the node. */
  mediaPath?: (mediaId: string) => string | null
  /** Facilitator notes are left out unless this is true. */
  includeFacilitatorNotes?: boolean
}

const SIMPLE_TAG: Record<string, string> = {
  paragraph: 'p',
  bulletList: 'ul',
  orderedList: 'ol',
  listItem: 'li',
  taskList: 'ul',
  taskItem: 'li',
  blockquote: 'blockquote',
  table: 'table',
  tableRow: 'tr',
  tableHeader: 'th',
  tableCell: 'td',
}

const MARK_TAG: Record<string, string> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  code: 'code',
  highlight: 'mark',
}

export function richTextToHtml(doc: RichTextDoc, opts: HtmlOptions = {}): string {
  return (doc.content ?? []).map((n) => nodeHtml(n, opts)).join('')
}

function children(node: RichTextNode, opts: HtmlOptions): string {
  return (node.content ?? []).map((n) => nodeHtml(n, opts)).join('')
}

function nodeHtml(node: RichTextNode, opts: HtmlOptions): string {
  switch (node.type) {
    case 'text': {
      let html = escapeHtml(node.text ?? '')
      for (const mark of node.marks ?? []) {
        const tag = MARK_TAG[mark.type]
        if (tag) html = `<${tag}>${html}</${tag}>`
        // link: intentionally emitted as its text only.
      }
      return html
    }
    case 'hardBreak':
      return '<br>'
    case 'horizontalRule':
      return '<hr>'
    case 'heading': {
      const level = Math.min(4, Math.max(1, Number(node.attrs?.level ?? 2)))
      return `<h${level}>${children(node, opts)}</h${level}>`
    }
    case 'codeBlock':
      return `<pre><code>${children(node, opts)}</code></pre>`
    case 'image': {
      const src = opts.mediaPath?.(String(node.attrs?.mediaId ?? ''))
      if (!src) return ''
      const alt = escapeHtml(String(node.attrs?.alt ?? ''))
      return `<img src="${escapeHtml(src)}" alt="${alt}">`
    }
    case 'video': {
      const src = opts.mediaPath?.(String(node.attrs?.mediaId ?? ''))
      if (!src) return ''
      const caption = node.attrs?.caption ? `<figcaption>${escapeHtml(String(node.attrs.caption))}</figcaption>` : ''
      return `<figure><video controls src="${escapeHtml(src)}"></video>${caption}</figure>`
    }
    case 'taskItem': {
      const box = node.attrs?.checked ? '[x] ' : '[ ] '
      return `<li>${box}${children(node, opts)}</li>`
    }
    case 'counsellingNote':
      if (!opts.includeFacilitatorNotes) return ''
      return block(node, 'counsellingNote', opts)
    case 'reflectionBlock':
    case 'journalPrompt':
    case 'worksheetBlock':
    case 'homework':
    case 'assignmentBlock':
    case 'learningObjective':
    case 'callout':
      return block(node, node.type as CounsellingBlock, opts)
    default: {
      const tag = SIMPLE_TAG[node.type]
      return tag ? `<${tag}>${children(node, opts)}</${tag}>` : children(node, opts)
    }
  }
}

function block(node: RichTextNode, kind: CounsellingBlock, opts: HtmlOptions): string {
  const label = escapeHtml(COUNSELLING_BLOCK_LABEL[kind])
  return `<div class="myvow-${kind}"><p><strong>${label}</strong></p>${children(node, opts)}</div>`
}
