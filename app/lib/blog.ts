import type { SupabaseClient } from '@supabase/supabase-js'

// The public blog (a separate static site) reads longform marked for it from the
// `public_blog_posts` view and is rebuilt through a Vercel deploy hook. See MIGRATION.md §12.
export const BLOG_URL = (process.env.NEXT_PUBLIC_BLOG_URL || 'https://media-mike.vercel.app').replace(/\/+$/, '')
export const BLOG_HOST = BLOG_URL.replace(/^https?:\/\//, '')
export const blogPostUrl = (slug: string) => `${BLOG_URL}/posts/${slug}/`

// The last part of an article's address: "Who Owns the Feed?" -> "who-owns-the-feed"
export const blogSlug = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '')

// Asks Vercel to rebuild the blog. Returns a warning to show, or null when the rebuild started.
export async function rebuildBlog(): Promise<string | null> {
  const hook = process.env.BLOG_DEPLOY_HOOK_URL
  if (!hook) return 'Saved, but the blog was not rebuilt: BLOG_DEPLOY_HOOK_URL is not set in Vercel.'
  try {
    const r = await fetch(hook, { method: 'POST' })
    return r.ok ? null : `Saved, but the blog rebuild was refused (${r.status}).`
  } catch (e: any) {
    return `Saved, but the blog rebuild could not be started: ${String(e?.message || e)}`
  }
}

export async function publishBlogItem(db: SupabaseClient, item: any, opts: { rebuild?: boolean } = {}) {
  if (!item.blog_slug) return { status: 'failed', error: 'This article has no blog address yet' }
  if (!(item.title || '').trim() || !(item.content || '').trim()) return { status: 'failed', error: 'The article needs a title and some text first' }
  const log = { ...(item.publish_log || {}), blog: { ok: true, url: blogPostUrl(item.blog_slug) } }
  const { error } = await db.from('items').update({
    status: 'published',
    // Publishing again after an edit keeps the original date
    published_at: item.published_at ?? new Date().toISOString(),
    publish_log: log,
    updated_at: new Date().toISOString(),
  }).eq('id', item.id)
  if (error) return { status: 'failed', error: error.message }
  const warning = opts.rebuild === false ? null : await rebuildBlog()
  return { status: 'published', log, url: blogPostUrl(item.blog_slug), warning }
}

// Takes the article off the blog and returns it to drafts. Its address is kept so a later publish reuses it.
export async function unpublishBlogItem(db: SupabaseClient, item: any) {
  const { error } = await db.from('items').update({
    status: 'draft', schedule_date: null, schedule_time: null, publish_log: null, updated_at: new Date().toISOString(),
  }).eq('id', item.id)
  if (error) return { status: 'failed', error: error.message }
  return { status: 'draft', warning: await rebuildBlog() }
}
