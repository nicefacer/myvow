'use client'

/**
 * TipTap extensions for the course editor: StarterKit, tables, task lists,
 * highlight, and MyVow's counselling blocks. The node names and attributes
 * here MUST match the allow-list in src/lib/course-builder/rich-text.ts --
 * anything the editor emits that the server does not know is rejected on save.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { Node, mergeAttributes } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { COUNSELLING_BLOCKS, COUNSELLING_BLOCK_LABEL, type CounsellingBlock } from '@/lib/course-builder/rich-text'
import { mediaUrl } from './builder-api'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    counsellingBlock: {
      /** Wrap the selection in a counselling block, or insert an empty one. */
      setCounsellingBlock: (type: CounsellingBlock, attrs?: Record<string, unknown>) => ReturnType
    }
    courseMedia: {
      insertCourseImage: (attrs: { mediaId: string; alt?: string }) => ReturnType
      insertCourseVideo: (attrs: { mediaId: string; caption?: string }) => ReturnType
    }
  }
}

function blockNode(name: CounsellingBlock) {
  return Node.create({
    name,
    group: 'block',
    content: 'block+',
    defining: true,
    addAttributes() {
      if (name !== 'callout') return {}
      return {
        tone: {
          default: 'info',
          parseHTML: (el: HTMLElement) => el.getAttribute('data-tone') ?? 'info',
          renderHTML: (attrs: { tone?: string }) => ({ 'data-tone': attrs.tone ?? 'info' }),
        },
      }
    },
    parseHTML() {
      return [{ tag: `div[data-type="${name}"]` }]
    },
    renderHTML({ HTMLAttributes }) {
      return [
        'div',
        mergeAttributes(HTMLAttributes, {
          'data-type': name,
          'data-label': COUNSELLING_BLOCK_LABEL[name],
          class: `course-block course-block--${name}`,
        }),
        0,
      ]
    },
  })
}

const CounsellingBlocks = COUNSELLING_BLOCKS.map(blockNode)

const CounsellingCommands = Node.create({
  name: 'counsellingCommands',
  addCommands() {
    return {
      setCounsellingBlock:
        (type, attrs) =>
        ({ commands, state }) => {
          if (state.selection.empty) {
            return commands.insertContent({ type, attrs, content: [{ type: 'paragraph' }] })
          }
          return commands.wrapIn(type, attrs)
        },
    }
  },
})

const CourseImage = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      mediaId: { default: null },
      alt: { default: '' },
    }
  },
  parseHTML() {
    return [{ tag: 'img[data-media-id]', getAttrs: (el) => ({ mediaId: (el as HTMLElement).getAttribute('data-media-id'), alt: (el as HTMLElement).getAttribute('alt') ?? '' }) }]
  },
  renderHTML({ node }) {
    return ['img', { src: mediaUrl(String(node.attrs.mediaId)), alt: node.attrs.alt ?? '', 'data-media-id': node.attrs.mediaId, class: 'course-media' }]
  },
  addCommands() {
    return {
      insertCourseImage:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: 'image', attrs }),
    }
  },
})

const CourseVideo = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      mediaId: { default: null },
      caption: { default: '' },
    }
  },
  parseHTML() {
    return [{ tag: 'video[data-media-id]', getAttrs: (el) => ({ mediaId: (el as HTMLElement).getAttribute('data-media-id') }) }]
  },
  renderHTML({ node }) {
    return ['video', { src: mediaUrl(String(node.attrs.mediaId)), controls: 'true', preload: 'metadata', 'data-media-id': node.attrs.mediaId, class: 'course-media' }]
  },
  addCommands() {
    return {
      insertCourseVideo:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: 'video', attrs }),
    }
  },
})

export function courseEditorExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      // Links are kept (the author sees them) but students see only the
      // linked text -- see the link policy in rich-text.ts.
      link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] },
    }),
    Highlight,
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    ...CounsellingBlocks,
    CounsellingCommands,
    CourseImage,
    CourseVideo,
  ]
}
