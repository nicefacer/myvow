/**
 * Renders sanitised course rich text (TipTap JSON) as React elements.
 *
 * No HTML string is ever produced or injected: each allow-listed node maps to
 * a React element, unknown nodes render nothing, and text is always a text
 * child. Two platform rules are applied here:
 *   - links render as their text only (MyVow never shows or unfurls other
 *     platforms' content);
 *   - facilitator notes (counsellingNote) are shown to the author only.
 *
 * Works in server and client components alike.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { ReactNode } from 'react'
import { COUNSELLING_BLOCK_LABEL, type CounsellingBlock, type RichTextDoc, type RichTextNode } from '@/lib/course-builder/rich-text'
import { TableScroll } from '@/components/ui/table-scroll'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'

type Audience = 'student' | 'author'

const MEDIA_ROUTE = '/api/media/objects/'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function mediaSrc(id: unknown): string | null {
  return typeof id === 'string' && UUID_RE.test(id) ? `${MEDIA_ROUTE}${id}` : null
}

export function RichTextView({ doc, audience = 'student', className }: { doc: RichTextDoc | undefined | null; audience?: Audience; className?: string }) {
  if (!doc?.content?.length) return null
  return (
    <div className={`course-prose prose prose-slate max-w-none ${className ?? ''}`}>
      {doc.content.map((n, i) => renderNode(n, i, audience))}
    </div>
  )
}

function kids(node: RichTextNode, audience: Audience): ReactNode[] {
  return (node.content ?? []).map((c, i) => renderNode(c, i, audience))
}

function renderText(node: RichTextNode, key: number): ReactNode {
  let out: ReactNode = node.text ?? ''
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case 'bold':
        out = <strong>{out}</strong>
        break
      case 'italic':
        out = <em>{out}</em>
        break
      case 'underline':
        out = <u>{out}</u>
        break
      case 'strike':
        out = <s>{out}</s>
        break
      case 'code':
        out = <code>{out}</code>
        break
      case 'highlight':
        out = <mark>{out}</mark>
        break
      // 'link': deliberately rendered as its text, never an anchor.
    }
  }
  return <span key={key}>{out}</span>
}

function renderNode(node: RichTextNode, key: number, audience: Audience): ReactNode {
  switch (node.type) {
    case 'text':
      return renderText(node, key)
    case 'paragraph':
      return <p key={key}>{kids(node, audience)}</p>
    case 'heading': {
      const level = Math.min(4, Math.max(1, Number(node.attrs?.level ?? 2)))
      // h1 is reserved for the page title; document headings start at h2.
      const Tag = (['h2', 'h2', 'h3', 'h4'] as const)[level - 1]
      return <Tag key={key}>{kids(node, audience)}</Tag>
    }
    case 'bulletList':
      return <ul key={key}>{kids(node, audience)}</ul>
    case 'orderedList':
      return (
        <ol key={key} start={typeof node.attrs?.start === 'number' ? node.attrs.start : undefined}>
          {kids(node, audience)}
        </ol>
      )
    case 'listItem':
      return <li key={key}>{kids(node, audience)}</li>
    case 'taskList':
      return (
        <ul key={key} data-type="taskList">
          {kids(node, audience)}
        </ul>
      )
    case 'taskItem':
      return (
        <li key={key}>
          <input type="checkbox" checked={Boolean(node.attrs?.checked)} readOnly disabled aria-label={node.attrs?.checked ? 'Done' : 'Not done'} className="mt-1.5" />
          <div>{kids(node, audience)}</div>
        </li>
      )
    case 'blockquote':
      return <blockquote key={key}>{kids(node, audience)}</blockquote>
    case 'codeBlock':
      return (
        <pre key={key}>
          <code>{kids(node, audience)}</code>
        </pre>
      )
    case 'horizontalRule':
      return <hr key={key} />
    case 'hardBreak':
      return <br key={key} />
    case 'table':
      return (
        <TableScroll key={key} label="Table">
          <table>
            <tbody>{kids(node, audience)}</tbody>
          </table>
        </TableScroll>
      )
    case 'tableRow':
      return <tr key={key}>{kids(node, audience)}</tr>
    case 'tableHeader':
      return (
        <th key={key} colSpan={num(node.attrs?.colspan)} rowSpan={num(node.attrs?.rowspan)}>
          {kids(node, audience)}
        </th>
      )
    case 'tableCell':
      return (
        <td key={key} colSpan={num(node.attrs?.colspan)} rowSpan={num(node.attrs?.rowspan)}>
          {kids(node, audience)}
        </td>
      )
    case 'image': {
      const src = mediaSrc(node.attrs?.mediaId)
      // eslint-disable-next-line @next/next/no-img-element -- access-checked redirect route, not a static asset
      return src ? <img key={key} src={src} alt={String(node.attrs?.alt ?? '')} className="course-media" loading="lazy" /> : null
    }
    case 'video': {
      const id = node.attrs?.mediaId
      if (!mediaSrc(id)) return null
      return (
        <figure key={key}>
          <CaptionedVideo mediaId={id as string} controls preload="metadata" className="course-media w-full" controlsList="nodownload" />
          {node.attrs?.caption ? <figcaption>{String(node.attrs.caption)}</figcaption> : null}
        </figure>
      )
    }
    case 'counsellingNote':
      if (audience !== 'author') return null
      return block(node, 'counsellingNote', key, audience, 'Facilitator note (not shown to students)')
    case 'reflectionBlock':
    case 'journalPrompt':
    case 'worksheetBlock':
    case 'homework':
    case 'assignmentBlock':
    case 'learningObjective':
    case 'callout':
      return block(node, node.type as CounsellingBlock, key, audience)
    default:
      return null
  }
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && v > 1 ? v : undefined
}

function block(node: RichTextNode, type: CounsellingBlock, key: number, audience: Audience, label?: string): ReactNode {
  return (
    <div
      key={key}
      className={`course-block course-block--${type}`}
      data-label={label ?? COUNSELLING_BLOCK_LABEL[type]}
      data-tone={type === 'callout' ? String(node.attrs?.tone ?? 'info') : undefined}
      role="note"
    >
      {kids(node, audience)}
    </div>
  )
}
