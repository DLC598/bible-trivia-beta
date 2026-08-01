import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const body = await req.json();
    const clean = (value: unknown, max = 2000) => typeof value === "string" ? value.trim().slice(0, max) : "";
    const question = clean(body.question);
    const answer = clean(body.answer);
    const scripture = clean(body.scripture);
    const category = clean(body.category, 100);
    const difficulty = clean(body.difficulty, 50);
    const sessionId = clean(body.anonymous_session_id, 64) || null;

    if (!question && !answer && !scripture) {
      return new Response(JSON.stringify({ ok: false, error: "Provide at least a question, answer, or Scripture passage." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey);
    const { data, error } = await supabase.from("question_submissions").insert({
      question: question || null,
      answer: answer || null,
      scripture: scripture || null,
      category: category || null,
      difficulty: difficulty || null,
      anonymous_session_id: sessionId,
    }).select("submission_id").single();

    if (error) throw error;

    EdgeRuntime.waitUntil(
      fetch(`${supabaseUrl}/functions/v1/ai-assist-submission`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ submission_id: data.submission_id }),
      }).catch((err) => console.error("ai-assist-submission trigger failed", err)),
    );

    return new Response(JSON.stringify({ ok: true, submission_id: data.submission_id }), { status: 201, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ ok: false, error: "Submission could not be saved." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
