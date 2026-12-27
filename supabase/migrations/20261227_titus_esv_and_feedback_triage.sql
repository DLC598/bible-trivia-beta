-- PROPOSED ONLY. NOT APPLIED. Review before running anything.
-- Bible Trivia Studio upgrade, Dec 27, 2026: Titus ESV authoring and feedback triage.
--
-- Safe to run more than once. Adds columns, one table, policies and indexes. It does not drop,
-- rename or delete anything and runs no UPDATE. (If translation is new, existing questions read 'ESV' through its default.)
-- The upgraded Studio works WITHOUT this file: it hides or disables the new fields until they exist.
--
-- Relationship to the player-site file (bible-trivia-site-upgraded/supabase/proposed/2026-12-27_player_site_upgrade_PROPOSED.sql):
--   * Its blocks 1 and 2 (questions.explanation / translation, general_feedback.processing_status) are repeated here
--     with the same definitions, so whichever file runs first adds them and the other skips them.
--   * Recommended order: run THIS file first, then the site file's blocks 3 to 5 if you want them.
--   * Only difference: this file gives questions.translation a default of 'ESV' (Titus's spec). The site file leaves it null;
--     the player app shows ESV for null either way.

begin;

-------------------------------------------------------------------------------
-- 1. Optional Titus columns on questions (the player site reads explanation and translation too).
-------------------------------------------------------------------------------
alter table public.questions add column if not exists explanation text;           -- 1–2 sentence context note
alter table public.questions add column if not exists translation text default 'ESV';
alter table public.questions alter column translation set default 'ESV';          -- also covers the case where the site file added it first
alter table public.questions add column if not exists created_by text;            -- e.g. 'Titus' for drafts Titus writes

-------------------------------------------------------------------------------
-- 2. Triage columns on player question feedback.
--    The live table is feedback_events (there is no question_feedback table). processing_status already exists there
--    and new rows already start as 'New' (submit-feedback Edge Function).
-------------------------------------------------------------------------------
alter table public.feedback_events add column if not exists resolution_note text;
alter table public.feedback_events add column if not exists resolved_by text;
alter table public.feedback_events add column if not exists resolved_at timestamptz;

-------------------------------------------------------------------------------
-- 3. Triage columns on general feedback (Information page messages).
--    Existing rows keep their current `status` value untouched; processing_status starts at 'New' for all of them.
--    Optional, NOT run here (it changes values): copy old values across once, if you want.
--    -- update public.general_feedback set processing_status = 'Dismissed' where lower(status) in ('closed','dismissed');
-------------------------------------------------------------------------------
alter table public.general_feedback add column if not exists processing_status text not null default 'New';
alter table public.general_feedback add column if not exists resolution_note text;
alter table public.general_feedback add column if not exists resolved_by text;
alter table public.general_feedback add column if not exists resolved_at timestamptz;

-------------------------------------------------------------------------------
-- 4. Allowed status values. Titus uses New, Titus_In_Progress, Titus_Resolved, Needs_Dan, Dismissed; the Studio keeps the
--    older Under Review, Revision Planned and Resolved too. If a CHECK constraint limits processing_status, the new values
--    would be refused (the Studio says so and puts the old value back). This block only REPORTS such constraints.
-------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select conrelid::regclass as tbl, conname, pg_get_constraintdef(oid) as def
    from pg_constraint
    where contype = 'c'
      and conrelid in ('public.feedback_events'::regclass, 'public.general_feedback'::regclass)
      and pg_get_constraintdef(oid) ilike '%processing_status%'
  loop
    raise notice 'CHECK constraint on %: % = %  -> see step 4b', r.tbl, r.conname, r.def;
  end loop;
end $$;
-- 4b. Only if step 4 printed a constraint: replace it with a wider list (run by hand, with the real constraint name).
-- alter table public.feedback_events drop constraint <name_from_step_4>;
-- alter table public.feedback_events add constraint feedback_events_processing_status_check check (processing_status in
--   ('New','Under Review','Revision Planned','Resolved','Dismissed','Titus_In_Progress','Titus_Resolved','Needs_Dan','open','resolved'));

-------------------------------------------------------------------------------
-- 5. Append-only change log, written by Titus (service role) and by the Studio's Revert button.
--    diff_json format the Studio reads: {"field": {"before": <old>, "after": <new>}, ...}
--    (it also accepts {"field": [old, new]} and {"before": {...}, "after": {...}}).
--    feedback_id is text so it can hold a feedback_events.feedback_event_id or a general_feedback.feedback_id.
-------------------------------------------------------------------------------
create table if not exists public.question_edit_log (
  id          bigint generated always as identity primary key,
  question_id text not null,
  feedback_id text,
  changed_by  text not null,
  diff_json   jsonb not null,
  reason      text,
  created_at  timestamptz not null default now()
);
create index if not exists question_edit_log_question_idx on public.question_edit_log (question_id, created_at desc);
create index if not exists question_edit_log_feedback_idx on public.question_edit_log (feedback_id) where feedback_id is not null;

alter table public.question_edit_log enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'question_edit_log' and policyname = 'Studio admins read the edit log') then
    create policy "Studio admins read the edit log" on public.question_edit_log
      for select to authenticated using (public.is_feedback_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'question_edit_log' and policyname = 'Studio admins add to the edit log') then
    create policy "Studio admins add to the edit log" on public.question_edit_log
      for insert to authenticated with check (public.is_feedback_admin());
  end if;
end $$;
-- Append-only: no update or delete policy exists, and the table privileges are removed as a second lock.
-- Titus writes with the service role, which bypasses RLS; keep that key server-side only.
revoke update, delete, truncate on public.question_edit_log from anon, authenticated;
revoke all on public.question_edit_log from anon;

-------------------------------------------------------------------------------
-- 6. Indexes for what the Studio and Titus filter on. All small; skip any you do not want.
-------------------------------------------------------------------------------
create index if not exists questions_status_idx            on public.questions (status);
create index if not exists questions_titus_drafts_idx      on public.questions (created_by) where status = 'Draft';
create index if not exists question_review_flags_open_idx  on public.question_review_flags (question_id) where resolved_at is null;
create index if not exists feedback_events_status_idx      on public.feedback_events (processing_status);
create index if not exists general_feedback_status_idx     on public.general_feedback (processing_status);

commit;

-------------------------------------------------------------------------------
-- Checks to run afterwards (read only):
-- select column_name from information_schema.columns where table_schema='public' and table_name in ('questions','feedback_events','general_feedback') order by table_name, column_name;
-- select policyname, cmd from pg_policies where tablename = 'question_edit_log';
-------------------------------------------------------------------------------
