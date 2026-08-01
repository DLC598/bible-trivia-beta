import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";

const MODEL = "claude-opus-5";
const HOURLY_AI_FLAG_LIMIT = 20;

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const responseSchema = {
  type: "object",
  properties: {
    should_edit: { type: "boolean" },
    question: { type: ["string", "null"] },
    answer: { type: ["string", "null"] },
    tags: { type: ["array", "null"], items: { type: "string" } },
    rationale: { type: "string" },
  },
  required: ["should_edit", "question", "answer", "tags", "rationale"],
  additionalProperties: false,
};

const systemPrompt = `You are an editorial assistant for a Bible trivia app. A player flagged a Published question as having a problem. Decide whether the question needs a fix.

Rules:
- Only propose an edit when you are highly confident it is a genuine improvement. If you are not confident, or the flagged issue is subjective or a matter of editorial taste, set should_edit to false and leave question/answer/tags as null.
- Never change or imply a change to the Scripture reference, doctrine, or any theological claim — you were not given the source passage text to verify against, so reference and doctrinal content are strictly out of scope.
- You may lightly correct grammar, clarity, or an unambiguous wording error in the question or answer text.
- You may add or correct short descriptive tags, but do not remove existing tags unless clearly wrong.
- Always explain your reasoning in rationale, even when should_edit is false — this is stored in an internal editorial log.`;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { ok: false, error: "Method not allowed" });

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(400, { ok: false, error: "Invalid JSON" });
  }

  const questionId = typeof payload.question_id === "string" ? payload.question_id.trim() : "";
  const feedbackEventId = typeof payload.trigger_feedback_event_id === "string" ? payload.trigger_feedback_event_id.trim() : "";
  if (!/^BTQ-\d{5}$/.test(questionId)) return json(400, { ok: false, error: "Invalid question ID" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!supabaseUrl || !serviceKey) return json(500, { ok: false, error: "Service configuration unavailable" });
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  if (!anthropicKey) {
    console.error(`ANTHROPIC_API_KEY not set; skipping AI fix for ${questionId}`);
    return json(200, { ok: true, skipped: "no_api_key" });
  }

  const oneHourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const { count: recentAiFlags, error: rateError } = await db
    .from("question_review_flags")
    .select("id", { count: "exact", head: true })
    .eq("flag_type", "ai_flagged")
    .gte("created_at", oneHourAgo);

  if (rateError) {
    console.error(rateError);
    return json(200, { ok: true, skipped: "rate_check_failed" });
  }
  if ((recentAiFlags ?? 0) >= HOURLY_AI_FLAG_LIMIT) {
    return json(200, { ok: true, skipped: "rate_limited" });
  }

  const { data: question, error: qError } = await db.from("questions").select("*").eq("id", questionId).maybeSingle();
  if (qError || !question || question.status !== "Published") {
    return json(200, { ok: true, skipped: "question_not_eligible" });
  }

  let feedback: { comment: string | null; issue_tags: string[] } | null = null;
  if (feedbackEventId) {
    const { data } = await db
      .from("feedback_events")
      .select("comment, issue_tags")
      .eq("feedback_event_id", feedbackEventId)
      .maybeSingle();
    if (data) feedback = { comment: data.comment, issue_tags: data.issue_tags ?? [] };
  }

  const client = new Anthropic({ apiKey: anthropicKey });

  const userPrompt = JSON.stringify({
    question_id: question.id,
    category: question.category,
    difficulty: question.difficulty,
    question: question.question,
    answer: question.answer,
    reference: question.reference,
    tags: question.tags ?? [],
    player_reported_issues: feedback?.issue_tags ?? [],
    player_comment: feedback?.comment ?? null,
  });

  let result: { should_edit: boolean; question: string | null; answer: string | null; tags: string[] | null; rationale: string } | null = null;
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
    console.error(`Claude call failed for ${questionId}`, err instanceof Error ? err.message : err);
    return json(200, { ok: true, skipped: "ai_call_failed" });
  }

  if (!result || !result.should_edit) {
    return json(200, { ok: true, edited: false });
  }

  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
    edit_count: (question.edit_count ?? 0) + 1,
  };
  if (typeof result.question === "string" && result.question.trim()) updatePayload.question = result.question.trim();
  if (typeof result.answer === "string" && result.answer.trim()) updatePayload.answer = result.answer.trim();
  if (Array.isArray(result.tags)) updatePayload.tags = result.tags.filter((t): t is string => typeof t === "string");

  const noteLine = `[AI ${new Date().toISOString()}] Auto-fix suggested from player feedback: ${result.rationale}`;
  updatePayload.internal_notes = question.internal_notes ? `${question.internal_notes}\n${noteLine}` : noteLine;

  const { error: updateError } = await db.from("questions").update(updatePayload).eq("id", questionId);
  if (updateError) {
    console.error(updateError);
    return json(200, { ok: true, edited: false, error: "update_failed" });
  }

  await db.from("question_review_flags").insert({
    question_id: questionId,
    flag_type: "ai_flagged",
    source_ref: feedbackEventId || null,
  });

  return json(200, { ok: true, edited: true });
});
