// Logic tests with no packages: node tests/logic.test.js   (uses only Node's built-in assert)
const assert=require('node:assert/strict');
const L=require('../admin-logic.js');
const tests=[];const test=(name,fn)=>tests.push([name,fn]);

const Q=(id,o={})=>({id,status:'Published',reviewed:false,category:'Gospels',difficulty:'Easy',question:`Q ${id}?`,answer:'A',reference:'John 3:16',passage_text:'For God so loved the world',...o});
const flag=(qid,type,resolved=null)=>({id:Math.random(),question_id:qid,flag_type:type,resolved_at:resolved,created_at:'2026-12-01'});

/* ---- Priority scoring ---- */
test('priority: weights add up per open flag, duplicates of a label shown once',()=>{
  const qs=[Q('BTQ-00001')];
  const idx=L.buildIndexes({questions:qs,reviewFlags:[flag('BTQ-00001','user_feedback'),flag('BTQ-00001','user_feedback'),flag('BTQ-00001','ai_flagged'),flag('BTQ-00001','duplicate','2026-12-02')]});
  const [item]=L.buildPriorityItems(qs,[],idx);
  assert.equal(item.score,8+8+3);
  assert.deepEqual(item.flagLabels,['Player feedback','AI-suggested edit']);
});
test('priority: unreviewed Published with no flags scores the baseline 1; reviewed scores 0',()=>{
  const qs=[Q('A1'),Q('A2',{reviewed:true})];
  const items=L.buildPriorityItems(qs,[],L.buildIndexes({questions:qs}));
  assert.deepEqual(items.map(i=>[i.score,i.flagLabels.join()]),[[1,'Unreviewed'],[0,'']]);
});
test('priority: flags on Drafts do not score; Removed questions are left out',()=>{
  const qs=[Q('D1',{status:'Draft'}),Q('R1',{status:'Removed'})];
  const items=L.buildPriorityItems(qs,[],L.buildIndexes({questions:qs,reviewFlags:[flag('D1','user_feedback')]}));
  assert.equal(items.length,1);assert.equal(items[0].score,0);
});
test('priority: pending submissions score 13, others are left out',()=>{
  const items=L.buildPriorityItems([],[{submission_id:'s1',status:'Pending'},{submission_id:'s2',status:'Approved'}],L.buildIndexes());
  assert.equal(items.length,1);assert.equal(items[0].score,13);assert.equal(items[0].key,'sub:s1');
});
test('priority: tabs and sorting (score desc, then by text)',()=>{
  const qs=[Q('B'),Q('A',{status:'Draft',created_by:'Titus'})];
  const idx=L.buildIndexes({questions:qs,reviewFlags:[flag('B','duplicate')],questionViews:[{question_id:'B'},{question_id:'B'}]});
  const items=L.buildPriorityItems(qs,[{submission_id:'s',status:'Pending',question:'S'}],idx);
  assert.equal(L.filterPriorityItems(items,'duplicate').length,1);
  assert.equal(L.filterPriorityItems(items,'titus')[0].id,'A');
  assert.equal(L.filterPriorityItems(items,'submission').length,1);
  assert.deepEqual(L.sortPriorityItems(items,{key:'score',dir:'desc'}).map(i=>i.score),[13,5,0]);
  assert.equal(items.find(i=>i.id==='B').views,2);
});

/* ---- Flag lookups and the review queue ---- */
test('flags: only open flags are indexed',()=>{
  const idx=L.buildIndexes({reviewFlags:[flag('X','ai_flagged'),flag('X','user_feedback','2026-12-03'),flag('Y','duplicate')]});
  assert.equal(L.openFlagsFor(idx,'X').length,1);assert.equal(L.openFlagsFor(idx,'Z').length,0);
});
test('review queue: flagged first, then unreviewed, both by numeric ID; excludes one',()=>{
  const qs=[Q('BTQ-10'),Q('BTQ-9'),Q('BTQ-2',{reviewed:true}),Q('BTQ-1',{reviewed:true}),Q('BTQ-3',{status:'Draft'})];
  const idx=L.buildIndexes({questions:qs,reviewFlags:[flag('BTQ-2','user_feedback')]});
  assert.deepEqual(L.reviewQueue(qs,idx).map(q=>q.id),['BTQ-2','BTQ-9','BTQ-10']);
  assert.deepEqual(L.reviewQueue(qs,idx,'BTQ-9').map(q=>q.id),['BTQ-2','BTQ-10']);
});
test('lookups scale: 2,000 questions × 2,000 flags indexed quickly',()=>{
  const qs=Array.from({length:2000},(_,i)=>Q(`BTQ-${i}`));
  const flags=Array.from({length:2000},(_,i)=>flag(`BTQ-${i%2000}`,'ai_flagged',i%100?'x':null));
  const t=Date.now();const idx=L.buildIndexes({questions:qs,reviewFlags:flags});L.buildPriorityItems(qs,[],idx);L.reviewQueue(qs,idx);
  assert.ok(Date.now()-t<200,`took ${Date.now()-t} ms`);
});

/* ---- Learning analytics ---- */
test('learning: overall percent and per-category counts, unknown questions go to Uncategorized',()=>{
  const qs=[Q('A',{category:'People'}),Q('B',{category:'History'})];
  const r=L.learningAnalytics([{question_id:'A',response:'Knew It'},{question_id:'A',response:'Still Learning'},{question_id:'B',response:'Knew It'},{question_id:'gone',response:'Knew It'}],new Map(qs.map(q=>[q.id,q])));
  assert.equal(r.total,4);assert.equal(r.knewIt,3);assert.equal(r.percent,75);
  assert.deepEqual(r.byCategory,{People:{knewIt:1,total:2},History:{knewIt:1,total:1},Uncategorized:{knewIt:1,total:1}});
  assert.equal(L.learningAnalytics([],new Map()).percent,0);
});

/* ---- Import validation and duplicate detection ---- */
test('import: header names are matched loosely; blanks and bad difficulty are errors',()=>{
  const rows=L.validateImport([{'Question ID':'BTQ-1','Question Text':'Who?','Correct Answer':'Me','Level':'hard','Scripture Reference':'Ruth 1:1'},{ID:'',Question:'',Answer:'',Difficulty:'Impossible'}],'Draft');
  assert.deepEqual([rows[0].id,rows[0].difficulty,rows[0].reference,rows[0].status,rows[0].row],['BTQ-1','Hard','Ruth 1:1','Draft',2]);
  assert.deepEqual(rows[1].errors,['Missing ID','Missing question','Missing answer','Invalid difficulty: Impossible']);
  assert.deepEqual(rows[1].warnings,['Missing Scripture reference']);
});
test('import duplicates: same ID twice is blocked; same question+answer is a warning; existing IDs flagged',()=>{
  const rows=L.validateImport([{id:'X1',question:'Q?',answer:'A'},{id:'X1',question:'Other?',answer:'B'},{id:'X2',question:' q? ',answer:'a'},{id:'OLD',question:'New?',answer:'N'}],'Draft',new Set(['OLD']));
  assert.ok(rows[0].errors.includes('Duplicate ID in file')&&rows[1].errors.includes('Duplicate ID in file'));
  assert.ok(rows[0].warnings.includes('Possible duplicate question and answer')&&rows[2].warnings.includes('Possible duplicate question and answer'));
  assert.ok(rows[3].warnings.includes('Existing ID will be updated'));
});
test('import: Removed status is kept (re-importing the live bank cannot bring removed questions back)',()=>{
  assert.equal(L.mapImportRow({id:'a',question:'q',answer:'a',status:'Removed'},0,'Draft').status,'Removed');
  assert.equal(L.mapImportRow({id:'a',question:'q',answer:'a',status:'weird'},0,'Published').status,'Published');
});
test('import payload: optional columns only sent when the file has them',()=>{
  const raw=[{id:'A',question:'q',answer:'a',reference:'John 1:1'}];
  const rows=L.validateImport(raw,'Draft');const present=L.importColumnsPresent(raw);
  const [p]=L.importPayload(rows,present,L.IMPORT_OPTIONAL);
  assert.equal(p.reference,'John 1:1');assert.ok(!('passage_text' in p)&&!('internal_notes' in p)&&!('explanation' in p));
  const [p2]=L.importPayload(L.validateImport([{id:'A',question:'q',answer:'a',explanation:'x'}],'Draft'),new Set(['explanation']),['reference']);
  assert.ok(!('explanation' in p2),'explanation not sent when the database lacks the column');
});
test('import impact: counts new, overwritten, review resets and revived rows',()=>{
  const existing=new Map([['A',{id:'A',status:'Removed',reviewed:false}],['B',{id:'B',status:'Published',reviewed:true}]]);
  const rows=L.validateImport([{id:'A',question:'q',answer:'a'},{id:'B',question:'q2',answer:'b'},{id:'C',question:'q3',answer:'c'}],'Draft',new Set(existing.keys()));
  assert.deepEqual(L.importImpact(rows,existing,new Set()),{total:3,added:1,updated:2,revived:1,reviewReset:1,untouched:L.IMPORT_OPTIONAL});
});
test('import chunks: row spans for the failure report',()=>{
  const rows=Array.from({length:450},(_,i)=>({row:i+2}));const parts=L.chunk(rows,200);
  assert.deepEqual(parts.map(L.describeRowSpan),['rows 2–201','rows 202–401','rows 402–451']);
});

/* ---- Titus: drafts, ESV completeness, triage, revert ---- */
test('Titus drafts: Draft + created_by starting with Titus (any case)',()=>{
  assert.ok(L.isTitusDraft({status:'Draft',created_by:'titus (bot)'}));
  assert.ok(!L.isTitusDraft({status:'Published',created_by:'Titus'}));
  assert.ok(!L.isTitusDraft({status:'Draft',created_by:null}));
});
test('ESV completeness badge',()=>{
  assert.deepEqual(L.esvGaps({reference:' ',passage_text:''}),['reference','passage']);
  assert.equal(L.esvBadgeText(L.esvGaps({reference:'John 1:1',passage_text:''})),'ESV: no passage text');
  assert.equal(L.esvBadgeText([]),'');
});
test('triage buckets: legacy values never drop out of view',()=>{
  const map=s=>L.triageBucket(s);
  assert.deepEqual(['New','open',null,'','Needs_Dan','needs dan','Titus_Resolved','resolved','Resolved','Dismissed','Under Review','Titus_In_Progress'].map(map),
    ['New','New','New','New','Needs_Dan','Needs_Dan','Titus_Resolved','Resolved','Resolved','Dismissed','In_Progress','Titus_In_Progress']);
  assert.ok(L.matchesTriageTab('open','new')&&L.matchesTriageTab('anything','all')&&!L.matchesTriageTab('New','needs-dan'));
  assert.deepEqual(L.statusOptions('open').slice(0,2),['open','New']);
  assert.equal(L.statusLabel('Needs_Dan'),'Needs Dan');
  assert.ok(!L.isOpenFeedback('Titus_Resolved')&&L.isOpenFeedback('Needs_Dan'));
});
test('diff formats are all understood',()=>{
  const expect=[{field:'answer',before:'Old',after:'New'}];
  assert.deepEqual(L.normalizeDiff({answer:{before:'Old',after:'New'}}),expect);
  assert.deepEqual(L.normalizeDiff({answer:['Old','New']}),expect);
  assert.deepEqual(L.normalizeDiff({answer:{old:'Old',new:'New'}}),expect);
  assert.deepEqual(L.normalizeDiff({before:{answer:'Old'},after:{answer:'New'}}),expect);
  assert.deepEqual(L.normalizeDiff('{"answer":["Old","New"]}'),expect);
  assert.deepEqual(L.normalizeDiff('not json'),[]);
});
test('revert plan: restores before-values, reports later edits and fields it will not touch',()=>{
  const q={id:'A',answer:'New',question:'Changed again',status:'Published'};
  const plan=L.revertPlan(q,L.normalizeDiff({answer:['Old','New'],question:['Q1','Q2'],status:['Draft','Published']}));
  assert.deepEqual(plan.patch,{answer:'Old',question:'Q1'});
  assert.deepEqual(plan.conflicts,['question']);
  assert.deepEqual(plan.skipped,['status']);
  assert.deepEqual(plan.reverse.answer,{before:'New',after:'Old'});
  assert.ok(L.sameValue(null,'')&&L.sameValue(['a'],['a'])&&!L.sameValue('a','b'));
});

/* ---- Other helpers ---- */
test('missing column detection from PostgREST errors',()=>{
  assert.equal(L.missingColumnFrom({code:'42703',message:'column questions.explanation does not exist'},['explanation','translation']),'explanation');
  assert.equal(L.missingColumnFrom({code:'PGRST204',message:"Could not find the 'translation' column of 'questions' in the schema cache"},['translation']),'translation');
  assert.equal(L.missingColumnFrom({code:'42703',message:'something odd'},['a']),'*');
  assert.equal(L.missingColumnFrom({code:'42501',message:'permission denied'},['a']),null);
  assert.ok(L.isMissingTable({code:'PGRST205',message:"Could not find the table 'public.question_edit_log'"})&&!L.isMissingTable({code:'42501'}));
});
test('next question ID, submission drafts and coverage',()=>{
  assert.equal(L.nextQuestionId([{id:'BTQ-00009'},{id:'BTQ-00120'},{id:'odd'}]),'BTQ-00121');
  assert.equal(L.nextQuestionId([]),'BTQ-00001');
  const qs=[{id:'X',internal_notes:L.submissionDraftNote('sub-7','note')}];
  assert.equal(L.draftFromSubmission(qs,'sub-7').id,'X');assert.equal(L.draftFromSubmission(qs,'sub-70'),null);
  assert.deepEqual(L.parseScriptureReference('1 John 4:8; John 3:16'),{book:'1 John',group:'Epistles'});
  assert.equal(L.parseScriptureReference('Johnny 1:1'),null);
  const c=L.coverageCounts([{status:'Published',reference:'Psalm 23'},{status:'Published',reference:''},{status:'Draft',reference:'Acts 1:1'}]);
  assert.equal(c.counts.Poetry,1);assert.equal(c.unparsed,1);assert.equal(c.counts['NT History'],0);
});
test('esc escapes every HTML-significant character',()=>{
  assert.equal(L.esc(`<a href="x">'&'</a>`),'&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(L.esc(null),'');assert.equal(L.esc(0),'0');
});
test('question search: status, category, review and Titus filters',()=>{
  const qs=[Q('A',{passage_text:'grace abounds'}),Q('B',{status:'Removed'}),Q('C',{status:'Draft',created_by:'Titus'}),Q('D',{reviewed:true,category:'People'})];
  const ids=f=>qs.filter(q=>L.questionMatches(q,f)).map(q=>q.id).join();
  assert.equal(ids({}),'A,C,D');assert.equal(ids({status:'Removed'}),'B');assert.equal(ids({text:'grace'}),'A');
  assert.equal(ids({titusOnly:true}),'C');assert.equal(ids({review:'reviewed'}),'D');assert.equal(ids({cat:'People'}),'D');
});

let pass=0,fail=0;
for(const [name,fn] of tests){try{fn();pass++;console.log(`PASS  ${name}`)}catch(e){fail++;console.log(`FAIL  ${name}\n      ${e.message}`)}}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
