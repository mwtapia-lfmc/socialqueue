import { requireUser, signInFirst } from '../../lib/requireUser'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'

// On request only: one worked example for a single grading note. The grader itself never rewrites.
const Fix = z.object({
  passage: z.string(),  // the writer's own words at issue, copied verbatim from the draft
  example: z.string(),  // one way the passage could read, in their voice
  why: z.string(),      // one or two sentences on what the example changes and why it works
})

export async function POST(request: Request) {
  if (!(await requireUser(request))) return signInFirst()
  const { title, text, note } = await request.json()
  if (!text?.trim() || !note?.note) return Response.json({ error: 'Nothing to work on' }, { status: 400 })
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return Response.json({ error: 'AI not configured' }, { status: 500 })
  try {
    const client = new Anthropic({ apiKey })
    const prompt = `A writer (voice: real, plain, millennial, West Coast, anti-corporate) got this editing note on their draft and asked to see ONE example of how to fix it.

${title ? `Title: ${title}\n` : ''}
Draft:
"""
${String(text).slice(0, 24000)}
"""

Note (${note.area}): ${note.note}
${note.where ? `Where: "${note.where}"` : ''}
${note.how ? `Suggested moves: ${note.how}` : ''}

Rules: passage must be copied VERBATIM from the draft (the exact sentence or sentences the note is about; if the note is about the whole piece, pick the single most relevant sentence or paragraph). example rewrites only that passage, same length give or take, in the writer's voice — no corporate polish, no em-dash soup, no new facts they didn't give. why explains the change in one or two sentences.`
    const run = () => client.messages.parse({
      model: 'claude-sonnet-5',
      max_tokens: 2500,
      messages: [{ role: 'user', content: prompt }],
      output_config: { format: zodOutputFormat(Fix) },
    })
    let msg = await run()
    if (!msg.parsed_output) msg = await run()
    if (!msg.parsed_output) throw new Error(`Could not build an example (${msg.stop_reason})`)
    return Response.json(msg.parsed_output)
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: 500 })
  }
}
