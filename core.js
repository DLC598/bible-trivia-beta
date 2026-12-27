/* Bible Trivia core: small pure helpers with no page or network code.
   Loaded by index.html before app.js, and by the Node tests in tests/. */
(function (root) {
  'use strict';
  const BT = {};

  BT.CATEGORY_SLUGS = { Doctrine: 'doctrine', Geography: 'geography', Gospels: 'gospels', History: 'history', People: 'people', Writings: 'writings' };
  BT.SHIELD_SIZES = { row: 120, tile: 216, banner: 384 };
  BT.BASE_COLUMNS = 'id,category,difficulty,question,answer,reference,passage_text,updated_at';
  BT.EXTRA_COLUMNS = 'explanation,translation';
  BT.CACHE_VERSION = 1;
  BT.CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // full re-download at least once a day

  /* ---------- ids ---------- */
  // crypto.randomUUID only exists on iOS 15.4+; fall back to getRandomValues, then Math.random.
  BT.uuid = function (c) {
    if (c && typeof c.randomUUID === 'function') { try { return c.randomUUID(); } catch (e) { /* fall through */ } }
    const b = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b);
    else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant 10xx
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  BT.isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v || ''));

  /* ---------- storage that never throws ---------- */
  // Private browsing, a full disk or a blocked storage setting can make localStorage throw.
  // Every read and write goes through here; a failure falls back to an in-memory copy.
  BT.safeStorage = function (getStorage) {
    const memory = {};
    function store() { try { return getStorage(); } catch (e) { return null; } }
    return {
      get(key) {
        const s = store();
        if (s) { try { const v = s.getItem(key); if (v !== null) return v; } catch (e) { /* use memory */ } }
        return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
      },
      set(key, value) {
        memory[key] = String(value);
        const s = store();
        if (!s) return false;
        try { s.setItem(key, String(value)); return true; } catch (e) { return false; }
      },
      remove(key) {
        delete memory[key];
        const s = store();
        if (s) { try { s.removeItem(key); } catch (e) { /* ignore */ } }
      },
      getJSON(key, fallback) {
        const raw = this.get(key);
        if (raw === null) return fallback;
        try { return JSON.parse(raw); } catch (e) { return fallback; }
      },
      setJSON(key, value) { return this.set(key, JSON.stringify(value)); }
    };
  };

  /* ---------- questions ---------- */
  BT.categoryOf = q => String((q && q.category) || 'Uncategorized').trim();
  BT.categoriesOf = questions => [...new Set(questions.map(BT.categoryOf))].sort();

  // Picks a question in a category that has not been seen this visit.
  // `seen` is a Set of ids that persists across category taps; when every question in the
  // category has been seen, that category's ids are cleared and the cycle starts again,
  // skipping the question just shown so it never appears twice in a row.
  BT.pickQuestion = function (questions, category, seen, rand = Math.random, lastId = null) {
    const pool = questions.filter(q => BT.categoryOf(q) === category);
    if (!pool.length) return null;
    let candidates = pool.filter(q => !seen.has(q.id));
    if (!candidates.length) {
      pool.forEach(q => seen.delete(q.id));
      candidates = pool.length > 1 ? pool.filter(q => q.id !== lastId) : pool;
    }
    const q = candidates[Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))];
    seen.add(q.id);
    return q;
  };

  /* ---------- question cache ---------- */
  BT.fingerprintOf = function (rows) {
    let max = '';
    for (const r of rows) if (r && r.updated_at && String(r.updated_at) > max) max = String(r.updated_at);
    return { count: rows.length, maxUpdated: max || null };
  };
  BT.makeCache = (rows, now) => ({ v: BT.CACHE_VERSION, savedAt: now, fingerprint: BT.fingerprintOf(rows), rows });
  BT.isCacheUsable = cache => !!(cache && cache.v === BT.CACHE_VERSION && Array.isArray(cache.rows) && cache.rows.length && cache.fingerprint);
  // probe = { count, maxUpdated } from a one-row request. Unknown values force a refresh.
  BT.needsFullRefresh = function (cache, probe, now, maxAge = BT.CACHE_MAX_AGE_MS) {
    if (!BT.isCacheUsable(cache)) return true;
    if (!(now - cache.savedAt < maxAge)) return true;
    if (!probe || probe.count == null) return true;
    if (probe.count !== cache.fingerprint.count) return true;
    return (probe.maxUpdated || null) !== (cache.fingerprint.maxUpdated || null);
  };
  // "0-999/1050" -> 1050 ; "*/0" -> 0 ; missing or "*" total -> null
  BT.parseContentRangeTotal = function (header) {
    const m = /\/(\d+)\s*$/.exec(String(header || ''));
    return m ? Number(m[1]) : null;
  };
  BT.pageRanges = function (total, pageSize) {
    const out = [];
    for (let from = 0; from < total; from += pageSize) out.push([from, Math.min(total, from + pageSize) - 1]);
    return out;
  };
  // PostgREST answers 400 with code 42703 when a selected column does not exist.
  BT.isMissingColumnError = (status, body) => status === 400 && !!body && (body.code === '42703' || /does not exist/i.test(String(body.message || '')));

  /* ---------- answer screen ---------- */
  BT.citationOf = function (q) {
    const text = s => (typeof s === 'string' ? s.trim() : '');
    return {
      reference: text(q && q.reference),
      passage: text(q && q.passage_text),
      translation: text(q && q.translation) || 'ESV',
      explanation: text(q && q.explanation)
    };
  };

  /* ---------- request bodies (same fields the Edge Functions already accept) ---------- */
  BT.ISSUE_TAGS = ['Question', 'Answer', 'Scripture', 'Category', 'Difficulty'];
  BT.feedbackPayload = (q, vote, issueTags, comment, sessionId, idempotencyKey, appVersion) => ({
    question_id: q.id, vote, issue_tags: issueTags.filter(t => BT.ISSUE_TAGS.includes(t)), comment: String(comment || '').trim().slice(0, 500),
    anonymous_session_id: sessionId, idempotency_key: idempotencyKey, app_version: appVersion,
    question_version: q.updated_at || appVersion, website: ''
  });
  BT.learningPayload = (q, response, sessionId, idempotencyKey, appVersion) => ({
    question_id: q.id, response, anonymous_session_id: sessionId, idempotency_key: idempotencyKey,
    app_version: appVersion, question_version: q.updated_at || appVersion, website: ''
  });
  BT.goodVotePayload = (q, sessionId) => ({ question_id: q.id, anonymous_session_id: sessionId, website: '' });
  BT.questionSubmissionPayload = (f, sessionId) => ({
    question: String(f.question || '').trim(), category: f.category || '', difficulty: f.difficulty || '',
    answer: String(f.answer || '').trim(), scripture: String(f.scripture || '').trim(), anonymous_session_id: sessionId
  });
  BT.generalFeedbackPayload = (message, email) => ({ message: String(message || '').trim(), contact_email: String(email || '').trim() || null });

  /* ---------- session visit tracking ---------- */
  // One upsert per visit once the device knows its first-seen date and visit count.
  BT.sessionUpsert = function (local, sessionId, nowIso) {
    const visits = (Number(local && local.visits) || 0) + 1;
    const firstSeen = (local && local.firstSeen) || nowIso;
    return {
      body: { session_id: sessionId, first_seen_at: firstSeen, last_seen_at: nowIso, visit_count: visits },
      next: Object.assign({}, local, { firstSeen, visits })
    };
  };

  /* ---------- friendly error text ---------- */
  BT.errorText = function (err, fallback) {
    if (err && err.name === 'AbortError') return 'The connection timed out. Please try again.';
    if (err && err.status === 429) return 'Please wait a moment, then try again.';
    if (err && (err.offline || err.name === 'TypeError')) return 'You appear to be offline. Please try again.';
    return fallback;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = BT;
  else root.BT = BT;
})(typeof self !== 'undefined' ? self : this);
