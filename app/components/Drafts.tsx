'use client'

import { useMemo, useState, type DragEvent } from 'react'
import { PLATFORM_META, countWords, timeAgo, type Platform } from '../lib/text'
import { COLLECTION_EMOJIS, collectionColor, partsOf, stitch, type Collection } from '../lib/collections'
import { seriesColor } from '../lib/seriesColor'
import type { Item } from './UnifiedComposer'

interface Props {
  items: Item[]
  onEdit: (item: Item) => void
  onSchedule: (item: Item, date: string, time: string) => Promise<void>
  onDelete: (item: Item) => Promise<void>
  collections?: Collection[]
  collectionsMissing?: boolean
  onNewCollection?: (name: string, emoji?: string | null) => Promise<Collection | null>
  onUpdateCollection?: (id: string, patch: Partial<Collection>) => Promise<void>
  onDeleteCollection?: (id: string) => Promise<void>
  onFile?: (item: Item, collectionId: string | null) => Promise<void>
  onReorder?: (collectionId: string, orderedIds: string[]) => Promise<void>
}

const DRAG_TYPE = 'application/x-sq-item'

export default function Drafts({ items, onEdit, onSchedule, onDelete, collections = [], collectionsMissing = false, onNewCollection, onUpdateCollection, onDeleteCollection, onFile, onReorder }: Props) {
  const [scheduling, setScheduling] = useState<string | null>(null)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('09:00')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)       // collection being viewed
  const [overTile, setOverTile] = useState<string | null>(null) // tile an article is being dragged over
  const [dragId, setDragId] = useState<string | null>(null)
  const [overRow, setOverRow] = useState<string | null>(null)
  const [emojiFor, setEmojiFor] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const label = (it: Item) => it.title || it.content.split('\n')[0].slice(0, 90) || 'Untitled'
  const needle = q.trim().toLowerCase()
  const matches = (it: Item) => !needle || `${it.title || ''} ${it.content}`.toLowerCase().includes(needle)
  const byRecent = (a: Item, b: Item) => b.updated_at.localeCompare(a.updated_at)

  const posts = useMemo(() => items.filter((it) => it.kind !== 'blog' && matches(it)).sort(byRecent), [items, needle]) // eslint-disable-line react-hooks/exhaustive-deps
  const articles = useMemo(() => items.filter((it) => it.kind === 'blog'), [items])
  const loose = useMemo(() => articles.filter((it) => !it.collection_id || !collections.some((c) => c.id === it.collection_id)).filter(matches).sort(byRecent), [articles, collections, needle]) // eslint-disable-line react-hooks/exhaustive-deps
  const current = collections.find((c) => c.id === open) || null
  const parts = current ? partsOf(articles, current.id) : []

  // ---- drag & drop: an article row can be dropped on a collection tile, or on another row inside the open collection ----
  const startDrag = (e: DragEvent, it: Item) => { e.dataTransfer.setData(DRAG_TYPE, it.id); e.dataTransfer.effectAllowed = 'move'; setDragId(it.id) }
  const endDrag = () => { setDragId(null); setOverTile(null); setOverRow(null) }
  const dropOnTile = async (e: DragEvent, c: Collection) => {
    e.preventDefault(); setOverTile(null)
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragId; const it = id ? articles.find((x) => x.id === id) : null
    if (it && onFile && it.collection_id !== c.id) await onFile(it, c.id)
    endDrag()
  }
  const dropOnRow = async (e: DragEvent, target: Item) => {
    e.preventDefault(); setOverRow(null)
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragId
    if (!current || !onReorder || !id || id === target.id) return endDrag()
    const ids = parts.map((p) => p.id).filter((x) => x !== id)
    ids.splice(ids.indexOf(target.id), 0, id)
    await onReorder(current.id, ids); endDrag()
  }
  const nudge = async (it: Item, dir: -1 | 1) => {
    if (!current || !onReorder) return
    const ids = parts.map((p) => p.id); const i = ids.indexOf(it.id); const j = i + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]; await onReorder(current.id, ids)
  }

  const newCollection = async () => {
    if (!onNewCollection) return
    const name = window.prompt('Name the collection (e.g. "Media Literacy, part 1–5")')
    if (!name?.trim()) return
    const made = await onNewCollection(name.trim(), COLLECTION_EMOJIS[collections.length % COLLECTION_EMOJIS.length])
    if (made) setOpen(made.id)
  }
  const exportAll = async () => {
    if (!current) return
    try { await navigator.clipboard.writeText(stitch(current, parts)); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { alert('Could not copy') }
  }

  if (items.length === 0 && collections.length === 0) {
    return (
      <div className="sq-card p-10 text-center sq-fade-in">
        <p className="text-4xl mb-2">📝</p>
        <p className="font-semibold">No drafts yet</p>
        <p className="text-sm text-gray-500">Anything you write in Compose autosaves here. Loose ideas live in Brainstorm.</p>
      </div>
    )
  }

  const row = (it: Item, opts: { draggable?: boolean; inCollection?: boolean; index?: number } = {}) => (
    <li key={it.id} draggable={opts.draggable} onDragStart={(e) => startDrag(e, it)} onDragEnd={endDrag}
      onDragOver={opts.inCollection ? (e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOverRow(it.id) } } : undefined}
      onDragLeave={opts.inCollection ? () => setOverRow(null) : undefined}
      onDrop={opts.inCollection ? (e) => dropOnRow(e, it) : undefined}
      className={`px-4 py-2.5 transition ${dragId === it.id ? 'opacity-40' : ''} ${overRow === it.id ? 'bg-indigo-50 shadow-[inset_0_2px_0_#6366f1]' : ''}`}>
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5">
        {opts.draggable && <span className="hidden sm:inline text-gray-300 cursor-grab select-none" title="Drag to a collection or to reorder">⋮⋮</span>}
        {opts.inCollection && typeof opts.index === 'number' && <span className="text-[11px] font-semibold text-gray-400 w-5 shrink-0">{opts.index + 1}.</span>}
        <button onClick={() => onEdit(it)} className="flex-1 min-w-0 text-left basis-full sm:basis-0">
          <span className="block text-sm font-medium truncate">{label(it)}</span>
          {it.title && it.content && <span className="block text-xs text-gray-500 truncate">{it.content.replace(/\s+/g, ' ')}</span>}
        </button>
        {it.kind === 'post' && (
          <span className="hidden sm:flex gap-1 shrink-0">
            {(Object.keys(it.platforms) as Platform[]).filter((p) => it.platforms[p]).map((p) => (
              <span key={p} title={PLATFORM_META[p].label} className={`text-[10px] px-1.5 py-0.5 rounded-full ${PLATFORM_META[p].color}`}>{PLATFORM_META[p].icon}</span>
            ))}
          </span>
        )}
        {it.kind === 'blog' && <span className="hidden sm:inline text-[11px] text-gray-400 shrink-0">{countWords(it.content)} w</span>}
        {(it.image_urls?.length || 0) > 0 && <span className="text-[11px] text-gray-500 shrink-0">🖼 {it.image_urls!.length}</span>}
        <span className="hidden md:inline text-[11px] text-gray-400 shrink-0 w-14 text-right">{timeAgo(it.updated_at)}</span>
        {opts.inCollection ? (
          <span className="flex items-center gap-0.5 shrink-0">
            <button onClick={() => nudge(it, -1)} title="Move up" className="h-7 w-7 rounded-md text-gray-500 hover:bg-gray-100">↑</button>
            <button onClick={() => nudge(it, 1)} title="Move down" className="h-7 w-7 rounded-md text-gray-500 hover:bg-gray-100">↓</button>
            <button onClick={() => onFile?.(it, null)} title="Take out of this collection" className="h-7 px-2 rounded-md text-xs text-gray-500 hover:bg-gray-100">Unfile</button>
          </span>
        ) : it.kind === 'blog' && onFile && collections.length > 0 ? (
          <select value="" onChange={(e) => { const v = e.target.value; if (v) onFile(it, v) }} title="File this article in a collection" className="h-7 text-xs bg-white border border-gray-200 rounded-md px-1.5 text-gray-600 shrink-0 max-w-[9rem]">
            <option value="">File in…</option>
            {collections.map((c) => <option key={c.id} value={c.id}>{c.emoji ? c.emoji + ' ' : ''}{c.name}</option>)}
          </select>
        ) : null}
        <button onClick={() => { setScheduling(scheduling === it.id ? null : it.id) }} className="text-xs px-2.5 py-1 rounded-md bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-medium shrink-0">📅 Schedule</button>
        <button onClick={() => confirm('Delete this draft?') && onDelete(it)} title="Delete" className="text-gray-400 hover:text-red-600 px-1 shrink-0">×</button>
      </div>
      {scheduling === it.id && (
        <div className="flex flex-wrap items-center gap-2 mt-2 pl-1">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 px-2 text-sm border border-gray-200 rounded-lg" />
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-8 px-2 text-sm border border-gray-200 rounded-lg" />
          <button onClick={async () => { if (!date) return alert('Pick a date'); await onSchedule(it, date, time); setScheduling(null) }} className="sq-btn-primary h-8 px-3 rounded-lg text-sm font-semibold">Confirm</button>
          <button onClick={() => setScheduling(null)} className="text-sm text-gray-500 px-2">Cancel</button>
        </div>
      )}
    </li>
  )

  const tile = (c: Collection) => {
    const col = collectionColor(c); const n = articles.filter((it) => it.collection_id === c.id).length; const on = open === c.id; const hot = overTile === c.id
    return (
      <button key={c.id} onClick={() => setOpen(on ? null : c.id)}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOverTile(c.id) } }}
        onDragLeave={() => setOverTile((t) => (t === c.id ? null : t))} onDrop={(e) => dropOnTile(e, c)}
        style={{ background: on ? col.solid : col.bg, borderColor: hot ? col.solid : on ? col.solid : col.border, color: on ? '#fff' : col.text, boxShadow: hot ? `0 0 0 3px ${col.border}` : undefined }}
        className={`text-left rounded-2xl p-3.5 border-2 transition flex flex-col gap-1.5 min-h-[96px] ${hot ? 'scale-[1.03]' : 'hover:shadow-md'}`}>
        <span className="flex items-start justify-between gap-2">
          <span className="text-2xl leading-none">{c.emoji || '📚'}</span>
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${on ? 'bg-white/25' : 'bg-white/80'}`}>{n}</span>
        </span>
        <span className="text-sm font-semibold leading-tight line-clamp-2">{c.name}</span>
        <span className={`text-[11px] ${on ? 'text-white/80' : 'opacity-70'}`}>{hot ? 'Drop to file here' : n === 1 ? '1 article' : `${n} articles`}</span>
      </button>
    )
  }

  return (
    <div className="space-y-5 sq-fade-in">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search drafts…" className="w-full sm:w-72 h-9 px-3 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300" />

      <section>
        <h3 className="text-sm font-semibold text-gray-800 mb-2">📝 Notes / Posts <span className="font-normal text-gray-400">· {posts.length}</span></h3>
        {posts.length === 0 ? <p className="text-sm text-gray-400">Nothing here.</p> : <ul className="sq-card divide-y divide-gray-100 overflow-hidden">{posts.map((it) => row(it))}</ul>}
      </section>

      <section>
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 className="text-sm font-semibold text-gray-800">📄 Longform / Articles <span className="font-normal text-gray-400">· {articles.length}</span></h3>
          {onNewCollection && !collectionsMissing && <button onClick={newCollection} className="h-8 px-3 rounded-lg text-xs font-semibold bg-white border border-dashed border-indigo-300 text-indigo-700 hover:bg-indigo-50">＋ New collection</button>}
        </div>

        {collectionsMissing && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3">Collections need one database update: run block 13 in MIGRATION.md in the Supabase SQL editor, then reload.</p>
        )}

        {collections.length > 0 && (
          <div className="mb-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">{collections.map(tile)}</div>
            <p className="text-[11px] text-gray-400 mt-1.5">Click a collection to open it · drag an article onto a tile to file it</p>
          </div>
        )}

        {current && (() => {
          const col = collectionColor(current); const words = parts.reduce((n, p) => n + countWords(p.content), 0)
          return (
            <div className="sq-card overflow-hidden mb-4 border-2" style={{ borderColor: col.border }}>
              <div className="px-4 py-3 flex flex-wrap items-center gap-3" style={{ background: col.bg }}>
                <span className="relative">
                  <button onClick={() => setEmojiFor(emojiFor === current.id ? null : current.id)} title="Change emoji" className="text-2xl leading-none h-9 w-9 rounded-lg hover:bg-white/70">{current.emoji || '📚'}</button>
                  {emojiFor === current.id && (
                    <span className="absolute left-0 top-10 z-20 bg-white border border-gray-200 rounded-xl shadow-lg p-2 grid grid-cols-8 gap-1 w-72">
                      {COLLECTION_EMOJIS.map((em) => <button key={em} type="button" onClick={() => { onUpdateCollection?.(current.id, { emoji: em }); setEmojiFor(null) }} className="h-8 w-8 rounded-lg hover:bg-gray-100 text-lg">{em}</button>)}
                    </span>
                  )}
                </span>
                <input defaultValue={current.name} key={current.id} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== current.name) onUpdateCollection?.(current.id, { name: v }) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                  className="flex-1 min-w-[10rem] h-9 px-2 text-base font-semibold bg-transparent border border-transparent rounded-lg hover:border-gray-300 focus:bg-white focus:border-indigo-300 focus:outline-none" style={{ color: col.text }} title="Click to rename" />
                <span className="flex items-center gap-1" title="Color">
                  {Array.from({ length: 8 }, (_, i) => seriesColor({ sort_order: i })).map((c, i) => (
                    <button key={i} onClick={() => onUpdateCollection?.(current.id, { color: i })} style={{ background: c.solid, outline: current.color === i ? `2px solid ${c.text}` : undefined, outlineOffset: 1 }} className="h-4 w-4 rounded-full" aria-label={c.name} />
                  ))}
                </span>
                <span className="text-xs text-gray-600">{parts.length} {parts.length === 1 ? 'part' : 'parts'} · {words.toLocaleString()} words</span>
                <button onClick={exportAll} disabled={parts.length === 0} className="h-8 px-3 rounded-lg text-xs font-semibold bg-white border border-gray-200 hover:border-indigo-300 disabled:opacity-40">{copied ? '✓ Copied' : '⧉ Export all'}</button>
                <button onClick={() => { if (confirm(`Delete "${current.name}"? The articles stay in Drafts.`)) { onDeleteCollection?.(current.id); setOpen(null) } }} className="h-8 px-2 rounded-lg text-xs text-gray-500 hover:text-red-600 hover:bg-white">Delete</button>
                <button onClick={() => setOpen(null)} className="h-8 px-2 rounded-lg text-xs text-gray-500 hover:bg-white" title="Close">✕</button>
              </div>
              {parts.length === 0
                ? <p className="px-4 py-6 text-sm text-gray-400 text-center">Empty. Drag an article onto the tile above, or use “File in…” on any article below.</p>
                : <ul className="divide-y divide-gray-100">{parts.map((it, i) => row(it, { draggable: true, inCollection: true, index: i }))}</ul>}
            </div>
          )
        })()}

        <h4 className="text-xs font-semibold text-gray-500 mb-1.5">{collections.length > 0 ? 'Not in a collection' : ''} <span className="font-normal text-gray-400">{collections.length > 0 ? `· ${loose.length}` : ''}</span></h4>
        {loose.length === 0 ? <p className="text-sm text-gray-400">Nothing here.</p> : <ul className="sq-card divide-y divide-gray-100 overflow-hidden">{loose.map((it) => row(it, { draggable: !!onFile && collections.length > 0 }))}</ul>}
      </section>
    </div>
  )
}
