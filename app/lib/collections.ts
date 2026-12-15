import type { Item } from '../components/UnifiedComposer'
import { seriesColor, type SeriesColor } from './seriesColor'

export interface Collection {
  id: string
  user_id?: string
  name: string
  emoji: string | null
  color: number
  sort_order: number
  created_at?: string
}

export const COLLECTION_EMOJIS = ['📚', '📖', '🗂', '📑', '🧵', '🎬', '🎙', '🧠', '✍️', '🗞', '🧭', '🔭', '🎯', '🪄', '🏛', '🌊']

// Palette index → the same color set series use, so collections and series feel like one family
export const collectionColor = (c: Collection | null | undefined): SeriesColor => seriesColor(c ? { sort_order: c.color } : null)

// Articles filed in a collection, in reading order (position first, then oldest first for ties)
export function partsOf(items: Item[], collectionId: string): Item[] {
  return items
    .filter((i) => i.collection_id === collectionId)
    .sort((a, b) => (a.collection_pos ?? 1e9) - (b.collection_pos ?? 1e9) || a.created_at.localeCompare(b.created_at))
}

// Everything in the collection as one document, ready to paste into Substack
export function stitch(c: Collection, parts: Item[]): string {
  const body = parts.map((p, i) => {
    const title = p.title?.trim() || `Part ${i + 1}`
    return `## ${title}\n\n${p.hook ? `*${p.hook.trim()}*\n\n` : ''}${p.content.trim()}`
  }).join('\n\n---\n\n')
  return `# ${c.emoji ? c.emoji + ' ' : ''}${c.name}\n\n${body}\n`
}
