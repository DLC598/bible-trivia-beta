// Run with: node --test tests/   (Node 18+, no packages needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const BT = require('../core.js');

const q = (id, category, updated_at = '2026-01-01T00:00:00Z') => ({ id, category, updated_at, question: `Q ${id}`, answer: 'A' });
const bank = [q('BTQ-00001', 'Gospels'), q('BTQ-00002', 'Gospels'), q('BTQ-00003', 'Gospels'), q('BTQ-00004', 'History'), q('BTQ-00005', ' History ')];

test('pickQuestion never repeats until the category is used up', () => {
  const seen = new Set(); const got = [];
  for (let i = 0; i < 3; i++) got.push(BT.pickQuestion(bank, 'Gospels', seen).id);
  assert.equal(new Set(got).size, 3);
});
test('pickQuestion starts a new cycle without showing the same question twice in a row', () => {
  for (let run = 0; run < 50; run++) {
    const seen = new Set(); let last = null;
    for (let i = 0; i < 12; i++) { const p = BT.pickQuestion(bank, 'Gospels', seen, Math.random, last && last.id); assert.notEqual(p.id, last && last.id); last = p; }
  }
});
test('pickQuestion keeps other categories\' history and trims category names', () => {
  const seen = new Set(['BTQ-00004']);
  BT.pickQuestion(bank, 'Gospels', seen);
  assert.equal(BT.pickQuestion(bank, 'History', seen).id, 'BTQ-00005');
  assert.ok(seen.has('BTQ-00004'));
});
test('pickQuestion handles a one-question category and an empty one', () => {
  const seen = new Set();
  const one = [q('BTQ-00009', 'Doctrine')];
  assert.equal(BT.pickQuestion(one, 'Doctrine', seen).id, 'BTQ-00009');
  assert.equal(BT.pickQuestion(one, 'Doctrine', seen, Math.random, 'BTQ-00009').id, 'BTQ-00009');
  assert.equal(BT.pickQuestion(bank, 'Writings', seen), null);
});
test('pickQuestion is safe when random returns 1', () => {
  assert.ok(BT.pickQuestion(bank, 'Gospels', new Set(), () => 0.9999999999).id);
});
test('categoriesOf is sorted and unique', () => {
  assert.deepEqual(BT.categoriesOf(bank), ['Gospels', 'History']);
});

test('cache: a fresh, matching cache is reused', () => {
  const c = BT.makeCache(bank, 1000);
  assert.ok(BT.isCacheUsable(c));
  assert.equal(BT.needsFullRefresh(c, { count: 5, maxUpdated: '2026-01-01T00:00:00Z' }, 2000), false);
});
test('cache: count change, newer edit, old age, unknown probe or bad cache all force a refresh', () => {
  const c = BT.makeCache(bank, 1000);
  assert.equal(BT.needsFullRefresh(c, { count: 4, maxUpdated: '2026-01-01T00:00:00Z' }, 2000), true);
  assert.equal(BT.needsFullRefresh(c, { count: 5, maxUpdated: '2026-02-01T00:00:00Z' }, 2000), true);
  assert.equal(BT.needsFullRefresh(c, { count: 5, maxUpdated: '2026-01-01T00:00:00Z' }, 1000 + BT.CACHE_MAX_AGE_MS), true);
  assert.equal(BT.needsFullRefresh(c, { count: null, maxUpdated: null }, 2000), true);
  assert.equal(BT.needsFullRefresh(c, null, 2000), true);
  assert.equal(BT.needsFullRefresh({ v: 0, rows: bank }, { count: 5 }, 2000), true);
  assert.equal(BT.isCacheUsable({ v: 1, rows: [], fingerprint: {} }), false);
});
test('fingerprint uses the newest updated_at and the row count', () => {
  const fp = BT.fingerprintOf([q('A', 'x', '2026-03-01'), q('B', 'x', '2026-05-01'), { id: 'C' }]);
  assert.deepEqual(fp, { count: 3, maxUpdated: '2026-05-01' });
});
test('Content-Range parsing and page ranges', () => {
  assert.equal(BT.parseContentRangeTotal('0-999/1050'), 1050);
  assert.equal(BT.parseContentRangeTotal('*/0'), 0);
  assert.equal(BT.parseContentRangeTotal('0-999/*'), null);
  assert.equal(BT.parseContentRangeTotal(null), null);
  assert.deepEqual(BT.pageRanges(1050, 1000), [[0, 999], [1000, 1049]]);
  assert.deepEqual(BT.pageRanges(1000, 1000), [[0, 999]]);
});
test('missing optional column is recognised', () => {
  assert.equal(BT.isMissingColumnError(400, { code: '42703', message: 'column questions.explanation does not exist' }), true);
  assert.equal(BT.isMissingColumnError(400, { code: 'PGRST100' }), false);
  assert.equal(BT.isMissingColumnError(500, { code: '42703' }), false);
});

test('safeStorage survives storage that throws on every call', () => {
  const broken = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); }, removeItem() { throw new Error('x'); } };
  const st = BT.safeStorage(() => broken);
  assert.equal(st.set('k', 'v'), false);
  assert.equal(st.get('k'), 'v'); // kept in memory for this visit
  assert.deepEqual(st.getJSON('missing', []), []);
  st.remove('k');
  assert.equal(st.get('k'), null);
});
test('safeStorage survives localStorage being unreachable and bad JSON', () => {
  const st = BT.safeStorage(() => { throw new Error('blocked'); });
  assert.equal(st.setJSON('a', { x: 1 }), false);
  assert.deepEqual(st.getJSON('a', null), { x: 1 });
  const map = new Map();
  const ok = BT.safeStorage(() => ({ getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }));
  ok.set('bad', '{not json');
  assert.equal(ok.getJSON('bad', 'fallback'), 'fallback');
  assert.equal(ok.setJSON('good', [1]), true);
  assert.equal(map.get('good'), '[1]');
});

test('uuid works with randomUUID, with only getRandomValues, and with no crypto at all', () => {
  const webcrypto = require('node:crypto').webcrypto;
  assert.ok(BT.isUuid(BT.uuid(webcrypto)));
  assert.ok(BT.isUuid(BT.uuid({ getRandomValues: a => webcrypto.getRandomValues(a) })));
  assert.ok(BT.isUuid(BT.uuid(undefined)));
  assert.ok(BT.isUuid(BT.uuid({ randomUUID() { throw new Error('insecure context'); }, getRandomValues: a => webcrypto.getRandomValues(a) })));
  assert.equal(BT.isUuid('not-a-uuid'), false);
});

test('feedback payload keeps the exact fields the submit-feedback function accepts', () => {
  const p = BT.feedbackPayload(q('BTQ-00001', 'Gospels'), -1, ['Answer', 'Typo', 'Scripture'], '  wrong verse  ', 'sid', 'key', 'beta-0.8');
  assert.deepEqual(Object.keys(p).sort(), ['anonymous_session_id', 'app_version', 'comment', 'idempotency_key', 'issue_tags', 'question_id', 'question_version', 'vote', 'website'].sort());
  assert.deepEqual(p.issue_tags, ['Answer', 'Scripture']); // unknown tags would be rejected by the server
  assert.equal(p.comment, 'wrong verse');
  assert.equal(p.question_version, '2026-01-01T00:00:00Z');
  assert.equal(p.website, '');
  assert.equal(BT.feedbackPayload({ id: 'BTQ-00002' }, -1, ['Question'], 'x'.repeat(600), 's', 'k', 'v').comment.length, 500);
});
test('learning, good-vote, question and general feedback payloads match the originals', () => {
  assert.deepEqual(Object.keys(BT.learningPayload(q('BTQ-00001'), 'Knew It', 's', 'k', 'v')).sort(), ['anonymous_session_id', 'app_version', 'idempotency_key', 'question_id', 'question_version', 'response', 'website']);
  assert.deepEqual(BT.goodVotePayload({ id: 'BTQ-00001' }, 's'), { question_id: 'BTQ-00001', anonymous_session_id: 's', website: '' });
  assert.deepEqual(BT.questionSubmissionPayload({ question: ' Who? ', category: 'People', difficulty: '', answer: ' Paul ', scripture: '' }, 's'),
    { question: 'Who?', category: 'People', difficulty: '', answer: 'Paul', scripture: '', anonymous_session_id: 's' });
  assert.deepEqual(BT.generalFeedbackPayload(' Hi ', ' '), { message: 'Hi', contact_email: null });
});
test('session upsert counts visits and keeps the first-seen date', () => {
  const first = BT.sessionUpsert(null, 'sid', '2026-12-27T10:00:00Z');
  assert.deepEqual(first.body, { session_id: 'sid', first_seen_at: '2026-12-27T10:00:00Z', last_seen_at: '2026-12-27T10:00:00Z', visit_count: 1 });
  const second = BT.sessionUpsert(first.next, 'sid', '2026-12-28T10:00:00Z');
  assert.equal(second.body.visit_count, 2);
  assert.equal(second.body.first_seen_at, '2026-12-27T10:00:00Z');
});
test('citation: ESV by default, other translation when given, empty passage left out', () => {
  assert.deepEqual(BT.citationOf({ reference: 'John 3:16', passage_text: ' For God so loved ', explanation: '' }), { reference: 'John 3:16', passage: 'For God so loved', translation: 'ESV', explanation: '' });
  assert.equal(BT.citationOf({ reference: 'Ps 23:1', passage_text: 'x', translation: 'KJV' }).translation, 'KJV');
  assert.deepEqual(BT.citationOf({ reference: null, passage_text: null }), { reference: '', passage: '', translation: 'ESV', explanation: '' });
});
test('error text for timeout, rate limit, offline and other errors', () => {
  const abort = new Error('x'); abort.name = 'AbortError';
  assert.match(BT.errorText(abort, 'f'), /timed out/);
  assert.match(BT.errorText(Object.assign(new Error('x'), { status: 429 }), 'f'), /wait/);
  assert.match(BT.errorText(new TypeError('Load failed'), 'f'), /offline/);
  assert.equal(BT.errorText(new Error('x'), 'fallback'), 'fallback');
});
