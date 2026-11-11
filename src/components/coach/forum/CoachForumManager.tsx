'use client'

import { useState } from 'react'
import { MessagesSquare, Users, FolderTree, Settings as SettingsIcon, UserPlus, Ban, Trash2, RotateCcw, Plus } from 'lucide-react'
import { ForumFeed } from './ForumFeed'
import * as api from './forum-api'
import { authorName, type ForumCategory, type ForumMember } from './forum-api'

interface InitialForum {
  id: string
  name: string
  description: string | null
  guidelines: string | null
  postApprovalRequired: boolean
}

type Tab = 'feed' | 'members' | 'categories' | 'settings'

export function CoachForumManager({
  forum,
  initialCategories,
  initialMembers,
  pendingCount,
}: {
  forum: InitialForum
  initialCategories: ForumCategory[]
  initialMembers: ForumMember[]
  pendingCount: number
}) {
  const [tab, setTab] = useState<Tab>('feed')
  const [categories, setCategories] = useState(initialCategories)
  const [members, setMembers] = useState(initialMembers)

  const tabs: { id: Tab; label: string; icon: typeof MessagesSquare; badge?: number }[] = [
    { id: 'feed', label: 'Feed', icon: MessagesSquare, badge: pendingCount || undefined },
    { id: 'members', label: 'Members', icon: Users },
    { id: 'categories', label: 'Categories', icon: FolderTree },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
  ]

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-rose-500 to-plum-800 rounded-3xl p-8 text-white">
        <h1 className="text-3xl font-bold tracking-tight mb-1">{forum.name}</h1>
        <p className="text-rose-100 max-w-lg">
          Your private community for the clients you invite. You moderate every post.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition ${
              tab === t.id ? 'border-plum-600 text-plum-800' : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
            {t.badge ? (
              <span className="ml-1 text-[10px] font-bold bg-amber-500 text-white rounded-full px-1.5 py-0.5">{t.badge}</span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === 'feed' && <ForumFeed forumId={forum.id} role="OWNER" categories={categories} />}
      {tab === 'members' && <MembersTab members={members} onChange={setMembers} />}
      {tab === 'categories' && <CategoriesTab categories={categories} onChange={setCategories} />}
      {tab === 'settings' && <SettingsTab forum={forum} />}
    </div>
  )
}

function MembersTab({ members, onChange }: { members: ForumMember[]; onChange: (m: ForumMember[]) => void }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function add() {
    if (!email.trim()) return
    setBusy(true)
    setError(null)
    try {
      const { member } = await api.addMember(email.trim())
      onChange([member, ...members.filter((m) => m.user.id !== member.user.id)])
      setEmail('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add member.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-medium text-slate-700 mb-2">Add a client by email</p>
        <div className="flex gap-2">
          <input aria-label="Client email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="client@example.com"
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
          />
          <button
            onClick={add}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50"
          >
            <UserPlus className="w-4 h-4" /> Add
          </button>
        </div>
        {error && <p className="text-sm text-rose-600 mt-2">{error}</p>}
        <p className="text-xs text-slate-500 mt-2">The person must already have a MyVow account.</p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
        {members.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No members yet. Add your clients above.</p>
        ) : (
          members.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="font-medium text-slate-800 truncate">{authorName(m.user)}</p>
                <p className="text-xs text-slate-500 truncate">{m.user.email}</p>
              </div>
              <div className="flex items-center gap-2">
                {m.status === 'BANNED' ? (
                  <span className="text-[11px] font-bold uppercase text-rose-700 bg-rose-50 px-2 py-0.5 rounded">Banned</span>
                ) : (
                  <span className="text-[11px] font-bold uppercase text-green-700 bg-green-50 px-2 py-0.5 rounded">Active</span>
                )}
                <button
                  onClick={async () => {
                    const status = m.status === 'BANNED' ? 'ACTIVE' : 'BANNED'
                    await api.setMemberStatus(m.user.id, status)
                    onChange(members.map((x) => (x.id === m.id ? { ...x, status } : x)))
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-slate-100"
                  title={m.status === 'BANNED' ? 'Unban' : 'Ban'}
                >
                  {m.status === 'BANNED' ? <RotateCcw className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                </button>
                <button
                  onClick={async () => {
                    if (confirm('Remove this member?')) {
                      await api.removeMember(m.user.id)
                      onChange(members.filter((x) => x.id !== m.id))
                    }
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100"
                  title="Remove"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

function CategoriesTab({ categories, onChange }: { categories: ForumCategory[]; onChange: (c: ForumCategory[]) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  async function add() {
    if (!name.trim()) return
    setBusy(true)
    try {
      const { category } = await api.createCategory(name.trim())
      onChange([...categories, category])
      setName('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-medium text-slate-700 mb-2">Add a category</p>
        <div className="flex gap-2">
          <input aria-label="Topic name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="e.g. Communication"
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
          />
          <button
            onClick={add}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
        {categories.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No categories yet.</p>
        ) : (
          categories.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 p-4">
              <span className="font-medium text-slate-800">{c.name}</span>
              <button
                onClick={async () => {
                  if (confirm(`Delete category "${c.name}"? Posts keep their content but lose the category.`)) {
                    await api.deleteCategory(c.id)
                    onChange(categories.filter((x) => x.id !== c.id))
                  }
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100"
                title="Delete"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

function SettingsTab({ forum }: { forum: InitialForum }) {
  const [name, setName] = useState(forum.name)
  const [guidelines, setGuidelines] = useState(forum.guidelines ?? '')
  const [approval, setApproval] = useState(forum.postApprovalRequired)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    setSaved(false)
    try {
      await api.patchSettings({ name, guidelines: guidelines || null, postApprovalRequired: approval })
      setSaved(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 max-w-xl">
      <label className="block">
        <span className="block text-sm font-medium text-slate-700 mb-1.5">Forum name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
        />
      </label>
      <label className="block">
        <span className="block text-sm font-medium text-slate-700 mb-1.5">Community guidelines</span>
        <textarea
          value={guidelines}
          onChange={(e) => setGuidelines(e.target.value)}
          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm min-h-[100px] focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
        />
      </label>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} />
        Review member posts before they appear
      </label>
      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={busy}
          className="rounded-xl bg-plum-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50"
        >
          Save settings
        </button>
        {saved && <span className="text-sm text-green-600">Saved</span>}
      </div>
    </div>
  )
}
