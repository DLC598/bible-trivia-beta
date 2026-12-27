const fs = require('fs'); const path = require('path');
const { JSDOM } = require('jsdom');
// Optional page-level check of index.html + core.js + app.js against the sample backend in tests/sample-mode.js.
// Needs jsdom (not used by the site):  npm i jsdom@24  then  node tests/app-smoke.cjs
const SITE = process.argv[2] || path.join(__dirname, '..'); const SAMPLE = process.argv[3] || path.join(__dirname, 'sample-mode.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');
function boot({ query = '', storage = {}, brokenStorage = false, patch } = {}) {
  const dom = new JSDOM(html, { url: 'https://example.org/bible-trivia-beta/' + query, runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window;
  w.Response = Response; w.fetch = async () => { throw new TypeError('no network'); };
  w.scrollTo = () => {};
  if (brokenStorage) Object.defineProperty(w, 'localStorage', { get() { throw new Error('SecurityError'); } });
  else for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  const run = file => { const sc = w.document.createElement('script'); sc.textContent = fs.readFileSync(file, 'utf8'); w.document.body.appendChild(sc); };
  run(SAMPLE);
  if (patch) patch(w);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  run(path.join(SITE, 'core.js'));
  run(path.join(SITE, 'app.js'));
  return w;
}
const visible = (w, id) => !w.document.getElementById(id).classList.contains('hidden');
const dump = w => { const o = {}; for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); o[k] = w.localStorage.getItem(k); } return o; };

(async () => {
  // 1. first visit
  let w = boot(); const d = w.document;
  ok(visible(w, 'loading'), 'first visit shows the loading card while questions download');
  await sleep(1200);
  ok(visible(w, 'home'), 'home screen appears after download');
  ok(d.querySelectorAll('#categories .category').length === 6, 'six category tiles');
  const tileSrc = d.querySelector('#categories source'); const tileImg = d.querySelector('#categories img');
  ok(tileSrc.getAttribute('srcset').endsWith('-216.webp') && tileImg.getAttribute('src').endsWith('-216.png'), 'tiles use 216px WebP with PNG fallback');
  ok(tileImg.getAttribute('width') === '216' && tileImg.loading !== 'lazy', 'tile images have size attributes and load immediately');
  ok([...d.querySelectorAll('#answerShieldRow img')].every(i => i.getAttribute('loading') === 'lazy' && i.getAttribute('src').endsWith('-120.png')), 'answer-screen row uses 120px images, lazy');
  ok(![...d.querySelectorAll('img')].some(i => i.getAttribute('src') === ''), 'no image has an empty src');
  const calls1 = w.__previewCalls;
  const qCalls = calls1.filter(c => c.path.endsWith('/questions'));
  ok(qCalls.length === 1 && qCalls[0].query.includes('explanation%2Ctranslation'), 'one question request, asking for the optional columns');
  const sessCalls = calls1.filter(c => c.path.endsWith('/app_sessions'));
  ok(sessCalls.length === 2 && sessCalls[0].method === 'GET' && sessCalls[1].method === 'POST', 'first visit: session read + create (original path)');
  ok(d.getElementById('announcementModal').classList.contains('hidden') === false, 'announcement pop-up shows');
  d.getElementById('announcementModalCloseBtn').click();
  ok(JSON.parse(w.localStorage.getItem('bibleTriviaSeenAnnouncementIds')).includes('sample-1'), 'announcement remembered as seen');
  ok(d.querySelector('.site-footer').textContent.includes('© 2001 by Crossway'), 'ESV notice is in the footer');

  // 2. question and answer flow
  d.querySelector('#categories .category[aria-label="Gospels"]').click();
  ok(visible(w, 'question'), 'category tap opens a question');
  ok(d.getElementById('qBannerWebp').getAttribute('srcset') === 'assets/banners/gospels-1170.webp', 'banner uses the 1170px WebP');
  const firstQ = d.getElementById('qText').textContent;
  d.getElementById('answerBtn').click();
  ok(visible(w, 'answer'), 'reveal opens the answer');
  const ref = d.getElementById('aRef').textContent, pass1 = d.getElementById('aPassage');
  ok(/Matthew 2:1|John 11:35/.test(ref), 'reference shown');
  ok(!pass1.classList.contains('hidden') && /\(ESV\)$/.test(pass1.textContent.trim()) && pass1.textContent.trim().startsWith('“'), 'passage quoted and tagged (ESV)');
  pass1.click();
  ok(pass1.parentElement.classList.contains('open') && pass1.getAttribute('aria-expanded') === 'true', 'tap expands the passage');
  d.getElementById('knewBtn').click(); await sleep(400);
  ok(d.getElementById('learningMessage').textContent === 'Saved: I Knew This', 'I Knew This saves');
  d.getElementById('badBtn').click();
  d.getElementById('submitFeedbackBtn').click();
  ok(d.getElementById('feedbackPanelMessage').textContent.includes('at least one area'), 'feedback without a tag asks for one inline (no alert)');
  d.getElementById('fbScripture').checked = true; d.getElementById('fbComment').value = ' wrong verse ';
  d.getElementById('submitFeedbackBtn').click(); await sleep(400);
  ok(d.getElementById('feedbackMessage').textContent === 'Thank you. Feedback saved.', 'Needs Attention feedback confirms');
  const fb = w.__previewCalls.filter(c => c.path.endsWith('/submit-feedback')).pop().body;
  ok(fb.vote === -1 && fb.issue_tags.join() === 'Scripture' && fb.comment === 'wrong verse' && /^BTQ-/.test(fb.question_id), 'feedback payload as before');
  // a question with no passage
  d.getElementById('answerRandomBtn').click();
  ok(visible(w, 'question'), 'random question works from the answer screen');
  // walk Gospels: both questions before a repeat
  w.eval('s.category="Gospels"; s.seen.clear(); s.current=null');
  const seen = new Set(); for (let i = 0; i < 2; i++) { w.eval('nextQuestion()'); seen.add(d.getElementById('qText').textContent); }
  ok(seen.size === 2, 'no repeat until the category is used up');
  // legacy row with empty passage
  w.eval('s.current=s.questions.find(q=>q.id==="BTQ-90004")'); d.getElementById('answerBtn').click();
  ok(d.getElementById('aPassage').classList.contains('hidden') && d.getElementById('aRef').textContent === 'Mark 1:9', 'empty passage is left out cleanly');

  // 3. retry keeps the same request id
  let failNext = true; const realFetch = w.fetch;
  w.fetch = async (u, o) => { if (String(u).includes('submit-feedback') && failNext) { failNext = false; w.__previewCalls.push({ path: '/functions/v1/submit-feedback', body: JSON.parse(o.body), failed: true }); throw new TypeError('Load failed'); } return realFetch(u, o); };
  w.eval('s.current=s.questions[0]; resetAnswerControls()');
  d.getElementById('badBtn').click(); d.getElementById('fbAnswer').checked = true;
  d.getElementById('submitFeedbackBtn').click(); await sleep(50);
  ok(/offline/.test(d.getElementById('feedbackPanelMessage').textContent) && !d.getElementById('submitFeedbackBtn').disabled, 'network error shows a message and Submit stays available to retry');
  d.getElementById('submitFeedbackBtn').click(); await sleep(400);
  const fbs = w.__previewCalls.filter(c => c.path.endsWith('/submit-feedback')).slice(-2);
  ok(fbs[0].body.idempotency_key === fbs[1].body.idempotency_key, 'retry reuses the same request id (no double count)');
  const store1 = dump(w);
  ok(JSON.parse(store1.bibleTriviaQuestionCache).rows.length === 12, 'questions saved on the device');

  // 4. repeat visit
  w = boot({ storage: store1 });
  ok(visible(w, 'home'), 'repeat visit: home shows at once from the saved questions');
  await sleep(1200);
  const q2 = w.__previewCalls.filter(c => c.path.endsWith('/questions'));
  ok(q2.length === 1 && q2[0].query.includes('limit=1'), 'repeat visit: only one tiny freshness check, no re-download');
  const s2 = w.__previewCalls.filter(c => c.path.endsWith('/app_sessions'));
  ok(s2.length === 1 && s2[0].method === 'POST' && s2[0].query.includes('on_conflict=session_id') && s2[0].body.visit_count === 2, 'repeat visit: one session upsert with visit 2');
  ok(w.document.getElementById('announcementModal').classList.contains('hidden'), 'seen announcement does not pop up again');

  // 5. changed bank on the server triggers a refresh
  const stale = JSON.parse(store1.bibleTriviaQuestionCache); stale.fingerprint.count = 11; stale.rows = stale.rows.slice(0, 11);
  w = boot({ storage: { ...store1, bibleTriviaQuestionCache: JSON.stringify(stale) } }); await sleep(1500);
  ok(w.eval('s.questions.length') === 12, 'when the server has changed, the saved copy is replaced in the background');

  // 6. offline with nothing saved -> error + retry
  w = boot({ query: '?fail' }); await sleep(800);
  ok(visible(w, 'error') && w.document.getElementById('retryBtn'), 'no connection and nothing saved: error card with Try Again');
  w.document.getElementById('retryBtn').click(); await sleep(1200);
  ok(visible(w, 'home'), 'Try Again loads the questions');

  // 7. offline with saved questions -> still works
  w = boot({ query: '?fail', storage: store1 }); await sleep(800);
  ok(visible(w, 'home') && w.eval('s.questions.length') === 12, 'offline with saved questions: app works');

  // 8. storage blocked entirely
  w = boot({ brokenStorage: true }); await sleep(1200);
  ok(visible(w, 'home'), 'storage that throws does not break loading');
  w.document.querySelector('#categories .category').click(); w.document.getElementById('answerBtn').click();
  w.document.getElementById('knewBtn').click(); await sleep(400);
  ok(w.document.getElementById('learningMessage').textContent.startsWith('Saved'), 'storage that throws does not break saving a response');

  // 9. database without the optional columns
  w = boot({ patch: win => { const f = win.fetch; win.fetch = async (u, o) => (String(u).includes('explanation') ? new Response(JSON.stringify({ code: '42703', message: 'column questions.explanation does not exist' }), { status: 400 }) : f(u, o)); } });
  await sleep(1500);
  ok(visible(w, 'home') && w.eval('s.questions.length') === 12, 'missing optional columns: falls back to the original columns');

  // 10. no crypto.randomUUID (older iPhones)
  w = boot({ patch: win => { Object.defineProperty(win, 'crypto', { value: { getRandomValues: a => require('crypto').webcrypto.getRandomValues(a) } }); } });
  await sleep(1200);
  ok(/^[0-9a-f-]{36}$/.test(w.localStorage.getItem('bibleTriviaAnonymousSessionId')), 'session id is created without crypto.randomUUID');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
