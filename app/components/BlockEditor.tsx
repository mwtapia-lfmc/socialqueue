'use client'

import { useEffect, useRef, useState } from 'react'

// Paragraph tiles with handles. Splits the draft on blank lines; every edit, drag or arrow
// writes straight back to the draft as one string, so the textarea view stays in sync.
export default function BlockEditor({ content, onChange }: { content: string; onChange: (next: string) => void }) {
  const blocks = content.split(/\n{2,}/)
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [active, setActive] = useState<number | null>(null)
  const refs = useRef<(HTMLTextAreaElement | null)[]>([])

  const commit = (next: string[]) => onChange(next.join('\n\n'))
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= blocks.length) return
    const next = [...blocks]; const [b] = next.splice(from, 1); next.splice(to, 0, b)
    commit(next); setActive(to)
  }
  const edit = (i: number, text: string) => { const next = [...blocks]; next[i] = text; commit(next) }
  const remove = (i: number) => { if (blocks.length === 1) return edit(0, ''); commit(blocks.filter((_, k) => k !== i)); setActive(null) }
  const addAfter = (i: number) => { const next = [...blocks]; next.splice(i + 1, 0, ''); commit(next); setActive(i + 1) }

  // Keep each tile's height matched to its text
  useEffect(() => { refs.current.forEach((ta) => { if (ta) { ta.style.height = '0px'; ta.style.height = ta.scrollHeight + 'px' } }) }, [content])
  useEffect(() => { if (active != null) refs.current[active]?.focus() }, [active])

  const kind = (t: string) => /^#{1,6}\s/.test(t.trim()) ? 'heading' : /^(-|\*|\d+\.)\s/.test(t.trim()) ? 'list' : /^>/.test(t.trim()) ? 'quote' : /^---+$/.test(t.trim()) ? 'rule' : 'para'
  const words = (t: string) => t.trim() ? t.trim().split(/\s+/).length : 0

  return (
    <div className="space-y-2">
      {blocks.map((b, i) => {
        const k = kind(b)
        return (
          <div key={i}
            onDragOver={(e) => { if (dragging != null) { e.preventDefault(); setOver(i) } }}
            onDragLeave={() => setOver((o) => (o === i ? null : o))}
            onDrop={(e) => { e.preventDefault(); if (dragging != null) move(dragging, i); setDragging(null); setOver(null) }}
            className={`group flex gap-2 rounded-xl border bg-white/80 transition ${dragging === i ? 'opacity-40' : ''} ${over === i && dragging !== i ? 'border-indigo-400 ring-2 ring-indigo-200' : active === i ? 'border-indigo-300' : 'border-gray-200'}`}>
            <div draggable onDragStart={(e) => { setDragging(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }} onDragEnd={() => { setDragging(null); setOver(null) }}
              title="Drag to move" className="flex flex-col items-center justify-between py-2 pl-2 pr-1 cursor-grab active:cursor-grabbing select-none text-gray-300 group-hover:text-gray-500">
              <span className="text-base leading-none tracking-tighter">⋮⋮</span>
              <span className="text-[10px] tabular-nums text-gray-400">{i + 1}</span>
            </div>
            <div className="flex-1 min-w-0 py-2">
              <textarea
                ref={(el) => { refs.current[i] = el }}
                value={b}
                onFocus={() => setActive(i)}
                onChange={(e) => edit(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); move(i, i - 1) }
                  if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); move(i, i + 1) }
                  if (e.key === 'Enter' && !e.shiftKey && e.currentTarget.selectionStart === b.length && b.trim()) { e.preventDefault(); addAfter(i) }
                  if (e.key === 'Backspace' && b === '' && blocks.length > 1) { e.preventDefault(); remove(i); setActive(Math.max(0, i - 1)) }
                }}
                rows={1}
                placeholder={i === 0 ? 'Start writing…' : 'New paragraph'}
                className={`w-full resize-none bg-transparent focus:outline-none leading-relaxed overflow-hidden ${k === 'heading' ? 'text-lg font-bold' : k === 'quote' ? 'italic text-gray-700 pl-3 border-l-2 border-gray-300' : 'text-[15px]'}`}
              />
              <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition">
                <span className="uppercase tracking-wide">{k}</span>
                <span>· {words(b)} words</span>
                <span className="flex-1" />
                <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} className="px-1 hover:text-indigo-600 disabled:opacity-30">↑</button>
                <button type="button" onClick={() => move(i, i + 1)} disabled={i === blocks.length - 1} className="px-1 hover:text-indigo-600 disabled:opacity-30">↓</button>
                <button type="button" onClick={() => addAfter(i)} className="px-1 hover:text-indigo-600">+ below</button>
                <button type="button" onClick={() => { if (!b.trim() || confirm('Delete this paragraph?')) remove(i) }} className="px-1 hover:text-red-600">✕</button>
              </div>
            </div>
          </div>
        )
      })}
      <p className="text-[11px] text-gray-400 px-1">Drag ⋮⋮ or use ↑↓ to move. Enter at the end of a tile starts a new one. ⌥↑ / ⌥↓ moves the tile you're in.</p>
    </div>
  )
}
