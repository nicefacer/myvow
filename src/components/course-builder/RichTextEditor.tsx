'use client'

/**
 * The course content editor: TipTap with MyVow's counselling blocks.
 *
 * Emits TipTap JSON through onChange; the server sanitises it on save (see
 * src/lib/course-builder/rich-text.ts). Images and videos are uploaded to the
 * course's media store first and inserted by MediaObject id, so the document
 * never holds an external URL.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Highlighter,
  Code,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Minus,
  Table as TableIcon,
  Link2,
  ImagePlus,
  Film,
  Undo2,
  Redo2,
  Rows,
  Columns,
  Trash2,
  Loader2,
} from 'lucide-react'
import { courseEditorExtensions } from './editor-extensions'
import { COUNSELLING_BLOCKS, COUNSELLING_BLOCK_LABEL, type RichTextDoc } from '@/lib/course-builder/rich-text'
import { uploadMedia } from './builder-api'
import { toast } from '@/components/ui/use-toast'
import { useCourseAi } from './ai-context'
import { REWRITE_STYLES, REWRITE_STYLE_LABEL, type RewriteStyle } from '@/lib/course-builder/ai-schemas'
import { docFromPlainText } from '@/lib/course-builder/rich-text'
import { CaptionUploader } from '@/components/media/CaptionUploader'

type Props = {
  value: RichTextDoc | undefined
  onChange: (doc: RichTextDoc) => void
  courseId: string
  placeholder?: string
  readOnly?: boolean
  /** Hide media buttons where a block cannot hold media (e.g. short prompts). */
  allowMedia?: boolean
  minHeightClass?: string
}

export function RichTextEditor({
  value,
  onChange,
  courseId,
  placeholder,
  readOnly = false,
  allowMedia = true,
  minHeightClass = 'min-h-[240px]',
}: Props) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const editor = useEditor({
    extensions: courseEditorExtensions(),
    content: value ?? { type: 'doc', content: [{ type: 'paragraph' }] },
    editable: !readOnly,
    immediatelyRender: false,
    // The toolbar reflects the selection (active marks, table tools), so it
    // must re-render as the selection moves.
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: `course-prose prose prose-slate max-w-none focus:outline-none px-4 py-3 ${minHeightClass}`,
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': placeholder ?? 'Course content editor',
      },
    },
    onUpdate: ({ editor: ed }) => {
      const json = ed.getJSON() as RichTextDoc
      setVideoIds(videoIdsIn(json))
      onChangeRef.current(json)
    },
  })
  const [videoIds, setVideoIds] = useState<string[]>(() => videoIdsIn(value))

  useEffect(() => {
    editor?.setEditable(!readOnly)
  }, [editor, readOnly])

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      {!readOnly && editor && <Toolbar editor={editor} courseId={courseId} allowMedia={allowMedia} />}
      <EditorContent editor={editor} />
      {!readOnly && allowMedia && videoIds.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Video captions</p>
          {videoIds.map((id, i) => (
            <div key={id}>
              <p className="text-xs text-slate-600">Video {i + 1}</p>
              <CaptionUploader mediaId={id} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Media ids of the videos in a document, in order, without duplicates. */
function videoIdsIn(doc: RichTextDoc | null | undefined): string[] {
  const ids: string[] = []
  const walk = (n: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] } | undefined) => {
    if (!n) return
    if (n.type === 'video' && typeof n.attrs?.mediaId === 'string' && !ids.includes(n.attrs.mediaId)) ids.push(n.attrs.mediaId)
    for (const c of (n.content ?? []) as (typeof n)[]) walk(c)
  }
  walk(doc as never)
  return ids
}

function ToolButton({
  onClick,
  active,
  label,
  disabled,
  children,
}: {
  onClick: () => void
  active?: boolean
  label: string
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-40 ${
        active ? 'bg-mv-mist text-mv-plum' : ''
      }`}
    >
      {children}
    </button>
  )
}

function Toolbar({ editor, courseId, allowMedia }: { editor: Editor; courseId: string; allowMedia: boolean }) {
  const [uploading, setUploading] = useState<null | number>(null)
  const [rewriting, setRewriting] = useState(false)
  const ai = useCourseAi()
  const { from, to, empty } = editor.state.selection

  async function rewriteSelection(style: RewriteStyle) {
    if (!ai || empty) return
    const text = editor.state.doc.textBetween(from, to, '\n\n', ' ')
    setRewriting(true)
    try {
      const rewritten = await ai.rewrite(text, style)
      // Plain text from the model re-enters as our own safe nodes, replacing
      // exactly the range that was selected. Undo restores the original.
      editor.chain().focus().insertContentAt({ from, to }, docFromPlainText(rewritten).content).run()
    } catch (err) {
      toast({ title: 'Rewrite failed', description: (err as Error).message, variant: 'destructive' })
    } finally {
      setRewriting(false)
    }
  }
  const imageInput = useRef<HTMLInputElement>(null)
  const videoInput = useRef<HTMLInputElement>(null)
  // Unique per editor: a lesson page can hold several editors at once.
  const uid = useId()
  const inTable = editor.isActive('table')

  async function upload(file: File, kind: 'image' | 'video') {
    setUploading(0)
    try {
      const mediaId = await uploadMedia(file, kind === 'image' ? 'course-image' : 'course-video', courseId, setUploading)
      if (kind === 'image') editor.chain().focus().insertCourseImage({ mediaId, alt: file.name.replace(/\.[^.]+$/, '') }).run()
      else editor.chain().focus().insertCourseVideo({ mediaId }).run()
    } catch (err) {
      toast({ title: 'Upload failed', description: (err as Error).message, variant: 'destructive' })
    } finally {
      setUploading(null)
    }
  }

  function setLink() {
    const previous = editor.getAttributes('link').href as string | undefined
    const url = window.prompt('Link address (students will see the text only, never a clickable link)', previous ?? 'https://')
    if (url === null) return
    if (url.trim() === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      return
    }
    if (!/^(https?:\/\/|mailto:)/i.test(url.trim())) {
      toast({ title: 'Links must start with https:// or mailto:', variant: 'destructive' })
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
  }

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 px-2 py-1.5 sticky top-0 bg-white z-10 rounded-t-xl">
      <ToolButton label="Bold" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Italic" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Underline" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <UnderlineIcon className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Strikethrough" active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()}>
        <Strikethrough className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Highlight" active={editor.isActive('highlight')} onClick={() => editor.chain().focus().toggleHighlight().run()}>
        <Highlighter className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Inline code" active={editor.isActive('code')} onClick={() => editor.chain().focus().toggleCode().run()}>
        <Code className="w-4 h-4" />
      </ToolButton>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <ToolButton label="Heading" active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
        <Heading2 className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Subheading" active={editor.isActive('heading', { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
        <Heading3 className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Bulleted list" active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <List className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Numbered list" active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <ListOrdered className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Checklist" active={editor.isActive('taskList')} onClick={() => editor.chain().focus().toggleTaskList().run()}>
        <ListChecks className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Quote" active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
        <Quote className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Divider" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
        <Minus className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Link" active={editor.isActive('link')} onClick={setLink}>
        <Link2 className="w-4 h-4" />
      </ToolButton>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <ToolButton label="Insert table" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <TableIcon className="w-4 h-4" />
      </ToolButton>
      {inTable && (
        <>
          <ToolButton label="Add row" onClick={() => editor.chain().focus().addRowAfter().run()}>
            <Rows className="w-4 h-4" />
          </ToolButton>
          <ToolButton label="Add column" onClick={() => editor.chain().focus().addColumnAfter().run()}>
            <Columns className="w-4 h-4" />
          </ToolButton>
          <ToolButton label="Delete table" onClick={() => editor.chain().focus().deleteTable().run()}>
            <Trash2 className="w-4 h-4" />
          </ToolButton>
        </>
      )}
      {allowMedia && (
        <>
          <ToolButton label="Upload image" disabled={uploading !== null} onClick={() => imageInput.current?.click()}>
            <ImagePlus className="w-4 h-4" />
          </ToolButton>
          <ToolButton label="Upload video" disabled={uploading !== null} onClick={() => videoInput.current?.click()}>
            <Film className="w-4 h-4" />
          </ToolButton>
          <input aria-label="Upload image"
            ref={imageInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void upload(f, 'image')
            }}
          />
          <input aria-label="Upload video"
            ref={videoInput}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void upload(f, 'video')
            }}
          />
          {uploading !== null && (
            <span className="inline-flex items-center gap-1 text-xs text-slate-500 px-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {Math.round(uploading * 100)}%
            </span>
          )}
        </>
      )}
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <label className="sr-only" htmlFor={`${uid}-block`}>
        Insert counselling block
      </label>
      <select
        id={`${uid}-block`}
        className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
        value=""
        onChange={(e) => {
          const type = e.target.value as (typeof COUNSELLING_BLOCKS)[number]
          if (type) editor.chain().focus().setCounsellingBlock(type).run()
          e.target.value = ''
        }}
      >
        <option value="">+ Counselling block</option>
        {COUNSELLING_BLOCKS.map((b) => (
          <option key={b} value={b}>
            {COUNSELLING_BLOCK_LABEL[b]}
          </option>
        ))}
      </select>
      {ai && (
        <>
          <label className="sr-only" htmlFor={`${uid}-rewrite`}>
            AI rewrite selection
          </label>
          <select
            id={`${uid}-rewrite`}
            className="ml-1 h-8 rounded-md border border-mv-rose/40 bg-mv-rose/5 px-2 text-xs text-mv-plum disabled:opacity-40"
            value=""
            disabled={empty || rewriting}
            title={empty ? 'Select some text to rewrite' : 'Rewrite the selected text'}
            onChange={(e) => {
              const style = e.target.value as RewriteStyle
              e.target.value = ''
              if (style) void rewriteSelection(style)
            }}
          >
            <option value="">{rewriting ? 'Rewriting...' : 'AI rewrite'}</option>
            {REWRITE_STYLES.map((s) => (
              <option key={s} value={s}>
                {REWRITE_STYLE_LABEL[s]}
              </option>
            ))}
          </select>
        </>
      )}
      <span className="ml-auto" />
      <ToolButton label="Undo" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>
        <Undo2 className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Redo" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>
        <Redo2 className="w-4 h-4" />
      </ToolButton>
    </div>
  )
}
