// Studio trivia QA checks. Run: node --test tests/qa.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const QA = require('../qa.js');

const row = (id, extra = {}) => ({
  id,
  status: extra.status || 'Published',
  question: extra.question || `Question ${id}?`,
  answer: extra.answer === undefined ? `Answer ${id}` : extra.answer,
  reference: extra.reference === undefined ? 'John 1:1' : extra.reference,
  difficulty: extra.difficulty || 'Easy',
  category: extra.category || 'Gospels',
  ...extra
});

test('books: all 66 in canonical order; common spellings resolve; misspellings stay unknown', () => {
  assert.equal(QA.BOOK_NAMES.length, 66);
  assert.equal(QA.BOOK_NAMES[0], 'Genesis');
  assert.equal(QA.BOOK_NAMES[65], 'Revelation');
  assert.equal(QA.canonicalBook('Phil'), 'Philippians');
  assert.equal(QA.canonicalBook('Psalm'), 'Psalms');
  assert.equal(QA.canonicalBook('Song of Songs'), 'Song of Solomon');
  assert.equal(QA.canonicalBook('Phillipians'), null);
  assert.equal(QA.bookFromReference('1 John 4:8'), '1 John');
  assert.equal(QA.bookFromReference('Phil 2:5-11'), 'Philippians');
});

test('duplicates: exact matches ignore case, punctuation and spacing', () => {
  const qs = [
    row('A', { question: 'Who built the ark?' }),
    row('B', { question: '  who  built the ARK!! ' }),
    row('C', { question: 'Who built the temple?' })
  ];
  const d = QA.findDuplicates(qs, 0.7);
  assert.deepEqual(d.exact.map(g => g.ids.slice().sort()), [['A', 'B']]);
  assert.equal(d.near.length, 0);
});

test('duplicates: near matches use the threshold; distinct look-alikes stay apart', () => {
  const near = QA.findDuplicates([
    row('A', { question: 'On what mountain did Moses receive the Ten Commandments?' }),
    row('B', { question: 'Moses received the Ten Commandments on which mountain?' })
  ], 0.7);
  assert.equal(near.near.length, 1);
  assert.ok(near.near[0].score >= 0.7);

  const distinct = QA.findDuplicates([
    row('1', { question: 'Who wrote the book of Romans?' }),
    row('2', { question: 'Who wrote the book of Galatians?' }),
    row('3', { question: 'How many books are in the Old Testament?' }),
    row('4', { question: 'How many books are in the New Testament?' })
  ], 0.7);
  assert.deepEqual(distinct.exact, []);
  assert.deepEqual(distinct.near, []);

  const pair = [
    row('A', { question: 'On what mountain did Moses receive the Ten Commandments?' }),
    row('B', { question: 'Moses received the Ten Commandments on which mountain?' })
  ];
  assert.ok(QA.findDuplicates(pair, 0.5).near.length >= QA.findDuplicates(pair, 0.95).near.length);
});

test('coverage: 66-book grid with none and thin flags; unknown book names listed', () => {
  const qs = [
    row('G1', { reference: 'Genesis 1:1' }),
    row('G2', { reference: 'Genesis 2:1' }),
    row('G3', { reference: 'Genesis 3:1' }),
    row('J1', { reference: 'John 3:16' }),
    row('U1', { reference: 'Phillipians 1:1' }),
    row('U2', { reference: 'Hezekiah 1:1' })
  ];
  const c = QA.auditCoverage(qs, 3);
  assert.equal(c.rows.length, 66);
  assert.deepEqual(c.rows.map(r => r.book), QA.BOOK_NAMES);
  assert.equal(c.rows[0].count, 3);
  assert.equal(c.rows[0].status, 'ok');
  assert.equal(c.rows.find(r => r.book === 'John').status, 'thin');
  assert.ok(c.zero.includes('Leviticus'));
  assert.ok(!c.zero.includes('Genesis'));
  assert.deepEqual(c.thin, ['John']);
  assert.deepEqual(c.unknownBooks.map(u => u.name).sort(), ['Hezekiah', 'Phillipians']);
});

test('quality: missing answer or reference, answer repeated in the question, over-long questions', () => {
  const long = 'Q'.repeat(161) + '?';
  const flags = QA.auditQuality([
    row('M1', { answer: '' }),
    row('M2', { reference: '' }),
    row('A1', { question: 'Who was Paul’s companion, Silas or Barnabas?', answer: 'Silas' }),
    row('A2', { question: 'Who denied Jesus three times?', answer: 'Peter' }),
    row('A3', { question: 'Was Jonah in a whale or a fish?', answer: 'No' }),
    row('L1', { question: long })
  ], 160);
  const ids = kind => flags.filter(f => f.kind === kind).map(f => f.id);
  assert.deepEqual(ids('missing-answer'), ['M1']);
  assert.deepEqual(ids('missing-reference'), ['M2']);
  assert.deepEqual(ids('answer-in-question'), ['A1']);
  assert.deepEqual(ids('long-question'), ['L1']);
});

test('audit is read-only and reports Published questions by default', () => {
  const qs = [
    row('P1', { status: 'Published', question: 'Same question?' }),
    row('P2', { status: 'Published', question: 'Same question?' }),
    row('D1', { status: 'Draft', question: 'Same question?' }),
    row('R1', { status: 'Removed', question: 'Same question?' })
  ];
  const frozen = JSON.parse(JSON.stringify(qs));
  Object.freeze(qs); qs.forEach(Object.freeze);
  const report = QA.auditBank(qs, { status: 'Published' });
  assert.equal(report.total, 2);
  assert.equal(report.duplicates.exact.length, 1);
  assert.deepEqual(qs.map(q => q.question), frozen.map(q => q.question));
});

test('report export: Markdown and CSV, with a formula guard', () => {
  const qs = [
    row('A', { question: 'Who built the ark?', answer: 'Noah', reference: 'Genesis 6:14' }),
    row('B', { question: 'Who built the ark?', answer: 'Noah', reference: 'Genesis 6:14' }),
    row('C', { question: 'Missing?', answer: '', reference: '' })
  ];
  const report = QA.auditBank(qs, { status: 'all' });
  const md = QA.reportMarkdown(report, qs, 'Studio bank', new Date('2026-12-29T12:00:00Z'));
  assert.match(md, /# Bible Trivia question-bank audit/);
  assert.match(md, /## Duplicates/);
  assert.match(md, /## Book coverage/);
  assert.match(md, /## Quality flags/);
  assert.match(md, /Nothing in the bank was changed/);
  assert.equal(md.split('\n').filter(l => /^\| \d+ \| /.test(l)).length, 66);
  const csv = QA.reportCsv(report, qs);
  assert.equal(csv.trim().split('\r\n')[0], 'section,finding,ids,book,detail');
  assert.equal(QA.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(QA.csvCell('a, "b"'), '"a, ""b"""');
});
