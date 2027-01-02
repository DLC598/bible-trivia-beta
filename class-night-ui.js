/* Class Night screens. Uses the published questions already loaded by app.js. No database writes. */
(function () {
  'use strict';
  if (!window.CN) return;

  const $ = id => document.getElementById(id);
  const homeBtn = $('openClassNightBtn');
  if (!homeBtn) return;

  const SETUP_KEY = 'bibleTriviaClassNightSetup';
  const GAME_KEY = 'bibleTriviaClassNightGame';
  const setup = CN.readSavedSetup(null);
  let game = null;
  let deck = [];
  let clockTimer = null;
  let revealTimer = null;
  let shownAt = 0;
  const REVEAL_LOCK_MS = 800;

  function questions() { return (typeof s !== 'undefined' && Array.isArray(s.questions)) ? s.questions : []; }

  const store = (window.BT && typeof BT.safeStorage === 'function')
    ? BT.safeStorage(() => window.localStorage)
    : null;

  function storage() { return store; }

  function loadSavedSetup() {
    const store = storage();
    const raw = store ? store.get(SETUP_KEY) : null;
    Object.assign(setup, CN.readSavedSetup(raw));
  }

  function saveSetup() {
    const store = storage();
    if (store) store.set(SETUP_KEY, JSON.stringify(CN.writeSavedSetup(setup)));
  }

  function saveGame() {
    const store = storage();
    if (!store) return;
    if (!game || game.phase === 'done') { store.remove(GAME_KEY); return; }
    store.set(GAME_KEY, JSON.stringify({
      game,
      deck,
      setup: CN.writeSavedSetup(setup)
    }));
  }

  function loadSavedGame() {
    const store = storage();
    if (!store) return null;
    try {
      const raw = store.get(GAME_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.game || !Array.isArray(data.game.questions) || !data.game.questions.length) return null;
      if (!Array.isArray(data.game.teams) || data.game.teams.length < 2) return null;
      return data;
    } catch (e) { return null; }
  }

  function currentDeck() {
    return CN.filterDeck(questions(), { categories: setup.categories, books: setup.books });
  }

  function fillToggles(box, values, selected, onToggle) {
    box.textContent = '';
    const ordered = selected.filter(v => values.includes(v)).concat(values.filter(v => !selected.includes(v)));
    ordered.forEach(v => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cn-toggle';
      b.textContent = v;
      b.setAttribute('aria-pressed', selected.includes(v) ? 'true' : 'false');
      b.onclick = () => onToggle(v);
      box.appendChild(b);
    });
    box.scrollTop = 0;
  }

  function toggleValue(list, value) {
    return list.includes(value) ? list.filter(x => x !== value) : list.concat(value);
  }

  function renderSetup() {
    const cats = (window.BT ? BT.categoriesOf(questions()) : []);
    fillToggles($('cnTopics'), cats, setup.categories, value => {
      setup.categories = toggleValue(setup.categories, value);
      saveSetup();
      renderSetup();
    });
    fillToggles($('cnBooks'), CN.booksInBank(questions()), setup.books, value => {
      setup.books = toggleValue(setup.books, value);
      saveSetup();
      renderSetup();
    });
    $('cnTeamCount').value = String(setup.teamCount);
    for (let i = 0; i < 4; i++) {
      const row = $('cnTeam' + i);
      row.classList.toggle('hidden', i >= setup.teamCount);
      row.querySelector('input').value = setup.names[i];
    }
    $('cnShotClock').value = String(setup.shotClock);
    $('cnRound').value = String(setup.round);
    const picked = setup.categories.length || setup.books.length;
    $('cnSelection').textContent = picked
      ? `Selected: ${CN.deckLabel(setup)}`
      : 'Nothing selected — using all published questions.';
    $('cnClearTopics').disabled = !setup.categories.length;
    $('cnClearBooks').disabled = !setup.books.length;
    $('cnClearAll').disabled = !picked;
    const n = currentDeck().length;
    $('cnDeckCount').textContent = n
      ? `${n} published question${n === 1 ? '' : 's'} in this deck.`
      : 'No published questions match this deck.';
    $('cnStartBtn').disabled = n < 1;
    $('cnPrintBtn').disabled = n < 1;
    const saved = loadSavedGame();
    const resume = $('cnResumeRow');
    if (saved && saved.game.phase !== 'done') {
      resume.classList.remove('hidden');
      const label = saved.game.label || CN.deckLabel(saved.setup || setup);
      $('cnResumeText').textContent = `A saved game is ready to resume · ${label} · question ${saved.game.index + 1} of ${saved.game.questions.length}.`;
    } else resume.classList.add('hidden');
  }

  function readSetup() {
    setup.teamCount = Number($('cnTeamCount').value) || 2;
    for (let i = 0; i < 4; i++) setup.names[i] = $('cnTeam' + i).querySelector('input').value;
    setup.shotClock = Number($('cnShotClock').value) || 0;
    setup.round = $('cnRound').value === 'all' ? 'all' : Number($('cnRound').value) || 10;
    saveSetup();
  }

  function pickRound(list) {
    const shuffled = CN.shuffle(list);
    if (setup.round === 'all') return shuffled;
    return shuffled.slice(0, Math.min(setup.round, shuffled.length));
  }

  function stopClock() { if (clockTimer) { clearInterval(clockTimer); clockTimer = null; } }
  function startClock() {
    stopClock();
    if (!game || !game.shotClock) return;
    clockTimer = setInterval(renderGame, 250);
  }
  function armReveal() {
    if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
    const wait = Math.max(0, REVEAL_LOCK_MS - (Date.now() - shownAt));
    $('cnRevealBtn').disabled = wait > 0;
    if (wait > 0) {
      revealTimer = setTimeout(() => {
        revealTimer = null;
        if (game && game.phase === 'asking') $('cnRevealBtn').disabled = false;
      }, wait);
    }
  }

  function showScreen(name) {
    if (typeof show === 'function') show(name);
    document.body.classList.toggle('inner-screen', name !== 'home');
    document.body.classList.toggle('no-header', name === 'classNightGame' || name === 'classNightPrint');
    document.body.classList.toggle('print-mode', name === 'classNightPrint');
  }

  function openSetup(opts) {
    stopClock();
    if (revealTimer) { clearTimeout(revealTimer); revealTimer = null; }
    game = null;
    if (opts && opts.discardSaved) saveGame();
    loadSavedSetup();
    renderSetup();
    showScreen('classNightSetup');
  }

  function resumeSavedGame() {
    const saved = loadSavedGame();
    if (!saved) return false;
    Object.assign(setup, CN.readSavedSetup(saved.setup || setup));
    game = saved.game;
    deck = Array.isArray(saved.deck) && saved.deck.length ? saved.deck : saved.game.questions.slice();
    shownAt = Date.now();
    renderGame();
    showScreen(game.phase === 'done' ? 'classNightDone' : 'classNightGame');
    startClock();
    return true;
  }

  function startGame() {
    readSetup();
    const pool = currentDeck();
    if (!pool.length) return;
    deck = pickRound(pool);
    game = CN.startGame({
      names: setup.names.slice(0, setup.teamCount),
      questions: deck,
      shotClock: setup.shotClock,
      label: CN.deckLabel(setup)
    });
    shownAt = Date.now();
    saveGame();
    renderGame();
    showScreen('classNightGame');
    startClock();
  }

  function renderScore() {
    const box = $('cnScore');
    box.textContent = '';
    box.style.gridTemplateColumns = `repeat(${game.teams.length}, minmax(0, 1fr))`;
    game.teams.forEach((t, i) => {
      const li = document.createElement('li');
      if (i === game.turn && game.phase !== 'done') li.className = 'on';
      const name = document.createElement('span'); name.className = 'cn-name'; name.textContent = t.name;
      const pts = document.createElement('span'); pts.className = 'cn-pts'; pts.textContent = String(t.score);
      li.append(name, pts);
      box.appendChild(li);
    });
  }

  function renderGame() {
    if (!game) return;
    if (game.phase === 'done') { saveGame(); renderDone(); showScreen('classNightDone'); stopClock(); return; }
    const q = CN.currentQuestion(game);
    if (!q) return;
    renderScore();
    $('cnProgress').textContent = `Question ${game.index + 1} of ${game.questions.length}`;
    $('cnTurn').textContent = `${game.teams[game.turn].name}’s turn`;
    $('cnMeta').textContent = [q.category, q.difficulty].filter(Boolean).join(' · ');
    $('cnQuestion').textContent = q.question || '';
    const left = CN.clockLeft(game, Date.now());
    const clock = $('cnClock');
    if (game.shotClock && game.phase === 'asking') {
      clock.classList.remove('hidden');
      clock.classList.toggle('low', left <= 5);
      clock.textContent = left > 0 ? `0:${String(left).padStart(2, '0')}` : 'Time';
    } else clock.classList.add('hidden');

    const asking = game.phase === 'asking';
    const revealed = game.phase === 'revealed' || game.phase === 'stealing';
    $('cnAskPanel').classList.toggle('hidden', !asking);
    $('cnRevealPanel').classList.toggle('hidden', !revealed);
    armReveal();
    $('cnUndoBtn').disabled = !game.prev;
    if (revealed) {
      $('cnAnswer').textContent = q.answer || '';
      $('cnRef').textContent = q.reference || '';
      const cite = window.BT ? BT.citationOf(q) : { passage: q.passage_text || '', translation: 'ESV', explanation: q.explanation || '' };
      $('cnPassage').textContent = cite.passage ? `“${cite.passage}” (${cite.translation || 'ESV'})` : '';
      $('cnPassage').classList.toggle('hidden', !cite.passage);
      $('cnExplain').textContent = cite.explanation || '';
      $('cnExplain').classList.toggle('hidden', !cite.explanation);
      $('cnAwardRow').classList.toggle('hidden', game.phase !== 'revealed');
      $('cnStealRow').classList.toggle('hidden', game.phase !== 'stealing');
      $('cnPointBtn').textContent = `Point to ${game.teams[game.turn].name}`;
      const stealBox = $('cnStealChoices');
      stealBox.textContent = '';
      game.teams.forEach((t, i) => {
        if (i === game.turn) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cn-award-btn';
        b.textContent = `Point to ${t.name}`;
        b.onclick = () => apply(CN.steal(game, i));
        stealBox.appendChild(b);
      });
    }
  }

  function apply(next) {
    const advanced = game && next && next.index !== game.index;
    game = next;
    if (advanced) shownAt = Date.now();
    saveGame();
    renderGame();
  }

  function renderDone() {
    const { ranked, leaders } = CN.standings(game);
    const top = ranked[0];
    let line = 'No points were given.';
    if (ranked.some(t => t.score > 0)) {
      line = leaders.length > 1
        ? `A tie at ${top.score}: ${leaders.map(i => game.teams[i].name).join(' and ')}.`
        : `${top.name} wins with ${top.score} point${top.score === 1 ? '' : 's'}.`;
    }
    $('cnResultLine').textContent = line;
    const list = $('cnStandings');
    list.textContent = '';
    ranked.forEach(t => {
      const li = document.createElement('li');
      const n = document.createElement('span'); n.textContent = t.name;
      const p = document.createElement('span'); p.textContent = String(t.score);
      li.append(n, p); list.appendChild(li);
    });
    const steals = game.log.filter(l => l.outcome === 'steal').length;
    const skips = game.log.filter(l => l.outcome === 'skip').length;
    $('cnResultMeta').textContent = `${game.log.length} question${game.log.length === 1 ? '' : 's'} played · ${steals} steal${steals === 1 ? '' : 's'} · ${skips} skipped`;
  }

  function renderPrint() {
    readSetup();
    const pool = currentDeck();
    const title = ($('cnSheetTitle').value || '').trim() || `${CN.deckLabel(setup)} Class Night`;
    const sheet = CN.buildHostSheet(pool, {
      title,
      subtitle: `${pool.length} question${pool.length === 1 ? '' : 's'} · ${CN.deckLabel(setup)}`,
      showChoices: $('cnShowChoices').checked,
      explanations: true,
      bank: questions()
    });
    const doc = $('cnPrintDoc');
    doc.textContent = '';
    const head = document.createElement('header'); head.className = 'pd-head';
    const h1 = document.createElement('h1'); h1.textContent = sheet.title;
    const sub = document.createElement('p'); sub.textContent = sheet.subtitle;
    head.append(h1, sub);
    const ol = document.createElement('ol'); ol.className = 'pd-questions';
    sheet.items.forEach(it => {
      const li = document.createElement('li');
      const p = document.createElement('p'); p.className = 'pd-q'; p.textContent = it.question;
      li.appendChild(p);
      if (it.choices.length) {
        const cols = document.createElement('ol'); cols.className = 'pd-choices';
        it.choices.forEach(c => {
          const cli = document.createElement('li');
          const lettr = document.createElement('span'); lettr.className = 'pd-letter'; lettr.textContent = `${c.letter}. `;
          cli.append(lettr, document.createTextNode(c.text));
          cols.appendChild(cli);
        });
        li.appendChild(cols);
      }
      ol.appendChild(li);
    });
    const key = document.createElement('section'); key.className = 'pd-key';
    const kh = document.createElement('h2'); kh.textContent = 'Answer key';
    const ks = document.createElement('p'); ks.className = 'pd-keysub'; ks.textContent = sheet.title;
    const kol = document.createElement('ol');
    sheet.key.forEach(k => {
      const li = document.createElement('li');
      const ans = document.createElement('span'); ans.className = 'pd-ans';
      ans.textContent = `${k.letter ? k.letter + '. ' : ''}${k.answer}`;
      const ref = document.createElement('span'); ref.className = 'pd-ref';
      ref.textContent = k.reference ? ` (${k.reference})` : '';
      li.append(ans, ref);
      if (k.explanation) {
        const exp = document.createElement('span'); exp.className = 'pd-exp'; exp.textContent = ` ${k.explanation}`;
        li.appendChild(exp);
      }
      const id = document.createElement('span'); id.className = 'pd-id'; id.textContent = ` ${k.id}`;
      li.appendChild(id);
      kol.appendChild(li);
    });
    key.append(kh, ks, kol);
    doc.append(head, ol, key);
  }

  function openPrint() {
    readSetup();
    if (!currentDeck().length) return;
    if (!$('cnSheetTitle').value) $('cnSheetTitle').value = `${CN.deckLabel(setup)} Class Night`;
    renderPrint();
    showScreen('classNightPrint');
  }

  loadSavedSetup();
  homeBtn.onclick = () => openSetup();
  $('cnBackHomeBtn').onclick = () => { stopClock(); if (typeof returnHome === 'function') returnHome(); else showScreen('home'); };
  $('cnClearTopics').onclick = () => { setup.categories = []; saveSetup(); renderSetup(); };
  $('cnClearBooks').onclick = () => { setup.books = []; saveSetup(); renderSetup(); };
  $('cnClearAll').onclick = () => { setup.categories = []; setup.books = []; saveSetup(); renderSetup(); };
  $('cnTeamCount').onchange = () => { readSetup(); renderSetup(); };
  $('cnShotClock').onchange = () => { readSetup(); };
  $('cnRound').onchange = () => { readSetup(); };
  for (let i = 0; i < 4; i++) $('cnTeam' + i).querySelector('input').oninput = () => { readSetup(); };
  $('cnResumeBtn').onclick = () => { resumeSavedGame(); };
  $('cnDiscardSavedBtn').onclick = () => { game = null; saveGame(); renderSetup(); };
  $('cnStartBtn').onclick = startGame;
  $('cnPrintBtn').onclick = openPrint;
  $('cnRevealBtn').onclick = () => { if (Date.now() - shownAt < REVEAL_LOCK_MS) return; apply(CN.reveal(game)); };
  $('cnPointBtn').onclick = () => apply(CN.award(game));
  $('cnStealBtn').onclick = () => apply(CN.beginSteal(game));
  $('cnSkipBtn').onclick = () => apply(CN.skip(game));
  $('cnSkipStealBtn').onclick = () => apply(CN.skip(game));
  $('cnCancelStealBtn').onclick = () => apply(CN.cancelSteal(game));
  $('cnUndoBtn').onclick = () => apply(CN.undo(game));
  $('cnEndBtn').onclick = () => { if (game) apply(CN.endEarly(game)); };
  $('cnAgainBtn').onclick = startGame;
  $('cnNewBtn').onclick = () => openSetup({ discardSaved: true });
  $('cnDoneHomeBtn').onclick = () => { stopClock(); saveGame(); if (typeof returnHome === 'function') returnHome(); };
  $('cnPrintCloseBtn').onclick = () => openSetup();
  $('cnDoPrintBtn').onclick = () => window.print();
  $('cnShowChoices').onchange = renderPrint;
  $('cnSheetTitle').oninput = renderPrint;

  const origShow = typeof show === 'function' ? show : null;
  if (origShow) {
    show = function (name) {
      origShow(name);
      if (!['classNightSetup', 'classNightGame', 'classNightDone', 'classNightPrint'].includes(name)) {
        document.body.classList.remove('print-mode');
      }
    };
  }
})();
