import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://dlc598.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
  "http://localhost:8791",
  "http://127.0.0.1:8791",
]);
const allowedTags = new Set(["Question", "Answer", "Scripture", "Category", "Difficulty"]);

function corsHeaders(origin: string | null) {
  const safeOrigin = origin && allowedOrigins.has(origin) ? origin : "https://dlc598.github.io";
  return {
    "Access-Control-Allow-Origin": safeOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };
}

function response(origin: string | null, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return response(origin, 405, { ok: false, error: "Method not allowed" });
  if (origin && !allowedOrigins.has(origin)) return response(origin, 403, { ok: false, error: "Origin not allowed" });

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return response(origin, 400, { ok: false, error: "Invalid JSON" });
  }

  if (typeof payload.website === "string" && payload.website.trim() !== "") {
    return response(origin, 200, { ok: true });
  }

  const questionId = typeof payload.question_id === "string" ? payload.question_id.trim() : "";
  const vote = Number(payload.vote);
  const tags = Array.isArray(payload.issue_tags) ? payload.issue_tags.filter((x): x is string => typeof x === "string") : [];
  const comment = typeof payload.comment === "string" ? payload.comment.trim() : "";
  const sessionId = typeof payload.anonymous_session_id === "string" ? payload.anonymous_session_id : "";
  const idempotencyKey = typeof payload.idempotency_key === "string" ? payload.idempotency_key : "";
  const appVersion = typeof payload.app_version === "string" ? payload.app_version.slice(0, 40) : "beta-0.1";
  const questionVersion = typeof payload.question_version === "string" ? payload.question_version.slice(0, 80) : null;

  if (!/^BTQ-\d{5}$/.test(questionId)) return response(origin, 400, { ok: false, error: "Invalid question ID" });
  if (vote !== 1 && vote !== -1) return response(origin, 400, { ok: false, error: "Invalid vote" });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) return response(origin, 400, { ok: false, error: "Invalid session" });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) return response(origin, 400, { ok: false, error: "Invalid request ID" });
  if (tags.some((tag) => !allowedTags.has(tag))) return response(origin, 400, { ok: false, error: "Invalid issue tag" });
  if (vote === -1 && tags.length === 0) return response(origin, 400, { ok: false, error: "Select at least one issue" });
  if (comment.length > 500) return response(origin, 400, { ok: false, error: "Comment is too long" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return response(origin, 500, { ok: false, error: "Service configuration unavailable" });
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const fiveSecondsAgo = new Date(Date.now() - 5_000).toISOString();
  const oneHourAgo = new Date(Date.now() - 3_600_000).toISOString();

  const [{ count: recentCount, error: recentError }, { count: hourlyCount, error: hourlyError }] = await Promise.all([
    db.from("feedback_events").select("feedback_event_id", { count: "exact", head: true }).eq("anonymous_session_id", sessionId).gte("submitted_at", fiveSecondsAgo),
    db.from("feedback_events").select("feedback_event_id", { count: "exact", head: true }).eq("anonymous_session_id", sessionId).gte("submitted_at", oneHourAgo),
  ]);

  if (recentError || hourlyError) return response(origin, 500, { ok: false, error: "Unable to validate request" });
  if ((recentCount ?? 0) >= 1 || (hourlyCount ?? 0) >= 30) return response(origin, 429, { ok: false, error: "Please wait before sending more feedback" });

  const { data: inserted, error } = await db.from("feedback_events").insert({
    idempotency_key: idempotencyKey,
    question_id: questionId,
    vote,
    issue_tags: tags,
    comment: comment || null,
    anonymous_session_id: sessionId,
    app_version: appVersion,
    question_version: questionVersion,
  }).select("feedback_event_id").single();

  if (error) {
    if (error.code === "23505") return response(origin, 200, { ok: true, duplicate: true });
    console.error(error);
    return response(origin, 500, { ok: false, error: "Feedback could not be saved" });
  }

  if (vote === -1 && inserted?.feedback_event_id) {
    EdgeRuntime.waitUntil(
      fetch(`${supabaseUrl}/functions/v1/ai-fix-question`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ question_id: questionId, trigger_feedback_event_id: inserted.feedback_event_id }),
      }).catch((err) => console.error("ai-fix-question trigger failed", err)),
    );
  }

  return response(origin, 201, { ok: true });
});
