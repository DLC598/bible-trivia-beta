const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
// Optional page-level check of Class Night setup, multi-select decks, scoring, and saved games.
// Needs jsdom: npm i --no-save jsdom@24 && node tests/class-night-smoke.cjs
const SITE = process.argv[2] || path.join(__dirname, '..');
const SAMPLE = process.argv[3] || path.join(__dirname, 'sample-mode.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');

function boot(storage = {}) {
  const dom = new JSDOM(html, { url: 'https://example.org/bible-trivia-beta/', runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window;
  w.Response = Response;
  w.fetch = async () => { throw new TypeError('no network'); };
  w.scrollTo = () => {};
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  const run = file => { const sc = w.document.createElement('script'); sc.textContent = fs.readFileSync(file, 'utf8'); w.document.body.appendChild(sc); };
  run(SAMPLE);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  run(path.join(SITE, 'core.js'));
  run(path.join(SITE, 'books.js'));
  run(path.join(SITE, 'class-night.js'));
  run(path.join(SITE, 'app.js'));
  run(path.join(SITE, 'class-night-ui.js'));
  return w;
}
const visible = (w, id) => !w.document.getElementById(id).classList.contains('hidden');
const pressed = (w, box, name) => [...w.document.querySelectorAll(`#${box} .cn-toggle`)].find(b => b.textContent === name);

(async () => {
  let w = boot();
  await sleep(1200);
  ok(visible(w, 'home'), 'home appears');
  w.document.getElementById('openClassNightBtn').click();
  ok(visible(w, 'classNightSetup'), 'Class Night setup opens');
  ok(w.document.querySelectorAll('#cnTopics .cn-toggle').length === 6, 'six topic toggles');
  ok(w.document.querySelectorAll('#cnBooks .cn-toggle').length >= 6, 'book toggles are listed');
  ok(w.document.getElementById('cnSelection').textContent.includes('all published questions'), 'empty selection uses every question');

  pressed(w, 'cnTopics', 'People').click();
  pressed(w, 'cnTopics', 'Gospels').click();
  pressed(w, 'cnBooks', 'Jonah').click();
  pressed(w, 'cnBooks', 'Matthew').click();
  pressed(w, 'cnBooks', 'John').click();
  const selected = w.document.getElementById('cnSelection').textContent;
  ok(selected.includes('People') && selected.includes('Gospels') && selected.includes('Jonah') && selected.includes('Matthew') && selected.includes('John'), 'setup shows every selected topic and book');
  ok(pressed(w, 'cnTopics', 'People').getAttribute('aria-pressed') === 'true', 'selected topic is marked pressed');
  const bookButtons = [...w.document.querySelectorAll('#cnBooks .cn-toggle')].map(b => b.textContent);
  ok(bookButtons.slice(0, 3).sort().join() === ['John', 'Jonah', 'Matthew'].sort().join(), 'selected books move to the front of the list');
  const deckText = w.document.getElementById('cnDeckCount').textContent;
  ok(/published question/.test(deckText), 'deck count updates for the union');

  w.document.getElementById('cnClearTopics').click();
  ok(!w.document.getElementById('cnSelection').textContent.includes('People'), 'clear topics removes topic names');
  ok(w.document.getElementById('cnSelection').textContent.includes('Jonah'), 'books stay selected after clearing topics');
  w.document.getElementById('cnClearAll').click();
  ok(w.document.getElementById('cnSelection').textContent.includes('all published questions'), 'clear selection restores all questions');

  pressed(w, 'cnTopics', 'History').click();
  pressed(w, 'cnBooks', 'John').click();
  w.document.getElementById('cnTeamCount').value = '4';
  w.document.getElementById('cnTeamCount').dispatchEvent(new w.Event('change'));
  w.document.querySelector('#cnTeam0 input').value = 'Fellowship Hall Regulars';
  w.document.querySelector('#cnTeam0 input').dispatchEvent(new w.Event('input'));
  w.document.querySelector('#cnTeam1 input').value = 'Youth Group Champions';
  w.document.querySelector('#cnTeam2 input').value = 'Choir Loft Scholars!!';
  w.document.querySelector('#cnTeam3 input').value = 'Usher Stand Captains';
  w.document.getElementById('cnRound').value = 'all';
  w.document.getElementById('cnRound').dispatchEvent(new w.Event('change'));
  w.document.getElementById('cnStartBtn').click();
  ok(visible(w, 'classNightGame'), 'game starts from a multi-select deck');
  await sleep(900);
  ok(!w.document.getElementById('cnRevealBtn').disabled, 'reveal unlocks after the short host delay');
  w.document.getElementById('cnRevealBtn').click();
  ok(!w.document.getElementById('cnRevealPanel').classList.contains('hidden'), 'reveal panel appears after reveal');
  ok(!w.document.getElementById('cnAwardRow').classList.contains('hidden'), 'award row appears after reveal');
  ok(w.document.getElementById('cnPointBtn').textContent.includes('Fellowship Hall Regulars'), 'point button names the long team');
  w.document.getElementById('cnStealBtn').click();
  const stealBtns = [...w.document.querySelectorAll('#cnStealChoices button')];
  ok(stealBtns.length === 3, 'steal shows a point button for each other team');
  ok(stealBtns.every(b => b.classList.contains('cn-award-btn') && b.textContent.startsWith('Point to ')), 'steal buttons award a point and keep the large class');
  stealBtns[0].click();
  ok([...w.document.querySelectorAll('#cnScore .cn-pts')].some(p => p.textContent === '1'), 'steal awards a point');

  const savedGame = w.localStorage.getItem('bibleTriviaClassNightGame');
  const savedSetup = JSON.parse(w.localStorage.getItem('bibleTriviaClassNightSetup'));
  ok(savedGame, 'in-progress game is saved on the device');
  ok(Array.isArray(savedSetup.categories) && savedSetup.categories.includes('History'), 'setup saves multiple-ready topic arrays');
  ok(Array.isArray(savedSetup.books) && savedSetup.books.includes('John'), 'setup saves multiple-ready book arrays');

  w = boot({
    bibleTriviaClassNightSetup: JSON.stringify({ category: 'People', book: 'Jonah', teamCount: 2, names: ['A', 'B'] }),
    bibleTriviaQuestionCache: w.localStorage.getItem('bibleTriviaQuestionCache')
  });
  await sleep(1200);
  w.document.getElementById('openClassNightBtn').click();
  ok(pressed(w, 'cnTopics', 'People').getAttribute('aria-pressed') === 'true', 'legacy saved category still selects');
  ok(pressed(w, 'cnBooks', 'Jonah').getAttribute('aria-pressed') === 'true', 'legacy saved book still selects');

  w.document.getElementById('cnBackHomeBtn').click();
  w.document.querySelector('#categories .category[aria-label="Gospels"]').click();
  ok(visible(w, 'question'), 'solo study flow still opens a question');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
