# Bible Trivia

A Scripture-learning app with an editorial admin tool ("the Studio") behind it. The usual path is reveal-and-self-report study, not a scored game. An optional **Class Night** mode on the home screen adds pass-and-play team scoring for a class or family. The host can pick several topics and several Bible books; the deck is the union of those choices. See "Content Philosophy" below.

**Live app:** https://dlc598.github.io/bible-trivia-beta/
**Studio (admin):** https://dlc598.github.io/bible-trivia-beta/admin.html

## Architecture

Static site — plain HTML/CSS/vanilla JS, no build step, no framework. Hosted on GitHub Pages, deployed automatically on every push to `main`.

- `index.html` / `core.js` / `app.js` / `style.css` / `learning.css` — the public app (`core.js` holds the small pure helpers that the tests check)
- `books.js` / `class-night.js` / `class-night-ui.js` / `class-night.css` — optional Class Night mode and the printable host sheet
- `qa.js` / `admin-qa.js` — read-only Trivia QA reports in the Studio
- `sw.js` — offline support for the public app's own files (network first for pages, scripts and styles; saved copy first for images and fonts). Bump `VERSION` in it when an image or font is replaced under the same file name.
- `assets/shields/*-120|216|384.webp` (+ `.png` fallbacks) and `assets/banners/*-1170.webp|jpg` — right-sized images the app uses. The 600 px shield PNGs and full-size banner JPGs are kept as masters.
- `assets/fonts/` — self-hosted Cinzel and EB Garamond (SIL Open Font License, see `OFL-*.txt`)
- `admin.html` + `admin-logic.js` (pure rules, tested), `admin-core.js` (loading and rendering), `admin-questions.js`, `admin-priority.js`, `admin-feedback.js`, `admin-import.js`, `admin-submissions.js`, `admin-coverage.js`, `admin.css`, `admin-modern.css` — the Studio
- `vendor/` — supabase-js 2.121.0 and SheetJS 0.18.5, served from this site (licences included). The Studio loads SheetJS only when the Import window opens.
- `data/questions.json` — a point-in-time export/backup artifact only. **Not live data** — Supabase is the source of truth for everything.

Backend is Supabase (project ref `crmywofbrznzgxibdevr`), accessed via the Supabase JS client (Studio) and three public Edge Functions (public app).

## Local development

There's no build step — just open `index.html` or `admin.html` directly, or serve the folder with any static file server. Changes to JS/CSS take effect on refresh. The Studio needs a live Supabase magic-link sign-in to do anything past the login screen (no local/offline auth).

## Deployment

Push to `main` → GitHub Pages redeploys automatically, usually within 1–2 minutes. There is no staging environment or CI pipeline currently.

## Supabase

**Authentication:** the Studio uses Supabase Auth passwordless email sign-in (magic link). The public app has no user accounts — anonymous visitors are tracked only by a browser-local UUID (`bibleTriviaAnonymousSessionId` in localStorage), used to prevent duplicate feedback/learning-response submissions.

**Admin authorization:** authentication (having a valid session) is separate from authorization (being allowed to see/edit data). A `is_feedback_admin()` database function checks the signed-in user's email against the `admin_allowlist` table. Row Level Security policies on every admin-facing table call this function — so authorization is enforced at the database layer, not just hidden in the UI. Signing in without being on the allowlist gets you a session but no usable data access.

**To add a new admin:** insert a row into `admin_allowlist` with their email. There's currently no UI for this — it's a direct database operation.

### Tables

| Table | Purpose |
|---|---|
| `questions` | The question bank. `status` (Draft/Published/Retired) controls what the public app can see; `reviewed`/`needs_more_work` track editorial review independently of publish status. |
| `question_submissions` | Public-submitted question ideas. Never auto-published — always Pending → editor review → Approved (creates a Draft in `questions`) or Rejected. |
| `feedback_events` | Player-submitted quality feedback (thumbs up/down + issue tags + comment). `processing_status` tracks the editorial workflow (New → Under Review → Revision Planned → Resolved/Dismissed). |
| `feedback_status_history` | Audit log of `feedback_events.processing_status` changes, written automatically by a database trigger. Includes who changed it (`changed_by_email`). |
| `learning_response_events` | "I Knew This" / "Still Learning" self-reports from players. |
| `admin_allowlist` | Emails authorized to use the Studio. |
| `feedback_question_summary` | A database view aggregating feedback counts per question (positive/negative counts, tagged count, latest activity, comment count) — not yet surfaced in the Studio UI as of this writing. |
| `question_editorial_backup_20260722` | Frozen backup taken before a bulk wording cleanup. Historical reference only. |

### Question ID format

Questions use stable, human-readable IDs like `BTQ-0001`. **IDs are immutable once created** — the Studio's editor locks the ID field when editing an existing question, because `feedback_events` and `learning_response_events` reference questions by this ID, and a changed ID would orphan that history.

### Edge Functions

Three public, unauthenticated Edge Functions mediate all anonymous writes (`submit-feedback`, `submit-learning-response`, `submit-question`) so anonymous users never get direct table-insert access — every public write passes through validation first.

## Editorial workflow

A question's **publish status** (Draft/Published/Retired) and **review status** (reviewed / needs more work) are independent. A question can be Published but not yet reviewed; a previously-reviewed question can later be flagged Needs More Work. The Review Queue in the Studio surfaces flagged questions first, then unreviewed ones.

Public submissions always go through human review before becoming live — see `question_submissions` above. This is a deliberate design choice, not a missing feature: automatic publication of public content was considered and rejected.

## Content philosophy

- Scripture before trivia — questions should draw the learner into Scripture, not just test recall of obscure facts.
- Clarity over cleverness — direct, naturally-worded questions over clever ones.
- Human editorial judgment is a feature. Every review-state, Draft/Published/Retired, and no-auto-publish choice in the schema protects this.
- Target audience: churches, Bible classes, individual Christians, families, serious Bible students — not a mass-market entertainment app.

## Automated tests

`node --test tests/core.test.js tests/class-night.test.js tests/qa.test.js` runs the logic tests with no packages (Node 18+).
`tests/app-smoke.cjs` is an optional page-level check of the real page against sample data (`tests/sample-mode.js`); it needs `npm i jsdom@24` first and is not part of the site.
`tests/class-night-smoke.cjs` is an optional page-level check of Class Night setup, multi-select decks, scoring buttons, and saved games; it also needs jsdom.

`node tests/logic.test.js` runs the Studio's logic tests with no packages.
`tests/studio-smoke.cjs` is an optional page-level check of the real `admin.html` against an in-memory sample backend (`tests/fake-supabase.js`, `tests/sample-data.js`); it needs `npm i --no-save jsdom@24`.

## Studio loading and saving

The Studio reads each table once per sign-in, in pages of 1,000 rows so the server's row cap never cuts a list short, and asks only for the columns it shows. After a save, removal, review, status change, publish or submission decision it updates just the changed rows in memory instead of reloading everything; only "Keep This — Remove Other" on a duplicate pair still reloads all data, because the database moves history between questions. If a part fails to load, its figures show "—" and the message says which part, instead of showing 0. Optional columns (`explanation`, `translation`, `created_by`, the triage columns) are used when they exist; if the database does not have them yet, the Studio leaves them out and remembers that for 6 hours or until sign-out.

## Saved questions on the device

The public app saves the published questions in the browser (`bibleTriviaQuestionCache`) and shows them at once on the next visit. In the background it asks for one row to compare the published count and newest `updated_at`; if either changed, or the saved copy is over a day old, it downloads the bank again. If the database is paused or the phone is offline, the saved copy keeps the app working; with nothing saved, the player sees a Try Again button.

## Testing checklist

There's no automated test suite. Before trusting a change, manually verify in a real browser:

- [ ] Studio magic-link sign-in and admin authorization
- [ ] Question Bank: search, filter, add, edit, publish/retire
- [ ] Review Queue: flagged-first ordering, marking reviewed/needs-more-work
- [ ] Feedback tab: filters, status changes, Edit Question button
- [ ] Submissions: review, edit, approve into Draft, reject
- [ ] Import: XLSX/CSV/JSON validation and duplicate detection
- [ ] Export: Published JSON download
- [ ] Public app: category selection, question flow, feedback submission, question submission, learning response
- [ ] Class Night: optional home-screen mode, multi-select topics and books, team scoring, host sheet print
- [ ] Studio Trivia QA: read-only report and Markdown/CSV export
- [ ] Confirm the public app only ever receives `status = Published` questions

## Backup and recovery

`data/questions.json` in the repo is a point-in-time snapshot, useful for disaster recovery but not kept automatically in sync — regenerate it via the Studio's Export feature before relying on it. `question_editorial_backup_20260722` preserves pre-cleanup question wording directly in the database.