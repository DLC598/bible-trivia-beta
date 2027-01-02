// Class Night scoring, undo, decks and host sheet. Run: node --test tests/class-night.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const CN = require('../class-night.js');

const q = (id, extra = {}) => ({
  id, category: extra.category || 'People', difficulty: extra.difficulty || 'Medium',
  question: extra.question || `Question ${id}?`, answer: extra.answer || `Answer ${id}`,
  reference: extra.reference || 'Philippians 1:1', ...extra
});
const bank = [
  q('BTQ-00001', { category: 'People', reference: 'Philippians 2:25', answer: 'Epaphroditus' }),
  q('BTQ-00002', { category: 'People', reference: 'Philippians 4:2', answer: 'Euodia' }),
  q('BTQ-00003', { category: 'History', reference: 'Acts 16:12', answer: 'Philippi' }),
  q('BTQ-00004', { category: 'Writings', reference: 'Phil 1:1', answer: 'Paul' }),
  q('BTQ-00005', { category: 'Gospels', reference: 'John 3:16', answer: 'God' }),
  q('BTQ-00006', { category: 'Doctrine', reference: 'Psalm 23:1', answer: 'The LORD' })
];

test('deck: category only, book only, and both together as a union', () => {
  assert.deepEqual(CN.filterDeck(bank, { category: 'People' }).map(x => x.id), ['BTQ-00001', 'BTQ-00002']);
  assert.deepEqual(CN.filterDeck(bank, { book: 'Philippians' }).map(x => x.id), ['BTQ-00001', 'BTQ-00002', 'BTQ-00004']);
  assert.deepEqual(CN.filterDeck(bank, { category: 'People', book: 'Philippians' }).map(x => x.id), ['BTQ-00001', 'BTQ-00002', 'BTQ-00004']);
  assert.equal(CN.filterDeck(bank, {}).length, 6);
});

test('deck: several topics and several books draw from the union, with no question twice', () => {
  const ids = CN.filterDeck(bank, {
    categories: ['People', 'Gospels'],
    books: ['Philippians', 'Acts', 'Psalms']
  }).map(x => x.id);
  assert.deepEqual(ids, ['BTQ-00001', 'BTQ-00002', 'BTQ-00003', 'BTQ-00004', 'BTQ-00005', 'BTQ-00006']);
  assert.equal(new Set(ids).size, ids.length);
  const overlap = CN.filterDeck(bank, { categories: ['People'], books: ['Philippians'] }).map(x => x.id);
  assert.deepEqual(overlap, ['BTQ-00001', 'BTQ-00002', 'BTQ-00004']);
});

test('deck: nothing selected still means every published question', () => {
  assert.equal(CN.filterDeck(bank, { categories: [], books: [] }).length, 6);
  assert.equal(CN.filterDeck(bank, { category: 'all', book: 'all' }).length, 6);
  assert.equal(CN.filterDeck(bank, { categories: ['all'], books: ['all'] }).length, 6);
});

test('deck: previously saved single category and book still filter as a union', () => {
  const saved = CN.normalizeDeckOpts({ category: 'History', book: 'John' });
  assert.deepEqual(saved.categories, ['History']);
  assert.deepEqual(saved.books, ['John']);
  assert.deepEqual(CN.filterDeck(bank, { category: 'History', book: 'John' }).map(x => x.id), ['BTQ-00003', 'BTQ-00005']);
});

test('deck: Psalm is treated as Psalms when filtering a saved book name', () => {
  assert.deepEqual(CN.filterDeck(bank, { book: 'Psalm' }).map(x => x.id), ['BTQ-00006']);
});

test('deck: Philippians is recognized from Phil and Philemon is a different book', () => {
  assert.equal(CN.bookFromReference('Phil 1:1'), 'Philippians');
  assert.equal(CN.bookFromReference('Philemon 10'), 'Philemon');
  assert.equal(CN.filterDeck(bank, { book: 'Philemon' }).length, 0);
});

test('deck label names the chosen category and book', () => {
  assert.equal(CN.deckLabel({ book: 'Philippians' }), 'Philippians');
  assert.equal(CN.deckLabel({ category: 'People', book: 'Philippians' }), 'People · Philippians');
  assert.equal(CN.deckLabel({}), 'All published questions');
});

test('deck label names every selected topic and book', () => {
  assert.equal(CN.deckLabel({ categories: ['People', 'History'], books: ['John', 'Acts', 'Psalms'] }), 'People, History · John, Acts, Psalms');
  assert.equal(CN.deckLabel({ categories: [], books: [] }), 'All published questions');
});

test('saved setup: old single selections load, and new multi-select saves round-trip', () => {
  const legacy = CN.readSavedSetup({ category: 'People', book: 'Philippians', teamCount: 3, names: ['A', 'B', 'C'], shotClock: 30, round: 20 });
  assert.deepEqual(legacy.categories, ['People']);
  assert.deepEqual(legacy.books, ['Philippians']);
  assert.equal(legacy.teamCount, 3);
  const multi = CN.readSavedSetup({ categories: ['People', 'Gospels'], books: ['John', 'Acts'], teamCount: 2 });
  assert.deepEqual(multi.categories, ['People', 'Gospels']);
  assert.deepEqual(multi.books, ['John', 'Acts']);
  const written = CN.writeSavedSetup({ categories: ['History'], books: ['Psalm', 'John'], teamCount: 4, names: ['A', 'B', 'C', 'D'], shotClock: 0, round: 'all' });
  assert.deepEqual(written.categories, ['History']);
  assert.deepEqual(written.books, ['Psalms', 'John']);
  assert.equal(written.category, undefined);
  assert.equal(written.book, undefined);
});

test('teams: 2 to 4 named teams; blanks fall back; duplicate names get a number', () => {
  assert.deepEqual(CN.cleanTeamNames(['Smiths']), ['Smiths', 'Team B']);
  assert.deepEqual(CN.cleanTeamNames(['  ', 'Pews', 'Choir', 'Ushers', 'Extra']), ['Team A', 'Pews', 'Choir', 'Ushers']);
  assert.deepEqual(CN.cleanTeamNames(['Pews', 'pews', 'Team A']), ['Pews', 'pews 2', 'Team A']);
});

test('scoring: no point before the answer is revealed', () => {
  const s = CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 3) });
  assert.equal(CN.award(s), s);
  assert.equal(CN.beginSteal(s), s);
  assert.equal(CN.skip(s), s);
});

test('scoring: Point gives the point to the team whose turn it was, then the turn passes', () => {
  let s = CN.startGame({ names: ['A', 'B', 'C'], questions: bank.slice(0, 4) });
  s = CN.award(CN.reveal(s));
  assert.deepEqual(s.teams.map(t => t.score), [1, 0, 0]);
  assert.equal(s.turn, 1);
  assert.equal(s.index, 1);
  assert.equal(s.phase, 'asking');
});

test('scoring: Steal gives the point to another team, never the team whose turn it was', () => {
  let s = CN.beginSteal(CN.reveal(CN.startGame({ names: ['A', 'B', 'C'], questions: bank.slice(0, 3) })));
  assert.equal(CN.steal(s, 0), s);
  s = CN.steal(s, 2);
  assert.deepEqual(s.teams.map(t => t.score), [0, 0, 1]);
  assert.equal(s.log[0].outcome, 'steal');
  assert.equal(s.log[0].scorer, 2);
});

test('scoring: Skip gives no point and still moves on', () => {
  const s = CN.skip(CN.reveal(CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 2) })));
  assert.deepEqual(s.teams.map(t => t.score), [0, 0]);
  assert.equal(s.turn, 1);
});

test('scoring: turns rotate through every team and the game ends after the last question', () => {
  let s = CN.startGame({ names: ['A', 'B', 'C'], questions: bank.slice(0, 3) });
  const turns = [];
  for (let i = 0; i < 3; i++) { turns.push(s.turn); s = CN.skip(CN.reveal(s)); }
  assert.deepEqual(turns, [0, 1, 2]);
  assert.equal(s.phase, 'done');
});

test('undo: takes back a mis-tapped Point and restores the revealed answer', () => {
  const start = CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 2) });
  const revealed = CN.reveal(start);
  const awarded = CN.award(revealed);
  const back = CN.undo(awarded);
  assert.deepEqual(back.teams.map(t => t.score), [0, 0]);
  assert.equal(back.phase, 'revealed');
  assert.equal(CN.currentQuestion(back).id, 'BTQ-00001');
});

test('undo: takes back Reveal, Steal and Skip one step at a time', () => {
  let s = CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 3) });
  s = CN.reveal(s);
  assert.equal(CN.undo(s).phase, 'asking');
  s = CN.steal(CN.beginSteal(s), 1);
  const afterSteal = CN.undo(s);
  assert.equal(afterSteal.phase, 'stealing');
  assert.deepEqual(afterSteal.teams.map(t => t.score), [0, 0]);
  s = CN.reveal(CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 3) }));
  s = CN.skip(s);
  assert.equal(CN.undo(s).phase, 'revealed');
});

test('shot clock: optional 30 or 60 seconds, Time at zero, never reveals by itself', () => {
  const s = CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 2), shotClock: 30, now: 0 });
  assert.equal(CN.clockLeft(s, 10_000), 20);
  assert.equal(CN.clockLeft(s, 40_000), 0);
  assert.equal(s.phase, 'asking');
  assert.equal(CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 2), shotClock: 45 }).shotClock, 0);
  assert.equal(CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 2) }).shotClock, 0);
});

test('standings: winner and ties', () => {
  let s = CN.startGame({ names: ['A', 'B', 'C'], questions: bank.slice(0, 4) });
  s = CN.award(CN.reveal(s));
  s = CN.award(CN.reveal(s));
  s = CN.skip(CN.reveal(s));
  assert.deepEqual(CN.standings(s).leaders, [0, 1]);
  s = CN.award(CN.reveal(s));
  assert.equal(CN.standings(s).ranked[0].name, 'A');
  assert.deepEqual(CN.standings(s).leaders, [0]);
});

test('deck: a repeated question id is kept only once', () => {
  const doubled = bank.concat([bank[0]]);
  assert.equal(CN.filterDeck(doubled, { categories: ['People'], books: ['Philippians'] }).filter(x => x.id === 'BTQ-00001').length, 1);
});

test('host sheet: numbered questions, optional paper choices, answer key on its own list', () => {
  const sheet = CN.buildHostSheet(bank.slice(0, 3), { title: 'Philippians Class Night', showChoices: true, bank });
  assert.equal(sheet.items.length, 3);
  assert.equal(sheet.items[0].n, 1);
  assert.ok(sheet.items[0].choices.length >= 2);
  assert.ok(sheet.items[0].choices.some(c => c.text === 'Epaphroditus'));
  assert.ok(sheet.items[0].choices.some(c => c.text === 'Euodia'), 'paper choices prefer other answers from the same book');
  assert.equal(sheet.key[0].answer, 'Epaphroditus');
  assert.equal(sheet.key[0].reference, 'Philippians 2:25');
  const plain = CN.buildHostSheet(bank.slice(0, 2), { title: 'Read aloud', showChoices: false, bank });
  assert.deepEqual(plain.items[0].choices, []);
  const text = CN.hostSheetText(sheet);
  assert.match(text, /1\. /);
  assert.match(text, /Answer key/);
  assert.ok(text.indexOf('Answer key') > text.indexOf('1. '));
});

test('host sheet choices stay off the live game: buildHostSheet is the only place they appear', () => {
  const s = CN.startGame({ names: ['A', 'B'], questions: bank.slice(0, 2) });
  assert.equal(s.questions[0].choices, undefined);
  assert.ok(!('shown' in s) || !s.shown);
});

test('host sheet: a multi-select deck prints every union question once', () => {
  const pool = CN.filterDeck(bank, { categories: ['Gospels'], books: ['Philippians'] });
  const sheet = CN.buildHostSheet(pool, { title: `${CN.deckLabel({ categories: ['Gospels'], books: ['Philippians'] })} Class Night`, bank });
  assert.deepEqual(pool.map(q => q.id), ['BTQ-00001', 'BTQ-00002', 'BTQ-00004', 'BTQ-00005']);
  assert.equal(sheet.items.length, 4);
  assert.equal(new Set(sheet.items.map(it => it.id)).size, 4);
  assert.match(sheet.title, /Gospels · Philippians/);
});
