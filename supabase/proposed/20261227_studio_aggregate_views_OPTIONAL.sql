-- PROPOSED ONLY. NOT APPLIED. Optional; the upgraded Studio does not use these yet.
-- Today the Studio downloads question views (280 rows) and learning responses (103 rows) to count them per question,
-- which is tiny. If either table grows past about 20,000 rows, these views let the Studio download one row per question
-- instead. Switching over is a two-line change in admin-core.js (PARTS.views and PARTS.learning).
-- security_invoker keeps the existing Row Level Security of the underlying tables (admins only).

create or replace view public.studio_question_view_counts
with (security_invoker = true) as
select question_id, category, count(*)::int as views
from public.question_view_events
group by question_id, category;

create or replace view public.studio_learning_counts
with (security_invoker = true) as
select question_id,
       count(*) filter (where response = 'Knew It')::int as knew_it,
       count(*)::int as total
from public.learning_response_events
group by question_id;

create or replace view public.studio_visitor_counts
with (security_invoker = true) as
select count(*)::int as visitors, count(*) filter (where visit_count > 1)::int as returning_visitors
from public.app_sessions;

create index if not exists question_view_events_question_idx on public.question_view_events (question_id);
create index if not exists learning_response_events_question_idx on public.learning_response_events (question_id);
