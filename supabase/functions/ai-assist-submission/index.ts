import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";

const MODEL = "claude-opus-5";
const CATEGORIES = ["Doctrine", "Geography", "Gospels", "History", "People", "Writings"];
const DIFFICULTIES = ["Easy", "Medium", "Hard"];

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const responseSchema = {
  type: "object",
  properties: {
    category: { anyOf: [{ type: "string", enum: CATEGORIES }, { type: "null" }] },
    difficulty: { anyOf: [{ type: "string", enum: DIFFICULTIES }, { type: "null" }] },
    scripture: { type: ["string", "null"] },
    question: { type: ["string", "null"] },
    answer: { type: ["string", "null"] },
    changes_summary: { type: "string" },
  },
  required: ["category", "difficulty", "scripture", "question", "answer", "changes_summary"],
  additionalProperties: false,
};

const systemPrompt = `You are an editorial assistant for a Bible trivia app, helping triage a question submitted by a player. A human editor will review your suggestions before anything is published — nothing you produce goes live automatically.

Rules:
- Only fill in category or difficulty if it is currently missing/empty. Never overwrite a category or difficulty the submitter already provided, even if you'd choose differently.
- category must be one of: ${CATEGORIES.join(", ")}. difficulty must be one of: ${DIFFICULTIES.join(", ")}. Leave null if you cannot confidently determine it.
- For scripture, only fix obviously malformed reference formatting (e.g. stray punctuation, inconsistent spacing). Never look up, invent, or change which passage is referenced — if the reference is missing or you are not confident it is malformed, leave it null.
- For question and answer, you may lightly clean up grammar, spelling, and phrasing while preserving the submitter's intended meaning. Do not change the substance of the question, the correct answer, or any theological claim. Leave null if no cleanup is needed.
- changes_summary is always required: a short, human-readable note (under 200 characters) describing what you changed and why, or stating that no changes were needed.`;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { ok: false, error: "Method not allowed" });

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(400, { ok: false, error: "Invalid JSON" });
  }

  const submissionId = typeof payload.submission_id === "string" ? payload.submission_id.trim() : "";
  if (!/^[0-9a-f-]{36}$/i.test(submissionId)) return json(400, { ok: false, error: "Invalid submission ID" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!supabaseUrl || !serviceKey) return json(500, { ok: false, error: "Service configuration unavailable" });
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  if (!anthropicKey) {
    console.error(`ANTHROPIC_API_KEY not set; skipping AI assist for submission ${submissionId}`);
    return json(200, { ok: true, skipped: "no_api_key" });
  }

  const { data: submission, error: subError } = await db
    .from("question_submissions")
    .select("*")
    .eq("submission_id", submissionId)
    .maybeSingle();
  if (subError || !submission || submission.status !== "Pending") {
    return json(200, { ok: true, skipped: "submission_not_eligible" });
  }

  const client = new Anthropic({ apiKey: anthropicKey });

  const userPrompt = JSON.stringify({
    question: submission.question,
    answer: submission.answer,
    scripture: submission.scripture,
    category: submission.category,
    difficulty: submission.difficulty,
  });

  let result: {
    category: string | null;
    difficulty: string | null;
    scripture: string | null;
    question: string | null;
    answer: string | null;
    changes_summary: string;
  } | null = null;
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
      output_config: { format: { type: "json_schema", schema: responseSchema } },
    });
    const textBlock = response.content.find((b) => b.type === "text");
    result = textBlock && "text" in textBlock ? JSON.parse(textBlock.text) : null;
  } catch (err) {
    console.error(`Claude call failed for submission ${submissionId}`, err instanceof Error ? err.message : err);
    return json(200, { ok: true, skipped: "ai_call_failed" });
  }

  if (!result) return json(200, { ok: true, assisted: false });

  const updatePayload: Record<string, unknown> = {};
  if (!submission.category && result.category) updatePayload.category = result.category;
  if (!submission.difficulty && result.difficulty) updatePayload.difficulty = result.difficulty;
  if (typeof result.scripture === "string" && result.scripture.trim()) updatePayload.scripture = result.scripture.trim();
  if (typeof result.question === "string" && result.question.trim()) updatePayload.question = result.question.trim();
  if (typeof result.answer === "string" && result.answer.trim()) updatePayload.answer = result.answer.trim();

  if (Object.keys(updatePayload).length === 0) {
    return json(200, { ok: true, assisted: false });
  }

  const noteLine = `[AI ${new Date().toISOString()}] ${result.changes_summary}`;
  updatePayload.review_note = submission.review_note ? `${submission.review_note}\n${noteLine}` : noteLine;

  const { error: updateError } = await db.from("question_submissions").update(updatePayload).eq("submission_id", submissionId);
  if (updateError) {
    console.error(updateError);
    return json(200, { ok: true, assisted: false, error: "update_failed" });
  }

  return json(200, { ok: true, assisted: true });
});
