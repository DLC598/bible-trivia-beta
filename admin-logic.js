/* Bible Trivia Studio: pure logic (no page, no network).
   Shared by the Studio pages and by tests/logic.test.js, so every rule here can be tested in Node. */
(function(root){
'use strict';

function esc(v=''){return String(v??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}

/* ---------- Lookups (built once per data change, so nothing scans whole tables per row) ---------- */
function groupBy(list,key){const m=new Map();for(const x of list){const k=x[key];let a=m.get(k);if(!a)m.set(k,a=[]);a.push(x)}return m}
function countBy(list,key){const m=new Map();for(const x of list){const k=x[key];m.set(k,(m.get(k)||0)+1)}return m}
function buildIndexes({questions=[],reviewFlags=[],questionViews=[],learningResponses=[],feedback=[]}={}){
  return{
    questionById:new Map(questions.map(q=>[q.id,q])),
    openFlagsById:groupBy(reviewFlags.filter(f=>!f.resolved_at),'question_id'),
    viewCountById:countBy(questionViews,'question_id'),
    learningById:groupBy(learningResponses,'question_id'),
    feedbackById:groupBy(feedback,'question_id')
  };
}
function openFlagsFor(idx,id){return idx.openFlagsById.get(id)||[]}

/* ---------- Review flags and the priority queue ---------- */
const PRIORITY_WEIGHTS={submission:13,user_feedback:8,duplicate:5,ai_flagged:3,baseline:1};
const FLAG_LABELS={submission:'New submission',user_feedback:'Player feedback',ai_flagged:'AI-suggested edit',duplicate:'Possible duplicate'};
function flagTypeLabel(t){return FLAG_LABELS[t]||t}

function isTitusDraft(q){return q?.status==='Draft'&&/^titus/i.test(String(q?.created_by||'').trim())}
/* ESV completeness: a question should carry a reference and the passage text it quotes. */
function esvGaps(q){const gaps=[];if(!String(q?.reference??'').trim())gaps.push('reference');if(!String(q?.passage_text??'').trim())gaps.push('passage');return gaps}
function esvBadgeText(gaps){if(!gaps.length)return'';return gaps.length===2?'ESV: no reference or passage':gaps[0]==='reference'?'ESV: no reference':'ESV: no passage text'}

function scoreQuestion(q,idx){
  let score=0;const flagLabels=[];
  if(q.status==='Published'){
    for(const f of openFlagsFor(idx,q.id)){
      score+=PRIORITY_WEIGHTS[f.flag_type]||0;
      const label=flagTypeLabel(f.flag_type);
      if(!flagLabels.includes(label))flagLabels.push(label);
    }
    if(!flagLabels.length&&!q.reviewed){score=PRIORITY_WEIGHTS.baseline;flagLabels.push('Unreviewed')}
  }
  return{score,flagLabels};
}
function buildPriorityItems(questions,submissions,idx){
  const items=[];
  for(const s of submissions){
    if(s.status!=='Pending')continue;
    items.push({type:'submission',key:'sub:'+s.submission_id,raw:s,score:PRIORITY_WEIGHTS.submission,flagLabels:['User Submitted'],
      id:'—',title:s.question||'(No question text supplied)',category:s.category||'—',difficulty:s.difficulty||'—',status:'Pending',review:'—',views:0,good:0,updated:s.submitted_at,esv:[],titus:false});
  }
  for(const q of questions){
    if(q.status==='Removed')continue;
    const {score,flagLabels}=scoreQuestion(q,idx);
    items.push({type:'question',key:'q:'+q.id,raw:q,score,flagLabels,id:q.id,title:q.question,category:q.category,difficulty:q.difficulty,status:q.status,
      review:q.status==='Published'?(q.reviewed?'Reviewed':'Needs Review'):'—',
      views:idx.viewCountById.get(q.id)||0,good:q.good_question_count||0,updated:q.updated_at,esv:esvGaps(q),titus:isTitusDraft(q)});
  }
  return items;
}
function filterPriorityItems(items,tab){
  switch(tab){
    case'submission':return items.filter(i=>i.type==='submission');
    case'needs-attention':return items.filter(i=>i.flagLabels.includes('Player feedback'));
    case'duplicate':return items.filter(i=>i.flagLabels.includes('Possible duplicate'));
    case'ai':return items.filter(i=>i.flagLabels.includes('AI-suggested edit'));
    case'baseline':return items.filter(i=>i.flagLabels.includes('Unreviewed'));
    case'titus':return items.filter(i=>i.titus);
    default:return items;
  }
}
function sortPriorityItems(items,{key,dir}){
  const mul=dir==='asc'?1:-1;
  const val=item=>{
    if(key==='updated')return new Date(item.updated||0).getTime();
    if(key==='score'||key==='views'||key==='good')return item[key]||0;
    const v=item[key];return typeof v==='string'?v.toLowerCase():v;
  };
  return [...items].sort((a,b)=>{const av=val(a),bv=val(b);return av<bv?-mul:av>bv?mul:0});
}

/* Flagged questions first, then every Published question not yet reviewed (both by ID). */
function reviewQueue(questions,idx,excludeId=''){
  const byId=(a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true});
  const flagged=[],baseline=[];
  for(const q of questions){
    if(q.id===excludeId||q.status!=='Published')continue;
    if(idx.openFlagsById.has(q.id))flagged.push(q);else if(!q.reviewed)baseline.push(q);
  }
  return [...flagged.sort(byId),...baseline.sort(byId)];
}

/* ---------- Question Bank search ---------- */
const hayCache=new WeakMap();
function questionHay(q){let h=hayCache.get(q);if(h===undefined){h=[q.id,q.question,q.answer,q.reference,q.category,q.difficulty,q.passage_text,q.internal_notes,q.explanation].join(' ').toLowerCase();hayCache.set(q,h)}return h}
function questionMatches(q,{text='',cat='all',status='all',review='all',titusOnly=false}={}){
  if(titusOnly&&!isTitusDraft(q))return false;
  if(status==='all'?q.status==='Removed':q.status!==status)return false;
  if(cat!=='all'&&q.category!==cat)return false;
  if(review==='reviewed'&&!q.reviewed)return false;
  if(review==='unreviewed'&&q.reviewed)return false;
  return !text||questionHay(q).includes(text);
}

/* ---------- Learning analytics ---------- */
function learningAnalytics(responses,questionById){
  let knewIt=0;const byCategory={};
  for(const r of responses){
    const knew=r.response==='Knew It';if(knew)knewIt++;
    const cat=questionById.get(r.question_id)?.category||'Uncategorized';
    const c=byCategory[cat]||(byCategory[cat]={knewIt:0,total:0});
    c.total++;if(knew)c.knewIt++;
  }
  const total=responses.length;
  return{total,knewIt,percent:total?Math.round(knewIt/total*100):0,byCategory};
}

/* ---------- Import ---------- */
const allowedDifficulties=['Easy','Medium','Hard'];
const IMPORT_STATUSES=['Draft','Published','Retired','Removed'];
function normalizeHeader(v=''){return String(v).trim().toLowerCase().replace(/[^a-z0-9]+/g,'')}
const IMPORT_FIELDS={
  id:['id','questionid','questionnumber','qid'],question:['question','questiontext','prompt'],answer:['answer','answertext','correctanswer'],
  category:['category','topic'],difficulty:['difficulty','level'],reference:['reference','scripturereference','scripture','biblereference','verse'],
  status:['status','publicationstatus'],passage_text:['passagetext','esvtext','scripturetext'],internal_notes:['internalnotes','notes','editorialnotes'],
  explanation:['explanation','context','contextnote'],translation:['translation','version','bibletranslation'],created_by:['createdby','author']
};
/* Optional columns are only sent when the file has that column, so a file without (say) a passage column cannot blank existing passages. */
const IMPORT_OPTIONAL=['reference','passage_text','internal_notes','explanation','translation','created_by'];
function headerKey(row,names){const keys=Object.keys(row);return keys.find(k=>names.includes(normalizeHeader(k)))}
function firstValue(row,names){const key=headerKey(row,names);return key!==undefined&&row[key]!==undefined&&row[key]!==null?String(row[key]).trim():''}
function importColumnsPresent(rawRows){const present=new Set();for(const r of rawRows)for(const f of IMPORT_OPTIONAL)if(headerKey(r,IMPORT_FIELDS[f])!==undefined)present.add(f);return present}
function mapImportRow(row,index,defaultStatus){
  const v=f=>firstValue(row,IMPORT_FIELDS[f]);
  const id=v('id'),question=v('question'),answer=v('answer');
  const category=v('category')||'Uncategorized';
  const rawDifficulty=v('difficulty')||'Medium';
  const difficulty=allowedDifficulties.find(d=>d.toLowerCase()===rawDifficulty.toLowerCase())||rawDifficulty;
  const reference=v('reference');
  const rawStatus=v('status');
  const status=IMPORT_STATUSES.find(s=>s.toLowerCase()===rawStatus.toLowerCase())||defaultStatus;
  const errors=[],warnings=[];
  if(!id)errors.push('Missing ID');if(!question)errors.push('Missing question');if(!answer)errors.push('Missing answer');
  if(!allowedDifficulties.includes(difficulty))errors.push(`Invalid difficulty: ${rawDifficulty}`);
  if(!reference)warnings.push('Missing Scripture reference');
  return{row:index+2,id,question,answer,category,difficulty,reference:reference||null,status,
    passage_text:v('passage_text')||null,internal_notes:v('internal_notes')||null,explanation:v('explanation')||null,translation:v('translation')||null,created_by:v('created_by')||null,
    reviewed:false,reviewed_at:null,needs_more_work:false,errors,warnings};
}
function qaKey(r){return `${r.question}`.trim().toLowerCase()+'|'+`${r.answer}`.trim().toLowerCase()}
function validateImport(rawRows,defaultStatus,existingIds=new Set()){
  const mapped=rawRows.map((r,i)=>mapImportRow(r,i,defaultStatus));
  const ids=countBy(mapped.filter(r=>r.id),'id');
  const qa=new Map();for(const r of mapped)if(r.question&&r.answer){const k=qaKey(r);qa.set(k,(qa.get(k)||0)+1)}
  for(const r of mapped){
    if(r.id&&ids.get(r.id)>1)r.errors.push('Duplicate ID in file');
    if(r.question&&r.answer&&qa.get(qaKey(r))>1)r.warnings.push('Possible duplicate question and answer');
    if(r.id&&existingIds.has(r.id))r.warnings.push('Existing ID will be updated');
  }
  return mapped;
}
function importPayload(rows,present,allowedOptional){
  const send=IMPORT_OPTIONAL.filter(f=>present.has(f)&&allowedOptional.includes(f));
  return rows.filter(r=>!r.errors.length).map(r=>{
    const o={id:r.id,category:r.category,difficulty:r.difficulty,question:r.question,answer:r.answer,status:r.status,reviewed:r.reviewed,reviewed_at:r.reviewed_at,needs_more_work:r.needs_more_work};
    for(const f of send)o[f]=r[f];
    return o;
  });
}
/* What an import will do to existing rows, for the warning before anything is written. */
function importImpact(rows,questionById,present){
  const valid=rows.filter(r=>!r.errors.length);
  const existing=valid.filter(r=>questionById.has(r.id));
  const revived=existing.filter(r=>questionById.get(r.id).status==='Removed'&&r.status!=='Removed');
  const reviewReset=existing.filter(r=>questionById.get(r.id).reviewed);
  const untouched=IMPORT_OPTIONAL.filter(f=>!present.has(f));
  return{total:valid.length,added:valid.length-existing.length,updated:existing.length,revived:revived.length,reviewReset:reviewReset.length,untouched};
}
function chunk(list,size){const out=[];for(let i=0;i<list.length;i+=size)out.push(list.slice(i,i+size));return out}
function describeRowSpan(rows){if(!rows.length)return'';const a=rows[0].row,b=rows[rows.length-1].row;return a===b?`row ${a}`:`rows ${a}–${b}`}

/* ---------- Feedback triage (Titus) ---------- */
const TRIAGE_STATUSES=['New','Titus_In_Progress','Titus_Resolved','Needs_Dan','Dismissed'];
const FEEDBACK_STATUS_OPTIONS=['New','Under Review','Revision Planned','Resolved','Dismissed','Titus_In_Progress','Titus_Resolved','Needs_Dan'];
const STATUS_LABELS={Titus_In_Progress:'Titus: In Progress',Titus_Resolved:'Titus Resolved',Needs_Dan:'Needs Dan'};
function statusLabel(s){return STATUS_LABELS[s]||String(s??'New')}
/* Maps every stored value, including legacy lower-case ones, to a bucket so no row ever drops out of view. */
function triageBucket(status){
  const l=String(status??'').trim().toLowerCase().replace(/[\s-]+/g,'_');
  if(!l||l==='new'||l==='open'||l==='pending')return'New';
  if(l==='needs_dan')return'Needs_Dan';
  if(l==='titus_resolved')return'Titus_Resolved';
  if(l==='titus_in_progress')return'Titus_In_Progress';
  if(l==='dismissed')return'Dismissed';
  if(l==='resolved'||l==='closed')return'Resolved';
  return'In_Progress';
}
function isOpenFeedback(status){return !['Resolved','Dismissed','Titus_Resolved'].includes(triageBucket(status))}
function matchesTriageTab(status,tab){
  const b=triageBucket(status);
  return tab==='new'?b==='New':tab==='needs-dan'?b==='Needs_Dan':tab==='titus-resolved'?b==='Titus_Resolved':true;
}
function statusOptions(current){const opts=[...FEEDBACK_STATUS_OPTIONS];if(current&&!opts.includes(current))opts.unshift(current);return opts}

/* question_edit_log.diff_json: accepts {field:{before,after}}, {field:[before,after]}, {field:{old,new}} or {before:{...},after:{...}}. */
const REVERTABLE_FIELDS=['question','answer','reference','passage_text','explanation','translation','category','difficulty','tags','internal_notes'];
function normalizeDiff(diff){
  if(typeof diff==='string'){try{diff=JSON.parse(diff)}catch{return[]}}
  if(!diff||typeof diff!=='object')return[];
  const out=[];
  if(diff.before&&diff.after&&typeof diff.before==='object'&&typeof diff.after==='object'&&!Array.isArray(diff.before)){
    for(const f of new Set([...Object.keys(diff.before),...Object.keys(diff.after)]))out.push({field:f,before:diff.before[f]??null,after:diff.after[f]??null});
    return out;
  }
  for(const [f,v] of Object.entries(diff)){
    if(Array.isArray(v)&&v.length===2)out.push({field:f,before:v[0]??null,after:v[1]??null});
    else if(v&&typeof v==='object'&&('before' in v||'after' in v))out.push({field:f,before:v.before??null,after:v.after??null});
    else if(v&&typeof v==='object'&&('old' in v||'new' in v))out.push({field:f,before:v.old??null,after:v.new??null});
  }
  return out;
}
function sameValue(a,b){const n=x=>x===undefined||x===null||x===''?null:Array.isArray(x)?JSON.stringify(x):typeof x==='object'?JSON.stringify(x):String(x);return n(a)===n(b)}
/* Builds the update that puts a question back, and lists fields that were changed again since (conflicts). */
function revertPlan(question,diffRows){
  const patch={},conflicts=[],skipped=[];
  for(const d of diffRows){
    if(!REVERTABLE_FIELDS.includes(d.field)){skipped.push(d.field);continue}
    patch[d.field]=d.before;
    if(question&&!sameValue(question[d.field],d.after))conflicts.push(d.field);
  }
  const reverse={};for(const d of diffRows)if(d.field in patch)reverse[d.field]={before:question?question[d.field]??null:d.after,after:d.before};
  return{patch,conflicts,skipped,reverse};
}

/* ---------- Submissions, coverage, misc ---------- */
function nextQuestionId(questions){
  let max=0;for(const q of questions){const m=String(q.id||'').match(/(\d+)$/);if(m){const n=Number(m[1]);if(Number.isFinite(n)&&n>max)max=n}}
  return `BTQ-${String(max+1).padStart(5,'0')}`;
}
function submissionDraftNote(submissionId,note=''){return `Created from public submission ${submissionId}. ${note}`.trim()}
/* A Draft already made from this submission (for example when the status update failed last time). */
function draftFromSubmission(questions,submissionId){const prefix=`Created from public submission ${submissionId}.`;return questions.find(q=>String(q.internal_notes||'').startsWith(prefix))||null}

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
  const seg=String(raw).split(';')[0].trim();if(!seg)return null;
  const lower=seg.toLowerCase();
  for(const key of COVERAGE_BOOK_KEYS){
    const k=key.toLowerCase();
    if(lower.startsWith(k)){const next=lower.charAt(k.length);if(next===''||next===' '||next===':')return{book:key,group:COVERAGE_BOOK_GROUPS[key]}}
  }
  return null;
}
function coverageCounts(questions){
  const counts={};COVERAGE_GROUP_ORDER.forEach(g=>counts[g]=0);
  let unparsed=0;const examples=[];
  for(const q of questions){
    if(q.status!=='Published')continue;
    const p=parseScriptureReference(q.reference);
    if(p)counts[p.group]++;else{unparsed++;if(examples.length<8)examples.push(`${q.id}: "${q.reference||'(empty)'}"`)}
  }
  return{counts,unparsed,examples};
}

/* Finds the column a PostgREST "does not exist" error names, so the Studio can retry without it. */
function missingColumnFrom(error,candidates){
  if(!error)return null;
  const msg=String(error.message||'');
  if(error.code!=='42703'&&!/column .* does not exist|Could not find the '.*' column/i.test(msg))return null;
  const m=msg.match(/column\s+(?:[\w"]+\.)?"?(\w+)"?\s+does not exist/i)||msg.match(/Could not find the '(\w+)' column/i);
  if(m&&candidates.includes(m[1]))return m[1];
  return candidates.length?'*':null;
}
function isMissingTable(error){return Boolean(error)&&(error.code==='42P01'||error.code==='PGRST205'||/relation .* does not exist|Could not find the table/i.test(String(error.message||'')))}

const api={esc,groupBy,countBy,buildIndexes,openFlagsFor,PRIORITY_WEIGHTS,flagTypeLabel,isTitusDraft,esvGaps,esvBadgeText,scoreQuestion,buildPriorityItems,filterPriorityItems,sortPriorityItems,reviewQueue,questionMatches,
  learningAnalytics,allowedDifficulties,normalizeHeader,firstValue,mapImportRow,validateImport,importColumnsPresent,importPayload,importImpact,IMPORT_OPTIONAL,chunk,describeRowSpan,
  TRIAGE_STATUSES,FEEDBACK_STATUS_OPTIONS,statusLabel,triageBucket,isOpenFeedback,matchesTriageTab,statusOptions,REVERTABLE_FIELDS,normalizeDiff,sameValue,revertPlan,
  nextQuestionId,submissionDraftNote,draftFromSubmission,COVERAGE_GROUP_ORDER,parseScriptureReference,coverageCounts,missingColumnFrom,isMissingTable};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.StudioLogic=api;
})(typeof window!=='undefined'?window:globalThis);
