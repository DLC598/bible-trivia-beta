const COVERAGE_GROUP_ORDER=['Pentateuch','OT History','Poetry','OT Prophecy','Gospels','NT History','Epistles','NT Prophecy'];
const COVERAGE_BOOK_GROUPS={
  'Genesis':'Pentateuch','Exodus':'Pentateuch','Leviticus':'Pentateuch','Numbers':'Pentateuch','Deuteronomy':'Pentateuch',
  'Joshua':'OT History','Judges':'OT History','Ruth':'OT History','1 Samuel':'OT History','2 Samuel':'OT History','1 Kings':'OT History','2 Kings':'OT History','1 Chronicles':'OT History','2 Chronicles':'OT History','Ezra':'OT History','Nehemiah':'OT History','Esther':'OT History',
  'Job':'Poetry','Psalms':'Poetry','Psalm':'Poetry','Proverbs':'Poetry','Ecclesiastes':'Poetry','Song of Solomon':'Poetry','Song of Songs':'Poetry',
  'Isaiah':'OT Prophecy','Jeremiah':'OT Prophecy','Lamentations':'OT Prophecy','Ezekiel':'OT Prophecy','Daniel':'OT Prophecy','Hosea':'OT Prophecy','Joel':'OT Prophecy','Amos':'OT Prophecy','Obadiah':'OT Prophecy','Jonah':'OT Prophecy','Micah':'OT Prophecy','Nahum':'OT Prophecy','Habakkuk':'OT Prophecy','Zephaniah':'OT Prophecy','Haggai':'OT Prophecy','Zechariah':'OT Prophecy','Malachi':'OT Prophecy',
  'Matthew':'Gospels','Mark':'Gospels','Luke':'Gospels','John':'Gospels',
  'Acts':'NT History',
  'Romans':'Epistles','1 Corinthians':'Epistles','2 Corinthians':'Epistles','Galatians':'Epistles','Ephesians':'Epistles','Philippians':'Epistles','Colossians':'Epistles','1 Thessalonians':'Epistles','2 Thessalonians':'Epistles','1 Timothy':'Epistles','2 Timothy':'Epistles','Titus':'Epistles','Philemon':'Epistles','Hebrews':'Epistles','James':'Epistles','1 Peter':'Epistles','2 Peter':'Epistles','1 John':'Epistles','2 John':'Epistles','3 John':'Epistles','Jude':'Epistles',
  'Revelation':'NT Prophecy'
};
const COVERAGE_BOOK_KEYS=Object.keys(COVERAGE_BOOK_GROUPS).sort((a,b)=>b.length-a.length);

function parseScriptureReference(raw){
  if(!raw)return null;
  const seg=String(raw).split(';')[0].trim();
  if(!seg)return null;
  const lower=seg.toLowerCase();
  for(const key of COVERAGE_BOOK_KEYS){
    const klower=key.toLowerCase();
    if(lower.startsWith(klower)){
      const next=lower.charAt(klower.length);
      if(next===''||next===' '||next===':')return{book:key,group:COVERAGE_BOOK_GROUPS[key]};
    }
  }
  return null;
}

function renderScriptureCoverage(){
  const counts={};COVERAGE_GROUP_ORDER.forEach(g=>counts[g]=0);
  let unparsed=0;const examples=[];
  questions.filter(q=>q.status==='Published').forEach(q=>{
    const parsed=parseScriptureReference(q.reference);
    if(parsed){counts[parsed.group]++;}
    else{unparsed++;if(examples.length<8)examples.push(`${q.id}: "${q.reference||'(empty)'}"`);}
  });
  const total=Object.values(counts).reduce((a,b)=>a+b,0);
  const max=Math.max(1,...Object.values(counts));
  $('coverageBars').innerHTML=COVERAGE_GROUP_ORDER.map(g=>{
    const n=counts[g];
    const pct=total?Math.round(n/total*1000)/10:0;
    const barPct=Math.round(n/max*100);
    return `<div class="coverage-row"><span class="coverage-label">${esc(g)}</span><div class="coverage-track"><span style="width:${barPct}%"></span></div><span class="coverage-count">${n} <small>(${pct}%)</small></span></div>`;
  }).join('');
  $('coverageUnparsed').textContent=unparsed
    ?`${unparsed} Published question${unparsed===1?'':'s'} had a reference that couldn't be matched to a book, and ${unparsed===1?'is':'are'} excluded from the counts above.`
    :'Every Published question\'s reference was matched to a book.';
  $('coverageUnparsedExamples').innerHTML=examples.map(e=>`<li>${esc(e)}</li>`).join('');
}
