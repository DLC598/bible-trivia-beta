/* The 66 books of the Protestant canon, with common abbreviations.
   Shared by Class Night decks and Studio QA. No page or network code. */
(function (root) {
  'use strict';
  const B = (name, testament, aliases) => ({ name, testament, aliases: aliases || [] });
  const BOOKS = [
    B('Genesis', 'OT', ['gen', 'ge', 'gn']),
    B('Exodus', 'OT', ['exod', 'exo', 'ex']),
    B('Leviticus', 'OT', ['lev', 'le', 'lv']),
    B('Numbers', 'OT', ['num', 'nu', 'nm', 'numb']),
    B('Deuteronomy', 'OT', ['deut', 'dt', 'deu']),
    B('Joshua', 'OT', ['josh', 'jos']),
    B('Judges', 'OT', ['judg', 'jdg', 'jgs']),
    B('Ruth', 'OT', ['ru', 'rth']),
    B('1 Samuel', 'OT', ['1 sam', '1 sa', '1sm']),
    B('2 Samuel', 'OT', ['2 sam', '2 sa', '2sm']),
    B('1 Kings', 'OT', ['1 kgs', '1 ki', '1 kin']),
    B('2 Kings', 'OT', ['2 kgs', '2 ki', '2 kin']),
    B('1 Chronicles', 'OT', ['1 chron', '1 chr', '1 ch']),
    B('2 Chronicles', 'OT', ['2 chron', '2 chr', '2 ch']),
    B('Ezra', 'OT', ['ezr']),
    B('Nehemiah', 'OT', ['neh', 'ne']),
    B('Esther', 'OT', ['esth', 'est', 'es']),
    B('Job', 'OT', ['jb']),
    B('Psalms', 'OT', ['psalm', 'ps', 'psa', 'pss', 'psm']),
    B('Proverbs', 'OT', ['prov', 'pr', 'prv', 'pro']),
    B('Ecclesiastes', 'OT', ['eccl', 'ecc', 'eccles', 'qoheleth']),
    B('Song of Solomon', 'OT', ['song of songs', 'song', 'sos', 'canticles', 'song of sol', 'ss']),
    B('Isaiah', 'OT', ['isa', 'is']),
    B('Jeremiah', 'OT', ['jer', 'je', 'jr']),
    B('Lamentations', 'OT', ['lam', 'la']),
    B('Ezekiel', 'OT', ['ezek', 'eze', 'ezk']),
    B('Daniel', 'OT', ['dan', 'da', 'dn']),
    B('Hosea', 'OT', ['hos', 'ho']),
    B('Joel', 'OT', ['jl']),
    B('Amos', 'OT', ['am']),
    B('Obadiah', 'OT', ['obad', 'ob']),
    B('Jonah', 'OT', ['jon', 'jnh']),
    B('Micah', 'OT', ['mic', 'mi']),
    B('Nahum', 'OT', ['nah', 'na']),
    B('Habakkuk', 'OT', ['hab', 'hb']),
    B('Zephaniah', 'OT', ['zeph', 'zep', 'zp']),
    B('Haggai', 'OT', ['hag', 'hg']),
    B('Zechariah', 'OT', ['zech', 'zec', 'zc']),
    B('Malachi', 'OT', ['mal', 'ml']),
    B('Matthew', 'NT', ['matt', 'mt', 'mat']),
    B('Mark', 'NT', ['mk', 'mar', 'mrk']),
    B('Luke', 'NT', ['lk', 'luk']),
    B('John', 'NT', ['jn', 'jhn', 'joh']),
    B('Acts', 'NT', ['act', 'ac', 'acts of the apostles']),
    B('Romans', 'NT', ['rom', 'ro', 'rm']),
    B('1 Corinthians', 'NT', ['1 cor', '1 co']),
    B('2 Corinthians', 'NT', ['2 cor', '2 co']),
    B('Galatians', 'NT', ['gal', 'ga']),
    B('Ephesians', 'NT', ['eph', 'ephes']),
    B('Philippians', 'NT', ['phil', 'php', 'pp']),
    B('Colossians', 'NT', ['col']),
    B('1 Thessalonians', 'NT', ['1 thess', '1 th', '1 thes']),
    B('2 Thessalonians', 'NT', ['2 thess', '2 th', '2 thes']),
    B('1 Timothy', 'NT', ['1 tim', '1 ti']),
    B('2 Timothy', 'NT', ['2 tim', '2 ti']),
    B('Titus', 'NT', ['tit', 'ti']),
    B('Philemon', 'NT', ['philem', 'phm', 'phlm']),
    B('Hebrews', 'NT', ['heb']),
    B('James', 'NT', ['jas', 'jm']),
    B('1 Peter', 'NT', ['1 pet', '1 pe', '1 pt']),
    B('2 Peter', 'NT', ['2 pet', '2 pe', '2 pt']),
    B('1 John', 'NT', ['1 jn', '1 jo', '1 jhn']),
    B('2 John', 'NT', ['2 jn', '2 jo', '2 jhn']),
    B('3 John', 'NT', ['3 jn', '3 jo', '3 jhn']),
    B('Jude', 'NT', ['jud', 'jd']),
    B('Revelation', 'NT', ['rev', 're', 'revelations', 'the revelation', 'apocalypse'])
  ];
  const BOOK_NAMES = BOOKS.map(b => b.name);

  function bookKey(raw) {
    let s = String(raw || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/\./g, ' ').replace(/^\s*(the\s+)?(book\s+of\s+)/, '').replace(/^\s*(the\s+)?(gospel\s+(of|according\s+to)\s+)/, '');
    s = s.replace(/^\s*(iii|third|3rd)\b\s*/, '3 ').replace(/^\s*(ii|second|2nd)\b\s*/, '2 ').replace(/^\s*(i|first|1st)\b\s*/, '1 ');
    s = s.replace(/^([123])(?=[a-z])/, '$1 ');
    s = s.replace(/^st\s+/, '').replace(/^saint\s+/, '');
    return s.replace(/\s+/g, ' ').trim();
  }

  const LOOKUP = (() => {
    const m = new Map();
    for (const b of BOOKS) {
      m.set(bookKey(b.name), b.name);
      for (const a of b.aliases) m.set(bookKey(a), b.name);
    }
    return m;
  })();

  function canonicalBook(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    return LOOKUP.get(bookKey(raw)) || null;
  }

  function bookFromReference(ref) {
    if (typeof ref !== 'string') return null;
    const first = ref.split(';')[0].trim();
    if (!first) return null;
    const m = first.match(/^((?:[123]|i{1,3}|first|second|third)?\s*[a-z][a-z .]*?)\s*\d/i);
    if (!m) return canonicalBook(first);
    return canonicalBook(m[1]);
  }

  function rawBookName(ref) {
    if (typeof ref !== 'string') return '';
    const first = ref.split(';')[0].trim();
    const m = first.match(/^((?:[123]|i{1,3}|first|second|third)?\s*[A-Za-z][A-Za-z .]*?)\s*\d/i);
    return (m ? m[1] : first).replace(/\s+/g, ' ').trim();
  }

  function shortBook(name) {
    const special = {
      Judges: 'Judg', Philippians: 'Phil', Philemon: 'Phlm', 'Song of Solomon': 'Song', Jude: 'Jude', John: 'John', Job: 'Job', Joel: 'Joel', Amos: 'Amos', Ruth: 'Ruth', Ezra: 'Ezra', Mark: 'Mark', Luke: 'Luke', Acts: 'Acts', Titus: 'Titus', James: 'Jas',
      Jonah: 'Jon', Joshua: 'Josh', Jeremiah: 'Jer', Ezekiel: 'Ezek', Ecclesiastes: 'Eccl', Habakkuk: 'Hab', Zephaniah: 'Zeph', Zechariah: 'Zech',
      Psalms: 'Ps', Proverbs: 'Prov', Nehemiah: 'Neh', Esther: 'Esth', Lamentations: 'Lam', Hebrews: 'Heb', Colossians: 'Col', Ephesians: 'Eph', Galatians: 'Gal'
    };
    if (special[name]) return special[name];
    const m = String(name).match(/^([123]) (.+)$/);
    const numbered = { Samuel: 'Sam', Kings: 'Kgs', Chronicles: 'Chr', Corinthians: 'Cor', Thessalonians: 'Thes', Timothy: 'Tim', Peter: 'Pet', John: 'Jn' };
    if (m) return `${m[1]} ${numbered[m[2]] || m[2].slice(0, 3)}`;
    return String(name).slice(0, 3);
  }

  const api = { BOOKS, BOOK_NAMES, bookKey, canonicalBook, bookFromReference, rawBookName, shortBook };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BTBooks = api;
})(typeof self !== 'undefined' ? self : this);
