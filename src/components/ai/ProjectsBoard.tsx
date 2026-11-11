'use client'

import { useState } from 'react'
import { Archive, FolderOpen, Loader2, Plus, Trash2, X } from 'lucide-react'
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  PROJECT_COLORS,
  projectColor,
} from '@/lib/chatrestore/workspace'
import { EmptyState } from '@/components/ai/CollectionsBrowser'

/**
 * Projects -- folders for conversations.
 *
 * Shows a count of the threads in each and never their titles. A thread's
 * title is generated from the member's first message, so a folder listing
 * titles would print what she has been asking about on a page she opened to
 * organise her work -- including threads a panic has closed. The count says
 * the folder is not empty and says nothing about what is in it; the threads
 * themselves are reached from the chat, where the crisis lock governs them.
 *
 * Plain ASCII only, like the rest of this repository.
 */

interface Project {
  id: string
  name: string
  description: string | null
  color: string
  conversationCount: number
  createdAt: string
  updatedAt: string
}

export function ProjectsBoard({ initial }: { initial: Project[] }) {
  const [projects, setProjects] = useState(initial)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState<string>(PROJECT_COLORS[0].token)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const res = await fetch('/api/chatrestore/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: description || undefined, color }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'We could not create that project.')
        return
      }
      setProjects((prev) => [data.project, ...prev])
      setName('')
      setDescription('')
      setColor(PROJECT_COLORS[0].token)
      setCreating(false)
    } catch {
      setError('We could not reach the server.')
    } finally {
      setBusy(false)
    }
  }

  const archive = async (id: string) => {
    setError(null)
    const res = await fetch(`/api/chatrestore/projects/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived: true }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(data.error ?? 'We could not archive that project.')
      return
    }
    setProjects((prev) => prev.filter((p) => p.id !== id))
  }

  const remove = async (id: string) => {
    setError(null)
    const res = await fetch(`/api/chatrestore/projects/${id}`, { method: 'DELETE' })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(data.error ?? 'We could not delete that project.')
      return
    }
    setProjects((prev) => prev.filter((p) => p.id !== id))
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="flex items-center justify-between">
        <p className="text-sm text-[#8f8f8f]">
          {projects.length === 0
            ? 'No projects yet'
            : `${projects.length} project${projects.length === 1 ? '' : 's'}`}
        </p>
        <button
          onClick={() => setCreating(true)}
          className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-[#171717] hover:bg-white/90"
        >
          <Plus className="mr-1 inline h-4 w-4" />
          New project
        </button>
      </div>

      {creating && (
        <form
          onSubmit={create}
          className="space-y-3 rounded-2xl border border-white/10 bg-[#1f1f1f] p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-white">New project</h3>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded p-1 text-[#8f8f8f] hover:bg-[#2f2f2f]"
              aria-label="Cancel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div>
            <label htmlFor="project-name" className="mb-1 block text-xs text-[#8f8f8f]">
              Name
            </label>
            <input
              id="project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={MAX_NAME_LENGTH}
              required
              placeholder="Preparing to talk to his family"
              className="w-full rounded-lg border border-white/10 bg-[#2f2f2f] px-3 py-2 text-sm text-white placeholder:text-[#8f8f8f] focus:outline-none focus:ring-1 focus:ring-mv-rose"
            />
          </div>

          <div>
            <label htmlFor="project-description" className="mb-1 block text-xs text-[#8f8f8f]">
              What it is for (optional)
            </label>
            <input
              id="project-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={MAX_DESCRIPTION_LENGTH}
              className="w-full rounded-lg border border-white/10 bg-[#2f2f2f] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-mv-rose"
            />
          </div>

          <fieldset>
            <legend className="mb-1.5 text-xs text-[#8f8f8f]">Colour</legend>
            <div className="flex gap-2">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c.token}
                  type="button"
                  onClick={() => setColor(c.token)}
                  aria-label={c.label}
                  aria-pressed={color === c.token}
                  className={`h-7 w-7 rounded-full ${c.swatch} ${
                    color === c.token ? `ring-2 ring-offset-2 ring-offset-[#1f1f1f] ${c.ring}` : ''
                  }`}
                />
              ))}
            </div>
          </fieldset>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-white py-2.5 text-sm font-medium text-[#171717] hover:bg-white/90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> : null}
            Create project
          </button>
        </form>
      )}

      {projects.length === 0 && !creating ? (
        <EmptyState
          icon={FolderOpen}
          title="No projects yet"
          body="A project keeps separate things separate. Someone working through a move, a conversation with in-laws and a boundary at the same time should not have all three in one list."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {projects.map((project) => {
            const accent = projectColor(project.color)
            return (
              <li
                key={project.id}
                className="group relative rounded-2xl border border-white/10 bg-[#1f1f1f] p-4"
              >
                <div className="flex items-start gap-2.5">
                  <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${accent.swatch}`} />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate pr-14 text-sm font-medium text-white">
                      {project.name}
                    </h3>
                    <p className="mt-1 text-xs text-[#8f8f8f]">
                      {project.conversationCount} conversation
                      {project.conversationCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                {project.description && (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#b4b4b4]">
                    {project.description}
                  </p>
                )}

                <div className="absolute right-2 top-2 flex gap-0.5 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
                  <button
                    onClick={() => archive(project.id)}
                    aria-label={`Archive ${project.name}`}
                    title="Archive"
                    className="rounded p-1.5 text-[#8f8f8f] hover:bg-[#2f2f2f] hover:text-white"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => remove(project.id)}
                    aria-label={`Delete ${project.name}`}
                    title="Delete -- the conversations inside stay"
                    className="rounded p-1.5 text-[#8f8f8f] hover:bg-[#2f2f2f] hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <p className="text-xs leading-relaxed text-[#8f8f8f]">
        Deleting a project does not delete the conversations in it. They go back to being unfiled
        and stay in your chat list.
      </p>
    </div>
  )
}
