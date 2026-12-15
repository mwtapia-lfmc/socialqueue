import { userClient } from '../../lib/supabaseServer'
import { publishItem } from '../../lib/publish'
import { publishBlogItem, unpublishBlogItem } from '../../lib/blog'

export async function POST(request: Request) {
  const db = userClient(request)
  const { id, action } = await request.json()
  const { data: item, error } = await db.from('items').select('*').eq('id', id).single()
  if (error || !item) return Response.json({ error: 'Item not found' }, { status: 404 })
  if (item.kind !== 'post') {
    // Longform goes to the blog (Substack is still a manual paste)
    const result = action === 'unpublish' ? await unpublishBlogItem(db, item) : await publishBlogItem(db, item)
    return Response.json(result, { status: result.status === 'failed' ? 400 : 200 })
  }
  const result = await publishItem(db, item)
  return Response.json(result)
}
