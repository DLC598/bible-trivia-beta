/* Page-level checks: the real admin.html and Studio scripts in jsdom, against the in-memory sample backend.
   Optional (needs jsdom): npm i --no-save jsdom && node tests/studio-smoke.cjs
   Nothing here talks to Supabase or any network. */
const fs=require('fs'),path=require('path');
const {createFakeBackend}=require('./fake-supabase.js');
const Sample=require('./sample-data.js');

function loadStudio(dir,backendOpts={},{skip=/supabase-js|xlsx|cdn\.jsdelivr/}={}){
  const {JSDOM,VirtualConsole}=require('jsdom');
  const vc=new VirtualConsole();const errors=[];vc.on('jsdomError',e=>errors.push(e.message+' '+(e.detail?.stack||'')));vc.on('error',e=>errors.push(String(e)));
  const html=fs.readFileSync(path.join(dir,'admin.html'),'utf8');
  const scripts=[...html.matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"><\/script>/g)].map(m=>m[1]).filter(s=>!skip.test(s));
  const dom=new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g,''),{url:'https://studio.example.org/admin.html',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc});
  const w=dom.window;
  const backend=createFakeBackend({tables:Sample.build(backendOpts.size||'full'),rpcs:Sample.rpcs(),defaults:{question_edit_log:()=>({id:Math.floor(Math.random()*1e6),created_at:new Date().toISOString()})},...backendOpts});
  w.supabase={createClient:()=>backend.client};
  w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
  w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
  const confirms=[];w.confirm=msg=>{confirms.push(msg);return backendOpts.confirmAnswer??true};
  w.URL.createObjectURL=()=>'blob:x';w.URL.revokeObjectURL=()=>{};
  for(const s of scripts){const el=w.document.createElement('script');el.textContent=fs.readFileSync(path.join(dir,s),'utf8')+`\n//# sourceURL=${s}`;w.document.body.appendChild(el)}
  if(errors.length)throw new Error('Script errors: '+errors.join(' || '));
  return{w,dom,backend,confirms,errors,$:id=>w.document.getElementById(id)};
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function settle(backend,{quiet=60,max=4000}={}){let last=-1,stable=0;for(let t=0;t<max;t+=10){await sleep(10);if(backend.log.length===last){if((stable+=10)>=quiet)return}else{stable=0;last=backend.log.length}}}
function summarize(entries){return{requests:entries.length,bytes:entries.reduce((a,e)=>a+(e.bytes||0),0)}}

module.exports={loadStudio,settle,summarize,sleep};

if(require.main===module)(async()=>{
  const dir=path.join(__dirname,'..');
  let pass=0,fail=0;const results=[];
  const check=(name,ok,detail='')=>{ok?pass++:fail++;results.push(`${ok?'PASS':'FAIL'}  ${name}${detail?`  (${detail})`:''}`)};
  const test=async(name,fn)=>{try{await fn()}catch(e){check(name,false,e.stack.split('\n').slice(0,3).join(' | '))}};

  await test('sign-in loads once, all rows, open flags only',async()=>{
    const s=loadStudio(dir);await settle(s.backend);
    const gets=s.backend.log.filter(e=>e.table==='questions');
    check('sign-in: questions read once (2 pages, no double load)',gets.length===2,`${gets.length} requests`);
    check('sign-in: all 1,970 questions loaded past the 1,000-row cap',s.w.eval('questions.length')===1970);
    check('sign-in: only open review flags fetched',s.w.eval('reviewFlags.length')===19);
    check('dashboard: total questions metric',s.$('totalQuestionsMetric').textContent==='1533');
    check('dashboard: visitors counted without downloading rows',s.$('totalVisitorsMetric').textContent==='23'&&s.backend.log.filter(e=>e.table==='app_sessions').every(e=>e.method==='HEAD'));
    check('sign-in: no select("*") on questions',s.backend.log.filter(e=>e.table==='questions').every(e=>e.cols!=='*'));
  });
  await test('non-admin',async()=>{
    const s=loadStudio(dir,{rpcs:{...Sample.rpcs(),is_feedback_admin:()=>false}});await settle(s.backend);
    check('non-admin: clear message instead of zeros',/isn't on the Studio's admin list/.test(s.$('dashboardMessage').textContent)&&s.$('totalQuestionsMetric').textContent==='—');
  });
  await test('failed table shows an error, not 0',async()=>{
    const s=loadStudio(dir,{failNext:{questions:1}});await settle(s.backend);
    check('load error: metric shows a dash',s.$('totalQuestionsMetric').textContent==='—');
    check('load error: message names the part',/Some data could not be loaded: questions/.test(s.$('dashboardMessage').textContent));
    s.$('refreshBtn').click();await settle(s.backend);
    check('load error: Refresh recovers',s.$('totalQuestionsMetric').textContent==='1533');
  });
  await test('stale response guard',async()=>{
    const s=loadStudio(dir,{latency:5});await settle(s.backend);
    s.w.eval(`(async()=>{const first=refreshParts(['questions']);questions=[];const second=refreshParts(['questions']);await Promise.all([first,second]);window.__n=questions.length})()`);await settle(s.backend);
    check('stale guard: newest load wins',s.w.__n===1970);
  });
  await test('missing optional columns',async()=>{
    const s=loadStudio(dir,{missingCols:{questions:['explanation','translation','created_by'],feedback_events:['resolution_note','resolved_by','resolved_at'],general_feedback:['processing_status','resolution_note','resolved_by','resolved_at']},missingTables:['question_edit_log']});
    await settle(s.backend);
    check('unmigrated: questions still load',s.w.eval('questions.length')===1970);
    check('unmigrated: no error message',!/could not be loaded/.test(s.$('dashboardMessage').textContent),s.$('dashboardMessage').textContent);
    s.w.eval(`showView('feedback')`);await settle(s.backend);
    check('unmigrated: general feedback statuses read-only with a note',!s.$('generalTriageNote').classList.contains('hidden'));
    s.w.eval(`openQuestionDialog(questions[0])`);
    check('unmigrated: explanation field disabled with a note',s.$('explanationText').disabled&&!s.$('optionalFieldsNote').classList.contains('hidden'));
    const before=s.backend.log.length;
    s.$('questionText').value+=' edited';s.$('questionForm').dispatchEvent(new s.w.Event('submit',{cancelable:true}));await settle(s.backend);
    check('unmigrated: save still works',/Question saved/.test(s.$('dashboardMessage').textContent),s.$('dashboardMessage').textContent);
    const n1=s.backend.log.length;s.$('refreshBtn').click();await settle(s.backend);
    check('unmigrated: Refresh skips the missing-column check (remembered)',s.backend.log.slice(n1).filter(e=>e.table==='questions').length===2);
    void before;
  });
  await test('one edit',async()=>{
    const s=loadStudio(dir);await settle(s.backend);
    s.w.eval(`showView('questions')`);
    const n0=s.backend.log.length;
    s.$('questionsBody').querySelector('.edit-question').click();
    s.$('questionText').value='Edited sample question?';
    s.$('questionForm').dispatchEvent(new s.w.Event('submit',{cancelable:true}));await settle(s.backend);
    const after=s.backend.log.slice(n0);
    check('edit: one request',after.length===1,JSON.stringify(after));
    check('edit: change visible in memory',s.w.eval(`questions.some(q=>q.question==='Edited sample question?')`));
    check('edit: back on Question Bank with row shown',!s.$('questionsView').classList.contains('hidden')&&/Edited sample question/.test(s.$('questionsBody').textContent));
  });
  await test('unsaved-changes guard',async()=>{
    const s=loadStudio(dir,{confirmAnswer:false});await settle(s.backend);
    s.w.eval(`openQuestionDialog(questions[0])`);s.$('questionText').value='changed';
    s.w.document.querySelector('.nav-item[data-view="feedback"]').click();
    check('guard: sidebar navigation asks and stays in editor when cancelled',!s.$('editorView').classList.contains('hidden')&&s.confirms.some(m=>/Discard unsaved/.test(m)));
  });
  await test('mark reviewed',async()=>{
    const s=loadStudio(dir);await settle(s.backend);
    s.$('startReviewBtn').click();
    const id=s.$('originalQuestionId').value;const n0=s.backend.log.length;
    s.$('markReviewedBtn').click();await settle(s.backend);
    const after=s.backend.log.slice(n0);
    check('review: three small requests',after.length===3,after.map(e=>e.method+' '+e.table).join(', '));
    check('review: question now reviewed with no open flags',s.w.eval(`idx.questionById.get(${JSON.stringify(id)}).reviewed&&!idx.openFlagsById.has(${JSON.stringify(id)})`));
  });
  await test('Titus drafts',async()=>{
    const s=loadStudio(dir);await settle(s.backend);
    s.w.eval(`showView('questions')`);s.$('titusFilterBtn').click();
    const rows=s.$('questionsBody').querySelectorAll('tr');
    check('titus filter: only Titus drafts',rows.length===6&&[...rows].every(r=>/Titus/.test(r.textContent)),`${rows.length} rows`);
    const id=rows[0].querySelector('.approve-publish').dataset.id;const n0=s.backend.log.length;
    rows[0].querySelector('.approve-publish').click();await settle(s.backend);
    check('approve & publish: one request, now Published and reviewed',s.backend.log.length-n0===1&&s.w.eval(`(q=>q.status==='Published'&&q.reviewed)(idx.questionById.get(${JSON.stringify(id)}))`));
    const boxes=[...s.$('questionsBody').querySelectorAll('.draft-select')].slice(0,3);
    boxes.forEach(b=>{b.checked=true;b.dispatchEvent(new s.w.Event('change',{bubbles:true}))});
    check('bulk bar shows count',/3 drafts selected/.test(s.$('questionsBulkBar').textContent));
    const n1=s.backend.log.length;
    s.$('questionsBulkBar').querySelector('.bulk-approve').click();await settle(s.backend);
    check('bulk approve: confirmation asked, one request',s.confirms.some(m=>/Approve and publish 3 draft/.test(m))&&s.backend.log.length-n1===1);
    check('bulk approve: rows published',s.w.eval(`questions.filter(q=>q.created_by==='Titus'&&q.status==='Published').length`)===4);
    s.w.eval(`showView('priority')`);s.w.document.querySelector('.priority-tab[data-tab="titus"]').click();
    check('priority: Draft — Titus tab lists remaining Titus drafts',s.$('priorityBody').querySelectorAll('tr').length===2);
    check('ESV badge shown for incomplete questions',s.w.eval(`(()=>{showView('questions');titusOnly=false;$('questionStatusFilter').value='all';renderQuestions();return document.querySelectorAll('#questionsBody .esv-gap').length>0})()`));
  });
  await test('feedback triage and revert',async()=>{
    const s=loadStudio(dir);await settle(s.backend);
    s.w.eval(`showView('feedback')`);await settle(s.backend);
    s.w.document.querySelector('.triage-tab[data-triage="titus-resolved"]').click();await settle(s.backend);
    const body=s.$('feedbackBody');
    check('triage: Titus Resolved tab shows note and diff',/Resolution note/.test(body.textContent)&&body.querySelector('.diff-table'));
    check('triage: Needs Dan badge counts both tables',Number(s.$('needsDanBadge').textContent)>0);
    s.w.document.querySelector('.triage-tab[data-triage="new"]').click();
    check('triage: legacy "open" rows appear under New',s.w.eval(`feedback.filter(f=>f.processing_status==='open').every(f=>document.getElementById('feedbackBody').textContent.includes(f.question_id))`));
    s.w.document.querySelector('.triage-tab[data-triage="titus-resolved"]').click();await settle(s.backend);
    const btn=s.$('feedbackBody').querySelector('.revert-edit-btn');const fid=btn.dataset.feedback;
    const qid=s.w.eval(`editLog.find(r=>String(r.id)===${JSON.stringify(btn.dataset.log)}).question_id`);
    const n0=s.backend.log.length;btn.click();await settle(s.backend);
    const after=s.backend.log.slice(n0);
    check('revert: 3 requests (question, log, feedback), no reload',after.length===3,after.map(e=>e.method+' '+e.table).join(', '));
    check('revert: answer restored',s.w.eval(`!idx.questionById.get(${JSON.stringify(qid)}).answer.includes('(corrected)')`));
    check('revert: item moved to Needs Dan',s.w.eval(`feedback.find(f=>f.feedback_event_id===${JSON.stringify(fid)}).processing_status`)==='Needs_Dan');
    check('revert: logged',s.backend.tables.question_edit_log.some(r=>/\[revert:/.test(r.reason)));
  });
  await test('status check constraint',async()=>{
    const s=loadStudio(dir,{checks:{'feedback_events.processing_status':['New','Under Review','Revision Planned','Resolved','Dismissed']}});await settle(s.backend);
    s.w.eval(`showView('feedback')`);
    const sel=s.$('feedbackBody').querySelector('.status-select');const prev=sel.value;
    sel.value='Needs_Dan';sel.dispatchEvent(new s.w.Event('change',{bubbles:true}));await settle(s.backend);
    check('constraint: clear message and select restored',/apply the proposed triage migration/.test(s.$('dashboardMessage').textContent)&&sel.value===prev);
  });
  await test('submission approval',async()=>{
    const s=loadStudio(dir);await settle(s.backend);
    s.w.eval(`openSubmissionDialog('sub-0')`);
    s.backend.setFail('question_submissions',2); // the re-check passes? no: first call fails
    s.$('approveSubmissionBtn').click();await settle(s.backend);
    check('approval: stops if the status check fails, nothing created',/Could not check the submission first/.test(s.$('submissionDialogMessage').textContent)&&!s.w.eval(`questions.some(q=>(q.internal_notes||'').startsWith('Created from public submission sub-0.'))`));
    s.backend.setFail('question_submissions',0);
    // status update fails after the Draft is created
    const realFrom=s.backend.client.from;let calls=0;
    s.backend.client.from=t=>{const q=realFrom(t);if(t==='question_submissions'){const u=q.update.bind(q);q.update=v=>{calls++;if(calls===1)s.backend.setFail('question_submissions',1);return u(v)}}return q};
    s.$('approveSubmissionBtn').click();await settle(s.backend);
    check('approval: partial failure reported clearly',/was created, but the submission could not be marked Approved/.test(s.$('submissionDialogMessage').textContent),s.$('submissionDialogMessage').textContent);
    const drafts=()=>s.w.eval(`questions.filter(q=>(q.internal_notes||'').startsWith('Created from public submission sub-0.')).length`);
    check('approval: exactly one Draft',drafts()===1);
    s.$('approveSubmissionBtn').click();await settle(s.backend);
    check('approval retry: no second Draft, submission Approved',drafts()===1&&s.w.eval(`questionSubmissions.find(x=>x.submission_id==='sub-0').status`)==='Approved');
    s.backend.client.from=realFrom;
    s.backend.tables.question_submissions.find(x=>x.submission_id==='sub-1').status='Declined';
    s.w.eval(`openSubmissionDialog('sub-1')`);s.$('approveSubmissionBtn').click();await settle(s.backend);
    check('approval: refuses when status changed elsewhere',/is now Declined/.test(s.$('submissionDialogMessage').textContent));
    check('approval never publishes',s.w.eval(`questions.filter(q=>(q.internal_notes||'').startsWith('Created from public submission')).every(q=>q.status==='Draft')`));
  });
  await test('import',async()=>{
    const s=loadStudio(dir);await settle(s.backend);
    const rows=[{id:'BTQ-00001',question:'Q1?',answer:'A1',category:'Gospels',difficulty:'Easy'},...Array.from({length:450},(_,i)=>({id:`NEW-${i}`,question:`New ${i}?`,answer:`A${i}`,category:'People',difficulty:'Medium',reference:'John 1:1'}))];
    s.w.eval(`displayImportResults(validateImport(${JSON.stringify(rows)}))`);
    const realFrom=s.backend.client.from;let ups=0;
    s.backend.client.from=t=>{const q=realFrom(t);if(t==='questions'){const u=q.upsert.bind(q);q.upsert=(v,o)=>{ups++;if(ups===2)s.backend.setFail('questions',1);return u(v,o)}}return q};
    const passageBefore=s.w.eval(`idx.questionById.get('BTQ-00001').passage_text`);
    s.$('commitImportBtn').click();await settle(s.backend);
    s.backend.client.from=realFrom;
    check('import: warning before writing',s.confirms.some(m=>/existing question .*overwritten/.test(m)&&/Left unchanged on existing questions/.test(m)));
    check('import: failed chunk reported with saved rows',/Saved: chunk 1 \(rows 2–201\)\. Failed: chunk 2 \(rows 202–401\)/.test(s.$('importMessage').textContent),s.$('importMessage').textContent);
    check('import: missing passage column leaves existing passage alone',s.w.eval(`idx.questionById.get('BTQ-00001').passage_text`)===passageBefore);
    check('import: Excel reader not loaded until needed',!s.w.XLSX);
  });
  await test('mobile drawer and escaping',async()=>{
    const s=loadStudio(dir);s.backend.tables.questions[0].question='<img src=x onerror=alert(1)>';await settle(s.backend);
    s.w.eval(`showView('questions')`);
    check('escaping: question text is not turned into HTML',!s.$('questionsBody').querySelector('img'));
    s.$('menuBtn').click();check('drawer: menu opens the sidebar',s.w.document.querySelector('.sidebar').classList.contains('open'));
    s.w.document.querySelector('.nav-item[data-view="priority"]').click();check('drawer: picking a view closes it',!s.w.document.querySelector('.sidebar').classList.contains('open'));
  });

  console.log(results.join('\n'));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})();
