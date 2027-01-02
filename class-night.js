/* Class Night: decks, pass-and-play scoring, and the printable host sheet.
   Pure helpers with no page or network code. Loaded by index.html and by tests/. */
(function (root) {
  'use strict';
  const Books = (typeof module !== 'undefined' && module.exports)
    ? require('./books.js')
    : root.BTBooks;
  const CN = {};
  CN.BOOK_NAMES = Books.BOOK_NAMES;
  CN.bookFromReference = Books.bookFromReference;
  CN.canonicalBook = Books.canonicalBook;
  CN.shortBook = Books.shortBook;

  CN.MIN_TEAMS = 2;
  CN.MAX_TEAMS = 4;
  CN.LETTERS = 'ABCDEFGH';

  CN.categoryOf = q => String((q && q.category) || '').trim();
  CN.bookOf = q => Books.bookFromReference(q && q.reference) || Books.canonicalBook(q && q.book) || null;

  CN.asList = function (value) {
    const raw = Array.isArray(value) ? value : (value == null || value === '' ? [] : [value]);
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      const v = String(item == null ? '' : item).trim();
      if (!v || v === 'all' || seen.has(v)) continue;
      seen.add(v);
      out.push(v);
    }
    return out;
  };

  CN.normalizeDeckOpts = function (opts) {
    const src = opts && typeof opts === 'object' ? opts : {};
    const books = CN.asList(src.books !== undefined ? src.books : src.book)
      .map(b => Books.canonicalBook(b) || b);
    return {
      categories: CN.asList(src.categories !== undefined ? src.categories : src.category),
      books: CN.asList(books)
    };
  };

  CN.filterDeck = function (questions, opts) {
    const { categories, books } = CN.normalizeDeckOpts(opts);
    const catSet = new Set(categories);
    const bookSet = new Set(books);
    const seen = new Set();
    const out = [];
    for (const q of questions || []) {
      if (!q || !q.id || seen.has(q.id)) continue;
      const matchAll = !catSet.size && !bookSet.size;
      const match = matchAll
        || (catSet.size && catSet.has(CN.categoryOf(q)))
        || (bookSet.size && bookSet.has(CN.bookOf(q)));
      if (!match) continue;
      seen.add(q.id);
      out.push(q);
    }
    return out;
  };

  CN.deckLabel = function (opts) {
    const { categories, books } = CN.normalizeDeckOpts(opts);
    if (!categories.length && !books.length) return 'All published questions';
    const parts = [];
    if (categories.length) parts.push(categories.join(', '));
    if (books.length) parts.push(books.join(', '));
    return parts.join(' · ');
  };

  CN.readSavedSetup = function (raw) {
    let data = raw;
    if (typeof raw === 'string') {
      try { data = JSON.parse(raw); } catch (e) { data = {}; }
    }
    data = data && typeof data === 'object' ? data : {};
    const deck = CN.normalizeDeckOpts(data);
    const teamCount = Math.min(CN.MAX_TEAMS, Math.max(CN.MIN_TEAMS, Number(data.teamCount) || CN.MIN_TEAMS));
    const names = Array.isArray(data.names) ? data.names.slice(0, CN.MAX_TEAMS).map(n => String(n == null ? '' : n)) : [];
    while (names.length < CN.MAX_TEAMS) names.push(`Team ${String.fromCharCode(65 + names.length)}`);
    const shotClock = data.shotClock === 30 || data.shotClock === 60 ? data.shotClock : 0;
    const round = data.round === 'all' ? 'all' : (Number(data.round) === 20 ? 20 : 10);
    return { categories: deck.categories, books: deck.books, teamCount, names, shotClock, round };
  };

  CN.writeSavedSetup = function (setup) {
    const saved = CN.readSavedSetup(setup);
    return {
      categories: saved.categories,
      books: saved.books,
      teamCount: saved.teamCount,
      names: saved.names,
      shotClock: saved.shotClock,
      round: saved.round
    };
  };

  CN.booksInBank = function (questions) {
    const seen = new Set();
    for (const q of questions || []) {
      const b = CN.bookOf(q);
      if (b) seen.add(b);
    }
    return Books.BOOK_NAMES.filter(n => seen.has(n));
  };

  CN.shuffle = function (list, rand) {
    const a = (list || []).slice();
    const r = typeof rand === 'function' ? rand : Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(r() * (i + 1)));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };

  CN.defaultTeamNames = n => Array.from({ length: n }, (_, i) => `Team ${String.fromCharCode(65 + i)}`);

  CN.cleanTeamNames = function (names) {
    const list = Array.isArray(names) ? names : [];
    const n = Math.min(CN.MAX_TEAMS, Math.max(CN.MIN_TEAMS, list.length || CN.MIN_TEAMS));
    const fallback = CN.defaultTeamNames(n);
    const out = [];
    for (let i = 0; i < n; i++) {
      let name = String(list[i] == null ? '' : list[i]).trim().slice(0, 24) || fallback[i];
      if (out.some(x => x.toLowerCase() === name.toLowerCase())) name = `${name.slice(0, 21)} ${i + 1}`;
      out.push(name);
    }
    return out;
  };

  const snapshot = s => {
    const { prev, ...rest } = s;
    void prev;
    return rest;
  };

  CN.startGame = function (opts) {
    const names = CN.cleanTeamNames(opts && opts.names);
    const questions = ((opts && opts.questions) || []).slice();
    const shotClock = opts && (opts.shotClock === 30 || opts.shotClock === 60) ? opts.shotClock : 0;
    const now = opts && opts.now != null ? opts.now : Date.now();
    return {
      teams: names.map(name => ({ name, score: 0 })),
      questions,
      index: 0,
      turn: 0,
      phase: questions.length ? 'asking' : 'done',
      log: [],
      shotClock,
      clockStart: shotClock ? now : 0,
      label: (opts && opts.label) || '',
      prev: null
    };
  };

  CN.currentQuestion = s => (s && s.questions[s.index]) || null;

  CN.reveal = function (s) {
    if (!s || s.phase !== 'asking') return s;
    return { ...s, phase: 'revealed', prev: snapshot(s) };
  };

  function advance(s, entry, now) {
    const teams = s.teams.map((t, i) => (i === entry.scorer ? { ...t, score: t.score + 1 } : t));
    const index = s.index + 1;
    const done = index >= s.questions.length;
    return {
      ...s,
      teams,
      log: s.log.concat(entry),
      index,
      turn: (s.turn + 1) % s.teams.length,
      phase: done ? 'done' : 'asking',
      clockStart: s.shotClock && !done ? now : 0,
      prev: snapshot(s)
    };
  }

  CN.award = function (s, now) {
    const q = CN.currentQuestion(s);
    if (!q || s.phase !== 'revealed') return s;
    return advance(s, { qid: q.id, turn: s.turn, outcome: 'award', scorer: s.turn }, now == null ? Date.now() : now);
  };

  CN.beginSteal = function (s) {
    if (!s || s.phase !== 'revealed' || s.teams.length < 2) return s;
    return { ...s, phase: 'stealing', prev: snapshot(s) };
  };

  CN.cancelSteal = function (s) {
    if (!s || s.phase !== 'stealing') return s;
    return { ...s, phase: 'revealed' };
  };

  CN.steal = function (s, team, now) {
    const q = CN.currentQuestion(s);
    if (!q || s.phase !== 'stealing' || team === s.turn || team < 0 || team >= s.teams.length) return s;
    return advance(s, { qid: q.id, turn: s.turn, outcome: 'steal', scorer: team }, now == null ? Date.now() : now);
  };

  CN.skip = function (s, now) {
    const q = CN.currentQuestion(s);
    if (!q || (s.phase !== 'revealed' && s.phase !== 'stealing')) return s;
    return advance(s, { qid: q.id, turn: s.turn, outcome: 'skip', scorer: null }, now == null ? Date.now() : now);
  };

  CN.undo = function (s, now) {
    if (!s || !s.prev) return s;
    const back = { ...s.prev, prev: null };
    return back.phase === 'asking' && back.shotClock ? { ...back, clockStart: now == null ? Date.now() : now } : back;
  };

  CN.clockLeft = function (s, now) {
    if (!s || !s.shotClock || s.phase !== 'asking') return s && s.shotClock ? s.shotClock : 0;
    return Math.max(0, s.shotClock - Math.floor((now - s.clockStart) / 1000));
  };

  CN.endEarly = s => ({ ...s, phase: 'done', prev: null });

  CN.standings = function (s) {
    const ranked = s.teams.map((t, index) => ({ ...t, index })).sort((a, b) => b.score - a.score || a.index - b.index);
    const top = ranked[0] ? ranked[0].score : 0;
    return { ranked, leaders: ranked.filter(t => t.score === top).map(t => t.index) };
  };

  function uniqueAnswers(list) {
    const seen = new Set();
    const out = [];
    for (const q of list || []) {
      const a = String((q && q.answer) || '').trim();
      const key = a.toLowerCase();
      if (!a || seen.has(key)) continue;
      seen.add(key);
      out.push(a);
    }
    return out;
  }

  CN.choicesFor = function (question, pool, rand) {
    const answer = String((question && question.answer) || '').trim();
    const taken = new Set([answer.toLowerCase()]);
    const picks = [];
    const tiers = [
      (pool || []).filter(q => CN.bookOf(q) && CN.bookOf(q) === CN.bookOf(question)),
      (pool || []).filter(q => CN.categoryOf(q) === CN.categoryOf(question)),
      pool || []
    ];
    for (const tier of tiers) {
      const candidates = CN.shuffle(uniqueAnswers(tier).filter(a => {
        const key = a.toLowerCase();
        const words = a.split(/\s+/).length;
        return !taken.has(key) && a.length <= 40 && words <= 4;
      }), rand);
      for (const a of candidates) {
        if (picks.length >= 3) break;
        taken.add(a.toLowerCase());
        picks.push(a);
      }
      if (picks.length >= 3) break;
    }
    if (picks.length < 3) {
      const extra = CN.shuffle(uniqueAnswers(pool).filter(a => !taken.has(a.toLowerCase()) && a.length <= 80), rand);
      for (const a of extra) {
        if (picks.length >= 3) break;
        taken.add(a.toLowerCase());
        picks.push(a);
      }
    }
    return CN.shuffle([answer].concat(picks).filter(Boolean), rand);
  };

  CN.buildHostSheet = function (questions, opts) {
    const list = questions || [];
    const showChoices = !!(opts && opts.showChoices);
    const pool = (opts && opts.bank) || list;
    const rand = opts && opts.rand;
    const title = String((opts && opts.title) || '').trim() || 'Bible Trivia';
    const items = list.map((q, i) => {
      const choices = showChoices ? CN.choicesFor(q, pool, rand).map((text, j) => ({ letter: CN.LETTERS[j] || '?', text })) : [];
      return { n: i + 1, id: q.id, question: q.question || '', choices };
    });
    const key = list.map((q, i) => {
      const item = items[i];
      const hit = item.choices.find(c => c.text === q.answer);
      return {
        n: i + 1,
        id: q.id,
        answer: q.answer || '',
        letter: hit ? hit.letter : '',
        reference: q.reference || '',
        explanation: opts && opts.explanations === false ? '' : (q.explanation || '')
      };
    });
    return {
      title,
      subtitle: (opts && opts.subtitle) || `${list.length} question${list.length === 1 ? '' : 's'}`,
      showChoices,
      items,
      key
    };
  };

  CN.hostSheetText = function (sheet) {
    const lines = [sheet.title, sheet.subtitle, ''];
    for (const it of sheet.items) {
      lines.push(`${it.n}. ${it.question}`);
      for (const c of it.choices) lines.push(`   ${c.letter}. ${c.text}`);
    }
    lines.push('', 'Answer key', '');
    for (const k of sheet.key) {
      lines.push(`${k.n}. ${k.letter ? `${k.letter}. ` : ''}${k.answer}${k.reference ? ` (${k.reference})` : ''}${k.explanation ? ` ${k.explanation}` : ''}`);
    }
    return lines.join('\n') + '\n';
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CN;
  else root.CN = CN;
})(typeof self !== 'undefined' ? self : this);
