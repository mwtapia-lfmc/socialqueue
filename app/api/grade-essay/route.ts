import { requireUser, signInFirst } from '../../lib/requireUser'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'

// The grade comes back as structured output, so a quoted phrase from the draft can never break the JSON
// (the old free-text JSON failed whenever a note quoted the writer's own double quotes).
const Grade = z.object({
  grade: z.string(),
  score: z.number(),
  premise: z.string(),        // what the piece is arguing, as the editor reads it
  premise_clear: z.boolean(), // false when the draft hedges or buries it
  summary: z.string(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()), // exactly three: the biggest things not working, bluntly
  notes: z.array(z.object({ area: z.string(), note: z.string(), where: z.string(), how: z.string() })),
})

export async function POST(request: Request) {
  if (!(await requireUser(request))) return signInFirst()
  const { title, text, kind = 'longform' } = await request.json()
  if (!text?.trim()) return Response.json({ error: 'Nothing to grade yet' }, { status: 400 })
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return Response.json({ error: 'AI not configured' }, { status: 500 })
  try {
    const client = new Anthropic({ apiKey })
    const prompt = `You are a tough but fair editor grading a ${kind === 'longform' ? 'Substack essay' : 'short post'} by a creator whose voice is real, plain, millennial, West Coast, anti-corporate. Grade it on: hook, clarity, structure and flow, voice, specificity (concrete examples over abstractions), and ending.

${title ? `Title: ${title}\n` : ''}
"""
${text.slice(0, 24000)}
"""

STRICT RULES: Do NOT rewrite, fix or paraphrase any of their sentences. Do not supply replacement wording. Notes point at what's working or not and why, and may quote a few words from the draft to show where. The writer will do the fixing.

Fill in: grade (letter like "B+"), score (0-100), premise (one sentence, in plain words: what this piece is really arguing or claiming, as a sharp reader would take it — not the topic, the point; if the draft never commits to one, say the closest thing it gestures at), premise_clear (true only if a reader would state that same premise after one read), summary (two sentences), strengths (2-3), weaknesses (EXACTLY 3 — the biggest things not working, one blunt line each, no softening), notes (3-6, most important first). For each note: area is one of Hook, Clarity, Structure, Voice, Specificity, Ending, Other; note says what's weak and why; where is a short verbatim quote (3-12 words) from the draft showing exactly where, or "" if it applies to the whole piece; how is 2-3 concrete, specific moves the writer can make to fix it (e.g. "cut the first two sentences and open on the reality-tv line", "name one show and one producer trick"), still without writing the sentences for them.`
    const run = () => client.messages.parse({
      model: 'claude-sonnet-5',
      max_tokens: 4000,
      messages: [{ role: 'user', content: prompt }],
      output_config: { format: zodOutputFormat(Grade) },
    })
    let msg = await run()
    if (!msg.parsed_output) msg = await run() // one retry if the first reply was cut off or empty
    if (!msg.parsed_output) throw new Error(`Could not read the grade (${msg.stop_reason})`)
    return Response.json(msg.parsed_output)
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: 500 })
  }
}
