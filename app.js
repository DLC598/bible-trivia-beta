/* Bible Trivia public app. Plain JS, no build step. Pure helpers live in core.js (window.BT). */
'use strict';

/* ---------- settings ---------- */
const SUPABASE_URL = 'https://crmywofbrznzgxibdevr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_LV4AP960e5zTc4hTwCwTaw_Ha_e2B2J';
const QUESTIONS_URL = `${SUPABASE_URL}/rest/v1/questions`;
const ANNOUNCEMENTS_URL = `${SUPABASE_URL}/rest/v1/announcements`;
const FEEDBACK_URL = `${SUPABASE_URL}/functions/v1/submit-feedback`;
const LEARNING_URL = `${SUPABASE_URL}/functions/v1/submit-learning-response`;
const SUBMIT_QUESTION_URL = `${SUPABASE_URL}/functions/v1/submit-question`;
const GOOD_VOTE_URL = `${SUPABASE_URL}/functions/v1/submit-good-vote`;
const APP_SESSIONS_URL = `${SUPABASE_URL}/rest/v1/app_sessions`;
const QUESTION_VIEW_EVENTS_URL = `${SUPABASE_URL}/rest/v1/question_view_events`;
const GENERAL_FEEDBACK_URL = `${SUPABASE_URL}/rest/v1/general_feedback`;
const APP_VERSION = 'beta-0.8-efficiency';
const PAGE_SIZE = 1000; // Supabase returns at most 1,000 rows per request
const TIMEOUT_MS = 12000;

const KEYS = {
  session: 'bibleTriviaAnonymousSessionId',
  seenAnnouncements: 'bibleTriviaSeenAnnouncementIds',
  questionCache: 'bibleTriviaQuestionCache',
  sessionStats: 'bibleTriviaSessionStats'
};

const store = BT.safeStorage(() => window.localStorage);
const readHeaders = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
const restHeaders = { ...readHeaders, 'Content-Type': 'application/json', Prefer: 'return=minimal' };

/* ---------- state and screens ---------- */
const s = { questions: [], current: null, category: null, categories: [], seen: new Set(), announcements: [], loaded: false };
const $ = id => document.getElementById(id);
const fill = (box, nodes) => { box.textContent = ''; box.append(...nodes); };
const v = { loading: $('loading'), error: $('error'), home: $('home'), information: $('information'), question: $('question'), answer: $('answer'), submitQuestion: $('submitQuestion'), classNightSetup: $('classNightSetup'), classNightGame: $('classNightGame'), classNightDone: $('classNightDone'), classNightPrint: $('classNightPrint') };
let currentScreen = 'loading';
function show(name) {
  Object.values(v).forEach(x => { if (x) x.classList.add('hidden'); });
  v[name].classList.remove('hidden');
  currentScreen = name;
  document.body.classList.toggle('inner-screen', ['question', 'answer', 'submitQuestion', 'information', 'classNightSetup', 'classNightGame', 'classNightDone', 'classNightPrint'].includes(name));
  document.body.classList.toggle('no-header', name === 'question' || name === 'answer' || name === 'classNightGame' || name === 'classNightPrint');
  window.scrollTo(0, 0);
}

const el = {
  qText: $('qText'), aQuestion: $('aQuestion'), aText: $('aText'), aRef: $('aRef'), aPassage: $('aPassage'), aPassageText: $('aPassageText'), aExplain: $('aExplain'),
  answerBtn: $('answerBtn'), backBtn: $('backBtn'), nextBtn: $('nextBtn'), randomQuestionBtn: $('randomQuestionBtn'), answerRandomBtn: $('answerRandomBtn'),
  retryBtn: $('retryBtn'), errorText: $('errorText'),
  goodBtn: $('goodBtn'), badBtn: $('badBtn'), knewBtn: $('knewBtn'), learningBtn: $('learningBtn'),
  learningMessage: $('learningMessage'), feedbackMessage: $('feedbackMessage'), feedbackPanel: $('feedbackPanel'), feedbackPanelMessage: $('feedbackPanelMessage'),
  submitFeedbackBtn: $('submitFeedbackBtn'), cancelFeedbackBtn: $('cancelFeedbackBtn'), fbComment: $('fbComment'),
  fbChecks: { Question: $('fbQuestion'), Answer: $('fbAnswer'), Scripture: $('fbScripture'), Category: $('fbCategory'), Difficulty: $('fbDifficulty') },
  openSubmitQuestionBtn: $('openSubmitQuestionBtn'), openInformationBtn: $('openInformationBtn'), infoBackBtn: $('infoBackBtn'),
  openGeneralFeedbackBtn: $('openGeneralFeedbackBtn'), generalFeedbackPanel: $('generalFeedbackPanel'), gfMessage: $('gfMessage'), gfEmail: $('gfEmail'),
  submitGeneralFeedbackBtn: $('submitGeneralFeedbackBtn'), cancelGeneralFeedbackBtn: $('cancelGeneralFeedbackBtn'), generalFeedbackMessage: $('generalFeedbackMessage'),
  submitQuestionForm: $('submitQuestionForm'), submitQuestionBtn: $('submitQuestionBtn'), cancelQuestionBtn: $('cancelQuestionBtn'), submissionMessage: $('submissionMessage'),
  sqQuestion: $('sqQuestion'), sqCategory: $('sqCategory'), sqDifficulty: $('sqDifficulty'), sqAnswer: $('sqAnswer'), sqScripture: $('sqScripture'),
  updatesList: $('updatesList'), announcementModal: $('announcementModal'), announcementModalText: $('announcementModalText'), announcementModalCloseBtn: $('announcementModalCloseBtn')
};

/* ---------- network helpers ---------- */
function getSessionId() {
  let id = store.get(KEYS.session);
  if (!BT.isUuid(id)) { id = BT.uuid(window.crypto); store.set(KEYS.session, id); }
  return id;
}
// fetch with a time limit, so a paused database or a weak signal cannot hang the app.
async function fetchT(url, options = {}, ms = TIMEOUT_MS) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try { return await fetch(url, ctrl ? { ...options, signal: ctrl.signal } : options); }
  finally { if (timer) clearTimeout(timer); }
}
async function postJson(url, payload) {
  const response = await fetchT(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  let result = {};
  try { result = await response.json(); } catch (e) { /* empty body */ }
  if (!response.ok || result.ok === false) {
    const err = new Error(result.error || `Request failed (${response.status})`);
    err.status = response.status;
    throw err;
  }
  return result;
}
function setBusy(buttons, busy) { buttons.forEach(b => { if (b) b.disabled = busy; }); }

/* ---------- questions: saved copy first, refresh in the background ---------- */
async function fetchQuestionPage(select, from, to, withCount) {
  const params = new URLSearchParams({ select, status: 'eq.Published', order: 'id.asc' });
  const headers = { ...readHeaders, Range: `${from}-${to}` };
  if (withCount) headers.Prefer = 'count=exact';
  const response = await fetchT(`${QUESTIONS_URL}?${params}`, { cache: 'no-store', headers });
  if (!response.ok) {
    let body = null;
    try { body = await response.json(); } catch (e) { /* ignore */ }
    const err = new Error(`Question request failed (${response.status})`);
    err.missingColumn = BT.isMissingColumnError(response.status, body);
    throw err;
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Unexpected question response');
  return { rows, total: BT.parseContentRangeTotal(response.headers.get('Content-Range')) };
}
async function fetchAllPages(select) {
  const first = await fetchQuestionPage(select, 0, PAGE_SIZE - 1, true);
  if (first.rows.length < PAGE_SIZE) return first.rows;
  if (first.total != null) { // known total: fetch the remaining pages side by side
    const rest = await Promise.all(BT.pageRanges(first.total, PAGE_SIZE).slice(1).map(([a, b]) => fetchQuestionPage(select, a, b, false)));
    return first.rows.concat(...rest.map(p => p.rows));
  }
  const all = first.rows.slice(); // total unknown: one page after another
  for (let from = PAGE_SIZE; ; from += PAGE_SIZE) {
    const page = await fetchQuestionPage(select, from, from + PAGE_SIZE - 1, false);
    all.push(...page.rows);
    if (page.rows.length < PAGE_SIZE) return all;
  }
}
// Asks for the optional explanation/translation columns; if the database does not have them yet,
// asks again without them, so the app works before and after that column change.
async function fetchPublishedQuestions() {
  try { return await fetchAllPages(`${BT.BASE_COLUMNS},${BT.EXTRA_COLUMNS}`); }
  catch (e) { if (e.missingColumn) return fetchAllPages(BT.BASE_COLUMNS); throw e; }
}
// One tiny request: how many published questions, and when the newest one changed.
async function probeQuestions() {
  const params = new URLSearchParams({ select: 'updated_at', status: 'eq.Published', order: 'updated_at.desc.nullslast', limit: '1' });
  const response = await fetchT(`${QUESTIONS_URL}?${params}`, { cache: 'no-store', headers: { ...readHeaders, Prefer: 'count=exact' } });
  if (!response.ok) throw new Error(`Probe failed (${response.status})`);
  const rows = await response.json();
  return { count: BT.parseContentRangeTotal(response.headers.get('Content-Range')), maxUpdated: (rows[0] && rows[0].updated_at) || null };
}
function saveQuestionCache(rows) {
  if (!store.setJSON(KEYS.questionCache, BT.makeCache(rows, Date.now()))) console.warn('Question cache not saved (storage unavailable or full)');
}
function applyQuestions(rows) {
  s.questions = rows.filter(q => q && q.id);
  const categories = BT.categoriesOf(s.questions);
  const changed = categories.join('|') !== s.categories.join('|');
  s.categories = categories;
  if (changed || !s.loaded) { renderCategories(); renderShieldRow(); }
  s.loaded = true;
}
function showLoadError() {
  el.errorText.textContent = 'Published questions could not be loaded. Please check your connection and try again.';
  setBusy([el.retryBtn], false);
  show('error');
}
async function refreshQuestions(cache) {
  try {
    const probe = await probeQuestions();
    if (!BT.needsFullRefresh(cache, probe, Date.now())) return;
    const rows = await fetchPublishedQuestions();
    if (!rows.length) return; // never replace a good saved copy with an empty list
    saveQuestionCache(rows);
    applyQuestions(rows);
  } catch (e) { console.warn('Background question refresh failed; using saved questions', e); }
}
async function load() {
  const cache = store.getJSON(KEYS.questionCache, null);
  if (BT.isCacheUsable(cache)) {
    applyQuestions(cache.rows);
    if (currentScreen === 'loading' || currentScreen === 'error') show('home');
    refreshQuestions(cache);
    return;
  }
  show('loading');
  try {
    const rows = await fetchPublishedQuestions();
    if (!rows.length) throw new Error('No published questions found');
    saveQuestionCache(rows);
    applyQuestions(rows);
    show('home');
  } catch (e) { console.error(e); showLoadError(); }
}
el.retryBtn.onclick = () => { setBusy([el.retryBtn], true); load(); };

/* ---------- images ---------- */
function shieldPicture(slug, size, { lazy = false } = {}) {
  const picture = document.createElement('picture');
  const source = document.createElement('source');
  source.type = 'image/webp';
  source.srcset = `assets/shields/${slug}-${size}.webp`;
  const img = document.createElement('img');
  img.className = 'category-shield';
  img.src = `assets/shields/${slug}-${size}.png`;
  img.alt = ''; img.width = size; img.height = size;
  img.setAttribute('decoding', 'async');
  if (lazy) img.setAttribute('loading', 'lazy');
  picture.append(source, img);
  return picture;
}
function buildCategoryTile(category, { small = false } = {}) {
  const button = document.createElement('button');
  button.className = small ? 'category shield-tile' : 'category';
  button.type = 'button';
  button.setAttribute('aria-label', category);
  const slug = BT.CATEGORY_SLUGS[category];
  if (slug) button.appendChild(shieldPicture(slug, small ? BT.SHIELD_SIZES.row : BT.SHIELD_SIZES.tile, { lazy: small }));
  else button.classList.add('text-fallback');
  const label = document.createElement('span');
  label.className = 'category-label';
  label.textContent = category;
  button.appendChild(label);
  button.onclick = () => { s.category = category; nextQuestion(); };
  return button;
}
function renderCategories() { fill($('categories'), s.categories.map(c => buildCategoryTile(c))); }
function renderShieldRow() { const box = $('answerShieldRow'); if (box) fill(box, s.categories.map(c => buildCategoryTile(c, { small: true }))); }
function renderCategoryBanner(prefix, category) {
  const slug = BT.CATEGORY_SLUGS[category];
  const banner = $(`${prefix}BannerImg`), bannerWebp = $(`${prefix}BannerWebp`);
  const shield = $(`${prefix}BannerShield`), shieldWebp = $(`${prefix}BannerShieldWebp`);
  if (slug) {
    bannerWebp.srcset = `assets/banners/${slug}-1170.webp`;
    banner.src = `assets/banners/${slug}-1170.jpg`;
    shieldWebp.srcset = `assets/shields/${slug}-${BT.SHIELD_SIZES.banner}.webp`;
    shield.src = `assets/shields/${slug}-${BT.SHIELD_SIZES.banner}.png`;
  } else {
    [bannerWebp, shieldWebp].forEach(x => x.removeAttribute('srcset'));
    [banner, shield].forEach(x => x.removeAttribute('src'));
  }
  $(`${prefix}BannerName`).textContent = category || '';
}

/* ---------- question flow ---------- */
function trackQuestionView(category, questionId) {
  fetchT(QUESTION_VIEW_EVENTS_URL, { method: 'POST', keepalive: true, headers: restHeaders, body: JSON.stringify({ session_id: getSessionId(), category, question_id: questionId }) })
    .catch(e => console.warn('Question view tracking failed', e));
}
function nextQuestion() {
  const q = BT.pickQuestion(s.questions, s.category, s.seen, Math.random, s.current && s.current.id);
  if (!q) return;
  s.current = q;
  renderCategoryBanner('q', q.category);
  el.qText.textContent = q.question || '';
  resetAnswerControls();
  show('question');
  trackQuestionView(q.category, q.id);
}
function randomQuestion() {
  if (!s.categories.length) return;
  s.category = s.categories[Math.floor(Math.random() * s.categories.length)];
  nextQuestion();
}
function renderCitation(q) {
  const c = BT.citationOf(q);
  el.aRef.textContent = c.reference || 'No reference provided';
  el.aPassage.classList.toggle('hidden', !c.passage);
  el.aPassage.parentElement.classList.remove('open');
  el.aPassage.setAttribute('aria-expanded', 'false');
  el.aPassageText.textContent = c.passage ? `“${c.passage}” (${c.translation})` : '';
  el.aExplain.classList.toggle('hidden', !c.explanation);
  el.aExplain.textContent = c.explanation;
}
// The quote and note are clipped to a few lines so the answer screen still fits; a tap shows all of it.
function toggleCitation() {
  const open = el.aPassage.parentElement.classList.toggle('open');
  el.aPassage.setAttribute('aria-expanded', String(open));
}
el.aPassage.onclick = toggleCitation;
el.aExplain.onclick = toggleCitation;
el.answerBtn.onclick = () => {
  const q = s.current;
  if (!q) return;
  renderCategoryBanner('a', q.category);
  el.aQuestion.textContent = q.question || '';
  el.aText.textContent = q.answer || '';
  renderCitation(q);
  resetAnswerControls();
  show('answer');
};
function returnHome() { resetAnswerControls(); s.current = null; s.category = null; show('home'); }
el.backBtn.onclick = returnHome;
el.nextBtn.onclick = returnHome;
el.randomQuestionBtn.onclick = randomQuestion;
el.answerRandomBtn.onclick = randomQuestion;

/* ---------- learning response and question feedback ---------- */
// One request id per answer per action, reused on retry, so a retry after a timeout cannot double-count.
let requestKeys = {};
const requestKey = name => (requestKeys[name] = requestKeys[name] || BT.uuid(window.crypto));
function resetAnswerControls() {
  Object.values(el.fbChecks).forEach(x => { if (x) x.checked = false; });
  el.fbComment.value = '';
  el.feedbackPanel.classList.add('hidden');
  el.learningMessage.textContent = ''; el.feedbackMessage.textContent = ''; el.feedbackPanelMessage.textContent = '';
  [el.knewBtn, el.learningBtn, el.goodBtn, el.badBtn, el.submitFeedbackBtn, el.cancelFeedbackBtn].forEach(b => { b.disabled = false; b.classList.remove('selected'); });
  requestKeys = {};
}
async function handleLearning(responseValue, selectedButton) {
  const q = s.current;
  if (!q) return;
  setBusy([el.knewBtn, el.learningBtn], true);
  el.learningMessage.textContent = 'Saving…';
  try {
    await postJson(LEARNING_URL, BT.learningPayload(q, responseValue, getSessionId(), requestKey(`learn:${responseValue}`), APP_VERSION));
    [el.knewBtn, el.learningBtn].forEach(b => b.classList.remove('selected'));
    selectedButton.classList.add('selected');
    el.learningMessage.textContent = responseValue === 'Knew It' ? 'Saved: I Knew This' : 'Saved: Still Learning';
  } catch (e) {
    console.error('Learning response failed', e);
    el.learningMessage.textContent = BT.errorText(e, 'Could not save. Please try again.');
    setBusy([el.knewBtn, el.learningBtn], false);
  }
}
el.knewBtn.onclick = () => handleLearning('Knew It', el.knewBtn);
el.learningBtn.onclick = () => handleLearning('Still Learning', el.learningBtn);

el.goodBtn.onclick = async () => {
  const q = s.current;
  if (!q) return;
  setBusy([el.goodBtn, el.badBtn], true);
  el.feedbackMessage.textContent = 'Saving…';
  try {
    await postJson(GOOD_VOTE_URL, BT.goodVotePayload(q, getSessionId()));
    el.goodBtn.classList.add('selected');
    el.feedbackMessage.textContent = 'Thank you. Feedback saved.';
  } catch (e) {
    console.error('Good vote submit failed', e);
    el.feedbackMessage.textContent = BT.errorText(e, 'Feedback could not be saved. Please try again.');
    setBusy([el.goodBtn, el.badBtn], false);
  }
};
el.badBtn.onclick = () => { if (!s.current) return; el.feedbackPanel.classList.remove('hidden'); el.feedbackMessage.textContent = ''; el.feedbackPanelMessage.textContent = ''; };
el.cancelFeedbackBtn.onclick = () => el.feedbackPanel.classList.add('hidden');
el.submitFeedbackBtn.onclick = async () => {
  const q = s.current;
  if (!q) return;
  const issueTags = BT.ISSUE_TAGS.filter(tag => el.fbChecks[tag] && el.fbChecks[tag].checked);
  if (!issueTags.length) { el.feedbackPanelMessage.textContent = 'Please select at least one area that needs attention.'; return; }
  setBusy([el.submitFeedbackBtn, el.cancelFeedbackBtn], true);
  el.feedbackPanelMessage.textContent = 'Sending…';
  try {
    await postJson(FEEDBACK_URL, BT.feedbackPayload(q, -1, issueTags, el.fbComment.value, getSessionId(), requestKey('feedback'), APP_VERSION));
    el.feedbackPanel.classList.add('hidden');
    el.badBtn.classList.add('selected');
    setBusy([el.goodBtn, el.badBtn], true);
    el.feedbackMessage.textContent = 'Thank you. Feedback saved.';
  } catch (e) {
    console.error('Feedback submit failed', e);
    el.feedbackPanelMessage.textContent = BT.errorText(e, 'Feedback could not be saved. Tap Submit Feedback to try again.');
    setBusy([el.submitFeedbackBtn, el.cancelFeedbackBtn], false);
  }
};

/* ---------- submit a question ---------- */
function resetSubmissionForm() { el.submitQuestionForm.reset(); el.submissionMessage.textContent = ''; setBusy([el.submitQuestionBtn, el.cancelQuestionBtn], false); }
el.openSubmitQuestionBtn.onclick = () => { resetSubmissionForm(); show('submitQuestion'); };
el.cancelQuestionBtn.onclick = returnHome;
el.submitQuestionForm.onsubmit = async event => {
  event.preventDefault();
  const payload = BT.questionSubmissionPayload({ question: el.sqQuestion.value, category: el.sqCategory.value, difficulty: el.sqDifficulty.value, answer: el.sqAnswer.value, scripture: el.sqScripture.value }, getSessionId());
  if (!payload.question && !payload.answer && !payload.scripture) { el.submissionMessage.textContent = 'Please provide at least a question, answer, or Scripture passage.'; return; }
  setBusy([el.submitQuestionBtn, el.cancelQuestionBtn], true);
  el.submissionMessage.textContent = 'Submitting…';
  try {
    await postJson(SUBMIT_QUESTION_URL, payload);
    el.submitQuestionForm.reset();
    el.submissionMessage.textContent = 'Thank you. Your submission is now waiting for review.';
    el.submitQuestionBtn.disabled = true;
    setTimeout(returnHome, 1800);
  } catch (e) {
    console.error('Question submission failed', e);
    el.submissionMessage.textContent = BT.errorText(e, e.message || 'Submission could not be saved. Please try again.');
    setBusy([el.submitQuestionBtn, el.cancelQuestionBtn], false);
  }
};

/* ---------- information page and general feedback ---------- */
function resetGeneralFeedbackForm() {
  el.gfMessage.value = ''; el.gfEmail.value = ''; el.generalFeedbackMessage.textContent = '';
  el.generalFeedbackPanel.classList.add('hidden');
  setBusy([el.submitGeneralFeedbackBtn, el.cancelGeneralFeedbackBtn], false);
}
el.openInformationBtn.onclick = () => { resetGeneralFeedbackForm(); show('information'); };
el.infoBackBtn.onclick = () => show('home');
el.openGeneralFeedbackBtn.onclick = () => { el.generalFeedbackPanel.classList.remove('hidden'); el.generalFeedbackMessage.textContent = ''; };
el.cancelGeneralFeedbackBtn.onclick = resetGeneralFeedbackForm;
el.submitGeneralFeedbackBtn.onclick = async () => {
  const payload = BT.generalFeedbackPayload(el.gfMessage.value, el.gfEmail.value);
  if (!payload.message) { el.generalFeedbackMessage.textContent = 'Please enter a message before submitting.'; return; }
  setBusy([el.submitGeneralFeedbackBtn, el.cancelGeneralFeedbackBtn], true);
  el.generalFeedbackMessage.textContent = 'Submitting…';
  try {
    const response = await fetchT(GENERAL_FEEDBACK_URL, { method: 'POST', headers: restHeaders, body: JSON.stringify(payload) });
    if (!response.ok) { const err = new Error(`Request failed (${response.status})`); err.status = response.status; throw err; }
    el.generalFeedbackMessage.textContent = 'Thank you. Your feedback has been sent.';
    setTimeout(resetGeneralFeedbackForm, 1800);
  } catch (e) {
    console.error('General feedback submission failed', e);
    el.generalFeedbackMessage.textContent = BT.errorText(e, 'Could not send feedback. Please try again.');
    setBusy([el.submitGeneralFeedbackBtn, el.cancelGeneralFeedbackBtn], false);
  }
};

/* ---------- announcements (Push Message) ---------- */
const seenAnnouncementIds = () => { const ids = store.getJSON(KEYS.seenAnnouncements, []); return Array.isArray(ids) ? ids.map(String) : []; };
function markAnnouncementSeen(id) {
  const ids = seenAnnouncementIds();
  if (!ids.includes(String(id))) { ids.push(String(id)); store.setJSON(KEYS.seenAnnouncements, ids); }
}
async function fetchAnnouncements() {
  const params = new URLSearchParams({ select: 'announcement_id,message,created_at', order: 'created_at.desc' });
  const response = await fetchT(`${ANNOUNCEMENTS_URL}?${params}`, { cache: 'no-store', headers: readHeaders });
  if (!response.ok) throw new Error(`Announcements request failed (${response.status})`);
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}
const formatAnnouncementDate = value => (value ? new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '');
function renderAnnouncements() {
  if (!s.announcements.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No updates yet.';
    fill(el.updatesList, [empty]);
    return;
  }
  fill(el.updatesList, s.announcements.map(a => {
    const item = document.createElement('div');
    item.className = 'update-item';
    const date = document.createElement('p');
    date.className = 'update-date';
    date.textContent = formatAnnouncementDate(a.created_at);
    const message = document.createElement('p');
    message.className = 'update-message';
    message.textContent = a.message || '';
    item.append(date, message);
    return item;
  }));
}
let pendingAnnouncementId = null;
el.announcementModalCloseBtn.onclick = () => {
  if (pendingAnnouncementId != null) { markAnnouncementSeen(pendingAnnouncementId); pendingAnnouncementId = null; }
  el.announcementModal.classList.add('hidden');
};
async function initAnnouncements() {
  try {
    s.announcements = await fetchAnnouncements();
    renderAnnouncements();
    const latest = s.announcements[0];
    if (latest && !seenAnnouncementIds().includes(String(latest.announcement_id))) {
      el.announcementModalText.textContent = latest.message || '';
      pendingAnnouncementId = latest.announcement_id;
      el.announcementModal.classList.remove('hidden');
    }
  } catch (e) { console.warn('Announcements could not be loaded', e); renderAnnouncements(); }
}

/* ---------- anonymous visit tracking ---------- */
// Usual case: one upsert per visit. The first visit on a device (or if the upsert is refused)
// uses the original read-then-write requests and remembers the result for next time.
async function legacyTrackSession(id, now, local) {
  const getRes = await fetchT(`${APP_SESSIONS_URL}?select=visit_count,first_seen_at&session_id=eq.${id}`, { headers: readHeaders });
  const rows = getRes.ok ? await getRes.json() : [];
  let next;
  if (rows.length) {
    next = { firstSeen: rows[0].first_seen_at || now, visits: (rows[0].visit_count || 0) + 1 };
    await fetchT(`${APP_SESSIONS_URL}?session_id=eq.${id}`, { method: 'PATCH', headers: restHeaders, body: JSON.stringify({ last_seen_at: now, visit_count: next.visits }) });
  } else {
    next = { firstSeen: now, visits: 1 };
    await fetchT(APP_SESSIONS_URL, { method: 'POST', headers: restHeaders, body: JSON.stringify({ session_id: id, first_seen_at: now, last_seen_at: now, visit_count: 1 }) });
  }
  if (getRes.ok) store.setJSON(KEYS.sessionStats, { ...local, ...next });
}
async function trackSession() {
  const id = getSessionId();
  const now = new Date().toISOString();
  const local = store.getJSON(KEYS.sessionStats, null);
  try {
    if (local && local.firstSeen && local.upsert !== 'no') {
      const { body, next } = BT.sessionUpsert(local, id, now);
      const res = await fetchT(`${APP_SESSIONS_URL}?on_conflict=session_id`, { method: 'POST', headers: { ...restHeaders, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body) });
      if (res.ok) { store.setJSON(KEYS.sessionStats, next); return; }
      if (res.status < 400 || res.status >= 500) return; // server trouble: try again next visit
      store.setJSON(KEYS.sessionStats, { ...local, upsert: 'no' }); // refused: use the original way from now on
    }
    await legacyTrackSession(id, now, local || {});
  } catch (e) { console.warn('Session tracking failed', e); }
}

/* ---------- start ---------- */
load();
initAnnouncements();
trackSession();
// Offline support for the app's own files. Skipped in the sample preview.
if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.BT_PREVIEW) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline support unavailable', e)));
}
