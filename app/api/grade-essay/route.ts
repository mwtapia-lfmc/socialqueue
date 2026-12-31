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
  verdict: z.enum(['ship', 'one_fix', 'rework']), // the editor's call
  final: z.string(),                               // one line: the single thing to do next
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

Fill in, TERSE — the writer wants to do the words, not read yours:
- grade (letter like "B+"), score (0-100)
- premise: ONE sentence, max 18 words, plain: what the piece is really arguing (the point, not the topic). premise_clear: true only if a reader would say the same after one read.
- summary: one sentence, max 15 words.
- strengths: exactly 3, max 8 words each, no sentences.
- weaknesses: exactly 3, max 8 words each, blunt, no sentences.
- notes: 3-5, most important first. area ∈ Hook, Clarity, Structure, Voice, Specificity, Ending, Other. note: max 12 words, a headline not a paragraph. where: verbatim 3-10 word quote from the draft, or "" if whole-piece. how: 2-3 GENERATIVE questions, each max 16 words, ending in "?", separated by a space. The test: if the writer answers the question honestly in one or two sentences, that answer IS the fix and can go straight into the draft. Ask for the specific memory, image, claim, or line that is missing — e.g. "What did you actually see the last time you sat alone in the HOV lane?" or "If a friend asked what this piece is really saying, what would you tell them?" Never critique-as-question ("Where is the thesis?"), never imperatives, never rewritten sentences.
- verdict: "ship" (post it), "one_fix" (one thing stands between this and shipping), or "rework" (the premise or structure needs another pass). final: ONE line, max 14 words, the writer's main goal right now — e.g. "Fix the opening, then ship." or "Ship it." or "Decide what you're actually arguing first."`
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
