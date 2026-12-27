-- PROPOSED ONLY. NOT APPLIED. Review before running anything.
-- Bible Trivia player-site upgrade, Dec 27, 2026.
-- The upgraded site works WITHOUT any of these changes. Each block is additive (no column is
-- dropped or renamed, no row is deleted) and can be applied on its own.

-------------------------------------------------------------------------------
-- 1. Optional context columns for the answer reveal (Titus requirement).
--    The app already asks for these and falls back cleanly when they are missing.
-------------------------------------------------------------------------------
alter table public.questions add column if not exists explanation text;   -- 1–2 sentence context note
alter table public.questions add column if not exists translation text;   -- null means ESV in the app
-- If you prefer a stored default instead of null:
-- alter table public.questions alter column translation set default 'ESV';

-------------------------------------------------------------------------------
-- 2. Triage status on general feedback (Titus requirement).
--    A column default means every new row is 'New' with no change to the app's request.
--    feedback_events already has processing_status (New -> Under Review -> ...), so nothing is needed there.
-------------------------------------------------------------------------------
alter table public.general_feedback add column if not exists processing_status text not null default 'New';

-------------------------------------------------------------------------------
-- 3. Keep questions.updated_at current on every edit.
--    The app's saved-question check compares (count, newest updated_at). If the Studio already
--    sets updated_at on every save (check first: select tgname from pg_trigger where tgrelid = 'public.questions'::regclass;),
--    skip this block. If not, this makes every edit, publish and retire visible to the check at once.
-------------------------------------------------------------------------------
create or replace function public.bt_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists bt_questions_touch_updated_at on public.questions;
create trigger bt_questions_touch_updated_at
  before update on public.questions
  for each row execute function public.bt_touch_updated_at();

-------------------------------------------------------------------------------
-- 4. Optional read-only triage view for Titus: feedback with the question's reference.
--    security_invoker keeps the existing Row Level Security (admins only).
-------------------------------------------------------------------------------
create or replace view public.feedback_triage
with (security_invoker = true) as
select f.feedback_event_id, f.submitted_at, f.processing_status, f.question_id,
       q.reference, q.category, f.vote, f.issue_tags, f.comment
from public.feedback_events f
left join public.questions q on q.id = f.question_id;

-------------------------------------------------------------------------------
-- 5. Check only (no change): one-request visit tracking needs session_id to be unique and the
--    public role to be allowed to insert and update app_sessions. If either is missing the app
--    notices the refusal once and goes back to the original read-then-write requests.
-------------------------------------------------------------------------------
-- select conname, contype from pg_constraint where conrelid = 'public.app_sessions'::regclass;
-- select policyname, cmd, roles from pg_policies where tablename = 'app_sessions';
