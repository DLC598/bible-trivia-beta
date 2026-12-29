/* Studio trivia QA: read-only checks over a question list.
   Nothing here writes to a database or changes the rows it is given. */
(function (root) {
  'use strict';
  const Books = (typeof module !== 'undefined' && module.exports)
    ? require('./books.js')
    : root.BTBooks;
  const QA = {};
  QA.BOOKS = Books.BOOKS;
  QA.BOOK_NAMES = Books.BOOK_NAMES;
  QA.canonicalBook = Books.canonicalBook;
  QA.bookFromReference = Books.bookFromReference;
  QA.shortBook = Books.shortBook;

  QA.DEFAULTS = { nearThreshold: 0.7, thinThreshold: 3, longQuestionChars: 160, status: 'Published' };

  QA.normalizeText = function (s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’‘`]/g, "'")
      .replace(/'s\b/g, 's')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const STOP = new Set('a an the of in on at to for from by with and or but is was were are be been do did does what who whom whose which when where why how that this these those it its as into than then there their they he she his her him i you we our your'.split(' '));

  QA.stem = function (w) {
    if (w.length <= 4 || /^\d+$/.test(w)) return w;
    for (const suf of ['ing', 'ed', 'es', 's', 'e']) {
      if (w.endsWith(suf) && !(suf === 's' && w.endsWith('ss')) && w.length - suf.length >= 3) return w.slice(0, -suf.length);
    }
    return w;
  };

  QA.contentTokens = function (s) {
    const out = new Set();
    for (const w of QA.normalizeText(s).split(' ')) {
      if (!w || STOP.has(w)) continue;
      out.add(QA.stem(w));
    }
    return out;
  };

  function jaccard(x, y) {
    if (x.size === 0 && y.size === 0) return 1;
    let inter = 0;
    for (const t of x) if (y.has(t)) inter++;
    const union = x.size + y.size - inter;
    return union === 0 ? 0 : inter / union;
  }

  QA.similarity = (a, b) => jaccard(QA.contentTokens(a), QA.contentTokens(b));

  QA.bookOf = function (q) {
    if (q && q.book) {
      const named = Books.canonicalBook(q.book);
      if (named) return named;
    }
    return Books.bookFromReference(q && q.reference);
  };

  QA.selectQuestions = function (questions, status) {
    const want = status || 'Published';
    return (questions || []).filter(q => {
      if (!q) return false;
      if (want === 'all') return q.status !== 'Removed';
      return q.status === want;
    });
  };

  QA.findDuplicates = function (qs, nearThreshold) {
    const byKey = new Map();
    for (const q of qs) {
      const k = QA.normalizeText(q.question);
      if (!k) continue;
      const ids = byKey.get(k) || [];
      ids.push(q.id);
      byKey.set(k, ids);
    }
    const exact = [...byKey.entries()].filter(([, ids]) => ids.length > 1).map(([key, ids]) => ({ key, ids }));
    const tokens = qs.map(q => ({ id: q.id, key: QA.normalizeText(q.question), t: QA.contentTokens(q.question) }));
    const near = [];
    for (let i = 0; i < tokens.length; i++) {
      for (let j = i + 1; j < tokens.length; j++) {
        const x = tokens[i], y = tokens[j];
        if (x.key === y.key) continue;
        const lo = Math.min(x.t.size, y.t.size);
        const hi = Math.max(x.t.size, y.t.size);
        if (hi === 0 || lo / hi < nearThreshold) continue;
        const score = jaccard(x.t, y.t);
        if (score >= nearThreshold) near.push({ a: x.id, b: y.id, score: Math.round(score * 100) / 100 });
      }
    }
    near.sort((p, q) => q.score - p.score);
    return { exact, near };
  };

  QA.auditCoverage = function (qs, thinThreshold) {
    const counts = new Map();
    const unknown = new Map();
    const missingBook = [];
    for (const q of qs) {
      const book = QA.bookOf(q);
      if (book) counts.set(book, (counts.get(book) || 0) + 1);
      else {
        const raw = (q.book && String(q.book).trim()) || Books.rawBookName(q.reference);
        if (raw) unknown.set(raw, (unknown.get(raw) || []).concat(q.id));
        else missingBook.push(q.id);
      }
    }
    const rows = Books.BOOKS.map((b, i) => {
      const count = counts.get(b.name) || 0;
      return { book: b.name, testament: b.testament, order: i + 1, count, status: count === 0 ? 'none' : count < thinThreshold ? 'thin' : 'ok' };
    });
    return {
      rows,
      zero: rows.filter(r => r.status === 'none').map(r => r.book),
      thin: rows.filter(r => r.status === 'thin').map(r => r.book),
      unknownBooks: [...unknown.entries()].map(([name, ids]) => ({ name, ids })),
      missingBook
    };
  };

  QA.answerInQuestion = function (question, answer) {
    const a = QA.normalizeText(answer);
    if (a.length < 3 || /^(yes|no|true|false|\d+)$/.test(a)) return false;
    return ` ${QA.normalizeText(question)} `.includes(` ${a} `);
  };

  QA.QUALITY_LABEL = {
    'missing-answer': 'Missing answer',
    'missing-reference': 'Missing reference',
    'answer-in-question': 'Answer appears in the question',
    'long-question': 'Very long question'
  };

  QA.auditQuality = function (qs, longQuestionChars) {
    const out = [];
    for (const q of qs) {
      if (!String(q.answer || '').trim()) out.push({ id: q.id, kind: 'missing-answer', detail: 'No answer given' });
      if (!String(q.reference || '').trim()) out.push({ id: q.id, kind: 'missing-reference', detail: 'No Scripture reference' });
      if (q.answer && QA.answerInQuestion(q.question, q.answer)) out.push({ id: q.id, kind: 'answer-in-question', detail: `“${q.answer}” is in the question` });
      if (String(q.question || '').length > longQuestionChars) out.push({ id: q.id, kind: 'long-question', detail: `${String(q.question).length} characters` });
    }
    return out;
  };

  QA.clampOptions = function (o) {
    const src = o || {};
    const n = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
    const status = ['Published', 'Draft', 'Retired', 'all'].includes(src.status) ? src.status : QA.DEFAULTS.status;
    return {
      nearThreshold: n(src.nearThreshold, 0.5, 0.95, QA.DEFAULTS.nearThreshold),
      thinThreshold: Math.round(n(src.thinThreshold, 1, 50, QA.DEFAULTS.thinThreshold)),
      longQuestionChars: Math.round(n(src.longQuestionChars, 60, 600, QA.DEFAULTS.longQuestionChars)),
      status
    };
  };

  QA.auditBank = function (questions, opts) {
    const options = QA.clampOptions(opts);
    const qs = QA.selectQuestions(questions, options.status);
    return {
      total: qs.length,
      options,
      questions: qs,
      duplicates: QA.findDuplicates(qs, options.nearThreshold),
      coverage: QA.auditCoverage(qs, options.thinThreshold),
      quality: QA.auditQuality(qs, options.longQuestionChars)
    };
  };

  QA.summaryLine = function (r) {
    return [
      `${r.total} questions`,
      `${r.duplicates.exact.length} exact duplicate ${r.duplicates.exact.length === 1 ? 'group' : 'groups'}`,
      `${r.duplicates.near.length} near-duplicate ${r.duplicates.near.length === 1 ? 'pair' : 'pairs'}`,
      `${r.coverage.zero.length} books with no questions`,
      `${r.coverage.thin.length} thin`,
      `${r.quality.length} quality ${r.quality.length === 1 ? 'flag' : 'flags'}`
    ].join(' · ');
  };

  function md(s) { return String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' '); }

  QA.reportMarkdown = function (r, qs, sourceLabel, when) {
    const byId = new Map((qs || r.questions || []).map(q => [q.id, q]));
    const qText = id => (byId.get(id) && byId.get(id).question) || '';
    const day = (when || new Date()).toISOString().slice(0, 10);
    const L = [];
    L.push('# Bible Trivia question-bank audit', '');
    L.push(`Source: ${sourceLabel || 'Studio'}  `, `Run: ${day}  `, `Settings: near-duplicate similarity ≥ ${r.options.nearThreshold}, thin book < ${r.options.thinThreshold} questions, long question > ${r.options.longQuestionChars} characters`, '');
    L.push(`**${QA.summaryLine(r)}**`, '');
    L.push('This report was made from a read-only copy. Nothing in the bank was changed.', '');
    L.push('## Duplicates', '');
    if (!r.duplicates.exact.length && !r.duplicates.near.length) L.push('None found.', '');
    if (r.duplicates.exact.length) {
      L.push('### Exact (after ignoring case, punctuation and spacing)', '', '| IDs | Question |', '|---|---|');
      for (const g of r.duplicates.exact) L.push(`| ${md(g.ids.join(', '))} | ${md(qText(g.ids[0]))} |`);
      L.push('');
    }
    if (r.duplicates.near.length) {
      L.push('### Near', '', '| Similarity | ID A | ID B | Question A | Question B |', '|---|---|---|---|---|');
      for (const p of r.duplicates.near) L.push(`| ${p.score.toFixed(2)} | ${md(p.a)} | ${md(p.b)} | ${md(qText(p.a))} | ${md(qText(p.b))} |`);
      L.push('');
    }
    const c = r.coverage;
    L.push('## Book coverage', '');
    L.push(`${66 - c.zero.length} of 66 books have at least one question. ${c.zero.length} have none; ${c.thin.length} have fewer than ${r.options.thinThreshold}.`, '');
    if (c.unknownBooks.length) L.push(`Unknown book names: ${c.unknownBooks.map(u => `“${u.name}” (${u.ids.join(', ')})`).join('; ')}`, '');
    L.push('| # | Book | Testament | Questions | Status |', '|---|---|---|---|---|');
    for (const row of c.rows) L.push(`| ${row.order} | ${row.book} | ${row.testament} | ${row.count} | ${row.status === 'none' ? 'none' : row.status === 'thin' ? 'thin' : ''} |`);
    L.push('');
    L.push('## Quality flags', '');
    if (!r.quality.length) L.push('None found.', '');
    else {
      L.push('| ID | Flag | Detail |', '|---|---|---|');
      for (const f of r.quality) L.push(`| ${md(f.id)} | ${QA.QUALITY_LABEL[f.kind]} | ${md(f.detail)} |`);
      L.push('');
    }
    return L.join('\n');
  };

  QA.csvCell = function (v) {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  QA.reportCsv = function (r, qs) {
    const byId = new Map((qs || r.questions || []).map(q => [q.id, q]));
    const rows = [['section', 'finding', 'ids', 'book', 'detail']];
    for (const g of r.duplicates.exact) rows.push(['duplicates', 'exact duplicate', g.ids.join(' '), QA.bookOf(byId.get(g.ids[0]) || {}) || '', (byId.get(g.ids[0]) || {}).question || '']);
    for (const p of r.duplicates.near) rows.push(['duplicates', 'near duplicate', `${p.a} ${p.b}`, QA.bookOf(byId.get(p.a) || {}) || '', `similarity ${p.score.toFixed(2)}`]);
    for (const row of r.coverage.rows) rows.push(['coverage', row.status === 'ok' ? 'covered' : row.status === 'thin' ? 'thin coverage' : 'no questions', '', row.book, row.count]);
    for (const u of r.coverage.unknownBooks) rows.push(['coverage', 'unknown book name', u.ids.join(' '), u.name, '']);
    for (const id of r.coverage.missingBook) rows.push(['coverage', 'missing book', id, '', '']);
    for (const f of r.quality) rows.push(['quality', QA.QUALITY_LABEL[f.kind], f.id, QA.bookOf(byId.get(f.id) || {}) || '', f.detail]);
    return rows.map(row => row.map(QA.csvCell).join(',')).join('\r\n') + '\r\n';
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = QA;
  else root.StudioQA = QA;
})(typeof self !== 'undefined' ? self : this);
