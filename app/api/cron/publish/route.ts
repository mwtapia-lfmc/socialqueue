import { serviceClient } from '../../../lib/supabaseServer'
import { publishItem } from '../../../lib/publish'
import { publishBlogItem, rebuildBlog } from '../../../lib/blog'

function nowIn(tz: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date()).reduce((a, p) => ({ ...a, [p.type]: p.value }), {} as Record<string, string>)
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}` }
}

export async function GET(request: Request) {
  const auth = request.headers.get('authorization') || ''
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = serviceClient()
  const { date, time } = nowIn(process.env.DEFAULT_TZ || 'America/Los_Angeles')
  const { data: due, error } = await db
    .from('items')
    .select('*')
    .eq('status', 'scheduled')
    .eq('kind', 'post')
    .or(`schedule_date.lt.${date},and(schedule_date.eq.${date},schedule_time.lte.${time})`)
    .limit(20)
  if (error) return Response.json({ error: error.message }, { status: 500 })

  const results = []
  for (const item of due || []) results.push({ id: item.id, ...(await publishItem(db, item, { stagger: true })) })

  // Longform scheduled for the blog: mark each one published, then rebuild the blog once.
  // A missing blog_slug column (MIGRATION.md §12 not run yet) must not stop social posts, so errors are only reported.
  const { data: dueBlog, error: blogError } = await db
    .from('items')
    .select('*')
    .eq('status', 'scheduled')
    .eq('kind', 'blog')
    .not('blog_slug', 'is', null)
    .or(`schedule_date.lt.${date},and(schedule_date.eq.${date},schedule_time.lte.${time})`)
    .limit(20)
  const blog = []
  for (const item of dueBlog || []) {
    const r = await publishBlogItem(db, item, { rebuild: false })
    if (r.status === 'failed') await db.from('items').update({ status: 'failed', publish_log: { blog: { ok: false, error: r.error } } }).eq('id', item.id)
    blog.push({ id: item.id, status: r.status })
  }
  const blogWarning = blog.some((b) => b.status === 'published') ? await rebuildBlog() : null

  return Response.json({ checked: `${date} ${time}`, published: results, blog, blogError: blogError?.message, blogWarning })
}
