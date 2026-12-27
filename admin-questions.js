let reviewHistory=[];
let editorMode='normal';
let editorReturnView='questions';
let editorSnapshot=null;
const PAGE_SIZE=100;
let questionsShown=PAGE_SIZE;
let titusOnly=false;
const selectedDrafts={questions:new Set(),priority:new Set()};

function reviewQueue(excludeId=''){return L.reviewQueue(questions,idx,excludeId)}
function reviewLabel(q){
  if(q.status!=='Published')return'<span class="review-status">—</span>';
  return q.reviewed?'<span class="review-status reviewed">Reviewed</span>':'<span class="review-status unreviewed">Needs Review</span>';
}
/* Small tags under a question: Titus authorship and ESV completeness. */
function questionTags(q){
  const gaps=L.esvGaps(q);
  const tags=[L.isTitusDraft(q)?'<span class="tag titus-tag">Titus</span>':'',gaps.length?`<span class="tag esv-gap" title="Missing ${esc(gaps.join(' and '))}">${esc(L.esvBadgeText(gaps))}</span>`:''].join('');
  return tags?`<div class="tags row-tags">${tags}</div>`:'';
}
function draftCheckbox(view,q){return q.status==='Draft'?`<input type="checkbox" class="draft-select" data-view="${view}" data-id="${esc(q.id)}" aria-label="Select ${esc(q.id)}"${selectedDrafts[view].has(q.id)?' checked':''}>`:''}
function approveButton(q){return q.status==='Draft'?`<button type="button" class="approve-publish" data-id="${esc(q.id)}">Approve &amp; Publish</button>`:''}
function filteredQuestions(){
  const f={text:$('questionSearch').value.trim().toLowerCase(),cat:$('questionCategoryFilter').value,status:$('questionStatusFilter').value,review:$('questionReviewFilter').value,titusOnly};
  return questions.filter(q=>L.questionMatches(q,f));
}
function renderQuestions(){
  $('titusFilterBtn').classList.toggle('active',titusOnly);$('titusFilterBtn').setAttribute('aria-pressed',String(titusOnly));
  if(failed.has('questions')){$('questionsBody').innerHTML='<tr><td colspan="9" class="empty load-error">Questions could not be loaded. Press Refresh to try again.</td></tr>';$('questionsMore').innerHTML='';return}
  const rows=filteredQuestions();
  const page=rows.slice(0,questionsShown);
  $('questionsBody').innerHTML=page.length?page.map(q=>`<tr><td class="select-col">${draftCheckbox('questions',q)}</td><td><strong>${esc(q.id)}</strong></td><td class="question-cell"><strong>${esc(q.question)}</strong><br><small>${esc(q.answer)}</small>${questionTags(q)}</td><td>${esc(q.category)}</td><td>${esc(q.difficulty)}</td><td><span class="status status-${esc(q.status)}">${esc(q.status)}</span></td><td>${reviewLabel(q)}</td><td>${esc(fmtDate(q.updated_at))}</td><td><div class="row-actions"><button class="secondary edit-question" data-id="${esc(q.id)}">Edit</button>${approveButton(q)}</div></td></tr>`).join(''):'<tr><td colspan="9" class="empty">No questions match these filters.</td></tr>';
  $('questionsMore').innerHTML=rows.length>page.length?`<span>Showing ${page.length} of ${rows.length}</span><button type="button" class="secondary" id="questionsMoreBtn">Show ${Math.min(PAGE_SIZE,rows.length-page.length)} more</button>`:rows.length>PAGE_SIZE?`<span>Showing all ${rows.length}</span>`:'';
  if($('questionsMoreBtn'))$('questionsMoreBtn').onclick=()=>{questionsShown+=PAGE_SIZE;renderQuestions()};
  renderBulkBar('questions');
}
/* One click handler per table instead of one per button (works for every page of rows). */
function wireQuestionTable(body,view){
  body.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.classList.contains('edit-question'))openQuestionDialog(idx.questionById.get(b.dataset.id),'normal');
    else if(b.classList.contains('approve-publish'))approveAndPublish([b.dataset.id],{single:true});
  });
  body.addEventListener('change',e=>{
    const c=e.target.closest('.draft-select');if(!c)return;
    if(c.checked)selectedDrafts[view].add(c.dataset.id);else selectedDrafts[view].delete(c.dataset.id);
    renderBulkBar(view);
  });
}
function renderBulkBar(view){
  const bar=$(view==='questions'?'questionsBulkBar':'priorityBulkBar');
  const set=selectedDrafts[view];
  for(const id of [...set]){const q=idx.questionById.get(id);if(!q||q.status!=='Draft')set.delete(id)}
  bar.classList.toggle('hidden',!set.size);
  bar.innerHTML=set.size?`<span>${set.size} draft${set.size===1?'':'s'} selected</span><button type="button" class="bulk-approve" data-view="${view}">Approve &amp; Publish Selected</button><button type="button" class="secondary bulk-clear" data-view="${view}">Clear Selection</button>`:'';
}
function wireBulkBar(view){
  $(view==='questions'?'questionsBulkBar':'priorityBulkBar').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.classList.contains('bulk-clear')){selectedDrafts[view].clear();dirty.add(view);renderView(view);renderBulkBar(view)}
    if(b.classList.contains('bulk-approve'))approveAndPublish([...selectedDrafts[view]],{view});
  });
}
/* Publishes Drafts in one request (100 at a time). Only rows still in Draft are changed, then patched in memory: no full reload. */
async function approveAndPublish(ids,{single=false,view=null}={}){
  ids=ids.filter(id=>idx.questionById.get(id)?.status==='Draft');
  if(!ids.length){setMessage('Nothing to publish: the selected questions are no longer Drafts.');return}
  const incomplete=ids.filter(id=>L.esvGaps(idx.questionById.get(id)).length);
  const gapLine=incomplete.length?`\n\n${incomplete.length} of ${single?'it':'these'} ${incomplete.length===1?'is':'are'} missing a Scripture reference or passage text: ${incomplete.slice(0,8).join(', ')}${incomplete.length>8?'…':''}`:'';
  if(!single||incomplete.length){
    const what=single?`Publish ${ids[0]} to the live app?`:`Approve and publish ${ids.length} draft question${ids.length===1?'':'s'} to the live app?\n\n${ids.slice(0,10).join(', ')}${ids.length>10?` and ${ids.length-10} more`:''}`;
    if(!window.confirm(`${what}${gapLine}\n\nThey become Published and Reviewed.`))return;
  }
  setMessage(`Publishing ${ids.length} question${ids.length===1?'':'s'}…`);
  const now=new Date().toISOString();const done=[];let errorMsg='';
  for(const part of L.chunk(ids,100)){
    const {data,error}=await db.from('questions').update({status:'Published',reviewed:true,reviewed_at:now,updated_at:now}).in('id',part).eq('status','Draft').select(columnsFor('questions').join(','));
    if(error){errorMsg=error.message;break}
    upsertLocal(questions,data||[],'id');done.push(...(data||[]).map(r=>r.id));
  }
  done.forEach(id=>{selectedDrafts.questions.delete(id);selectedDrafts.priority.delete(id)});
  dataChanged();
  const skipped=ids.length-done.length;
  if(errorMsg)setMessage(`Published ${done.length} of ${ids.length}. The rest were not changed: ${errorMsg}`,true);
  else setMessage(`Published ${done.length} question${done.length===1?'':'s'}${skipped?`; ${skipped} had already changed and ${skipped===1?'was':'were'} left alone`:''}.`);
}

/* ---------- Editor ---------- */
function currentEditorValues(){
  return{
    id:$('questionId').value,category:$('questionCategory').value,difficulty:$('questionDifficulty').value,status:$('questionStatus').value,
    question:$('questionText').value,answer:$('answerText').value,reference:$('referenceText').value,tags:$('tagsText').value,
    passage_text:$('passageText').value,explanation:$('explanationText').value,translation:$('translationText').value,internal_notes:$('internalNotes').value
  };
}
function hasUnsavedChanges(){return editorSnapshot!==null&&JSON.stringify(currentEditorValues())!==JSON.stringify(editorSnapshot)}
function attemptCloseDialog(){
  if(hasUnsavedChanges()&&!window.confirm('Discard unsaved changes to this question?'))return;
  editorSnapshot=currentEditorValues();
  priorityQueueContext=false;
  showView(editorReturnView);
}
const refreshLivePreview=debounce(()=>{$('previewFrame').srcdoc=buildPreviewHtml(null)},150);
function renderEditorStats(q){
  const qFeedback=idx.feedbackById.get(q.id)||[];
  const qLearning=idx.learningById.get(q.id)||[];
  const knew=qLearning.filter(r=>r.response==='Knew It').length;
  $('editorStatsGrid').innerHTML=`
    <div><strong>${shown('views',idx.viewCountById.get(q.id)||0)}</strong><span>Times Shown</span></div>
    <div><strong>${esc(q.good_question_count||0)}</strong><span>Good Question</span></div>
    <div><strong>${shown('feedback',qFeedback.filter(f=>f.vote===-1).length)}</strong><span>Needs Attention</span></div>
    <div><strong>${shown('learning',knew)}</strong><span>I Knew This</span></div>
    <div><strong>${shown('learning',qLearning.length-knew)}</strong><span>Still Learning</span></div>`;
}
function renderEditorFeedbackHistory(q){
  const items=[...(idx.feedbackById.get(q.id)||[])].sort((a,b)=>new Date(b.submitted_at)-new Date(a.submitted_at));
  $('editorFeedbackHistory').innerHTML=items.length?items.map(f=>{
    const unresolved=L.isOpenFeedback(f.processing_status);
    const tags=(f.issue_tags||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join('');
    return `<div class="feedback-history-item${unresolved?' unresolved':''}">
      <div class="feedback-history-head"><span class="vote ${f.vote===1?'vote-positive':'vote-negative'}">${f.vote===1?'Positive':'Attention'}</span><small>${esc(fmtDate(f.submitted_at))}</small></div>
      ${tags?`<div class="tags">${tags}</div>`:''}
      ${f.comment?`<p class="feedback-history-comment">${esc(f.comment)}</p>`:''}
      <div class="feedback-history-foot"><span class="review-status">${esc(L.statusLabel(f.processing_status))}</span>${unresolved?`<button type="button" class="secondary resolve-feedback-btn" data-id="${esc(f.feedback_event_id)}">Resolve</button>`:''}</div>
    </div>`;
  }).join(''):'<div class="empty">No feedback yet for this question.</div>';
  document.querySelectorAll('.resolve-feedback-btn').forEach(b=>b.onclick=()=>resolveFeedbackFromEditor(b.dataset.id,q));
}
async function resolveFeedbackFromEditor(id,q){
  const {error}=await db.from('feedback_events').update({processing_status:'Resolved'}).eq('feedback_event_id',id);
  if(error){setMessage(`Feedback could not be resolved: ${error.message}`,true);return}
  const row=feedback.find(f=>f.feedback_event_id===id);
  if(row)row.processing_status='Resolved';
  dataChanged();
  renderEditorFeedbackHistory(idx.questionById.get(q.id)||q);
}
function renderReviewStatus(q){
  if(q.status!=='Published'){$('editorReviewStatus').innerHTML='<p class="muted">Review status applies to Published questions.</p>';return}
  const open=openFlagsFor(q.id);
  const needsReview=!q.reviewed||open.length>0;
  const flagsHtml=open.length?`<ul class="review-flags-list">${open.map(f=>`<li>${esc(flagTypeLabel(f.flag_type))} · ${esc(fmtDate(f.created_at))}</li>`).join('')}</ul>`:'<p>Not yet reviewed under the new review system.</p>';
  $('editorReviewStatus').innerHTML=needsReview
    ?`<div class="review-status-banner needs-review"><strong>Needs Review</strong>${flagsHtml}<button type="button" id="markReviewedBtn" class="secondary">Mark Reviewed</button></div>`
    :`<div class="review-status-banner reviewed"><strong>Reviewed</strong><p>${q.reviewed_at?`Reviewed ${esc(fmtDate(q.reviewed_at))}.`:''}</p></div>`;
  if($('markReviewedBtn'))$('markReviewedBtn').onclick=()=>markQuestionReviewed(q);
}
/* The RPC decides what "reviewed" means (it may also close flags), so re-read just this question and its flags afterwards. */
async function markQuestionReviewed(q){
  $('markReviewedBtn').disabled=true;
  const {error}=await db.rpc('mark_question_reviewed',{p_question_id:q.id});
  if(error){setMessage(`Could not mark reviewed: ${error.message}`,true);$('markReviewedBtn').disabled=false;return}
  await Promise.all([refetchQuestions([q.id]),refetchOpenFlags([q.id])]);
  dataChanged();
  if(editorMode==='priority'){setMessage(`${q.id} marked reviewed.`);advancePriorityQueue();return}
  const fresh=idx.questionById.get(q.id)||q;
  renderReviewStatus(fresh);
  updateEditorQueueText(fresh);
  setMessage(`${q.id} marked reviewed.`);
}
function updateEditorQueueText(q){
  if(editorMode==='review'){
    const queue=reviewQueue(q?.id||'');
    $('editorQueueText').textContent=`Review queue: ${queue.length+(q?1:0)} remaining. Flagged questions are shown first.`;
  }else if(editorMode==='priority'){
    const remaining=priorityQueueList.filter(i=>i.score>0).length;
    $('editorQueueText').textContent=`Priority queue: ${remaining} item${remaining===1?'':'s'} remaining.`;
  }else{
    $('editorQueueText').textContent=q?.created_by?`Created by ${q.created_by}.`:'';
  }
  $('previousQuestionBtn').disabled=!reviewHistory.length;
}
function setOptionalEditorFields(){
  const missing=['explanation','translation'].filter(c=>!hasColumn('questions',c));
  $('explanationText').disabled=missing.includes('explanation');
  $('translationText').disabled=missing.includes('translation');
  $('optionalFieldsNote').classList.toggle('hidden',!missing.length);
}
function openQuestionDialog(q=null,mode='normal',returnView='questions'){
  if(!leaveEditorOk())return;
  editorMode=mode;
  editorReturnView=returnView;
  $('questionForm').reset();
  $('originalQuestionId').value=q?.id||'';
  $('dialogTitle').textContent=q?'Edit Question':'Add Question';
  $('questionId').value=q?.id||'';
  $('questionId').readOnly=Boolean(q);
  $('questionCategory').value=q?.category||Object.keys(categoryBanners)[0];
  $('questionDifficulty').value=q?.difficulty||'Medium';
  $('questionStatus').value=q?.status||'Draft';
  $('questionText').value=q?.question||'';
  $('answerText').value=q?.answer||'';
  $('referenceText').value=q?.reference||'';
  $('tagsText').value=(q?.tags||[]).join(', ');
  $('passageText').value=q?.passage_text||'';
  $('explanationText').value=q?.explanation||'';
  $('translationText').value=q?.translation||'';
  $('internalNotes').value=q?.internal_notes||'';
  setOptionalEditorFields();
  $('deleteQuestionBtn').classList.toggle('hidden',!q);
  $('deleteQuestionBtn').disabled=false;
  updateEditorQueueText(q);
  $('saveNextBtn').classList.toggle('hidden',mode!=='review');
  editorSnapshot=currentEditorValues();
  if(q){renderEditorStats(q);renderEditorFeedbackHistory(q);renderReviewStatus(q)}
  else{$('editorStatsGrid').innerHTML='<div class="empty">Stats appear once this question is saved.</div>';$('editorFeedbackHistory').innerHTML='<div class="empty">No feedback yet.</div>';$('editorReviewStatus').innerHTML='<p class="muted">Review status applies once this question is saved and Published.</p>'}
  $('previewFrame').srcdoc=buildPreviewHtml(null);
  openEditorView();
}
function buildPreviewHtml(q){
  const v=(field,el)=>q?(q[field]??''):($(el)?.value??'');
  const category=esc(v('category','questionCategory'));
  const difficulty=esc(v('difficulty','questionDifficulty'));
  const question=esc(String(v('question','questionText')).trim())||'(No question text yet)';
  const answer=esc(String(v('answer','answerText')).trim())||'(No answer text yet)';
  const reference=esc(String(v('reference','referenceText')).trim())||'No reference provided';
  const passage=String(v('passage_text','passageText')).trim();
  const translation=String(v('translation','translationText')).trim()||'ESV';
  const explanation=String(v('explanation','explanationText')).trim();
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="learning.css">
<style>body{padding:10px}.pv-passage{margin:.4em 0 0;font-style:italic}.pv-explain{margin:.4em 0 0;font-size:.92em}</style>
</head><body>
<main class="shell">
<section id="question" class="card">
  <div class="meta"><span>${category}</span><span>${difficulty}</span></div>
  <div class="screen-kicker">✦ QUESTION ✦</div>
  <div class="question-frame"><p class="question">${question}</p></div>
  <div class="actions"><button type="button" id="revealBtn">📖 Reveal Answer</button></div>
</section>
<section id="answer" class="card hidden">
  <div class="meta"><span>${category}</span><span>${difficulty}</span></div>
  <div class="screen-kicker">✦ ANSWER ✦</div>
  <p class="answer-question">${question}</p>
  <div class="answer-panel"><p class="answer">${answer}</p></div>
  <div class="scripture-panel"><span>Scripture Reference</span><p>${reference}</p>${passage?`<p class="pv-passage">“${esc(passage)}” (${esc(translation)})</p>`:''}${explanation?`<p class="pv-explain">${esc(explanation)}</p>`:''}</div>
  <div class="actions"><button type="button" id="backBtn" class="secondary">← Back to Question</button></div>
</section>
</main>
<script>
document.getElementById('revealBtn').onclick=()=>{document.getElementById('question').classList.add('hidden');document.getElementById('answer').classList.remove('hidden')};
document.getElementById('backBtn').onclick=()=>{document.getElementById('answer').classList.add('hidden');document.getElementById('question').classList.remove('hidden')};
</script>
</body></html>`;
}
function startReview(){
  const queue=reviewQueue();
  if(!queue.length){setMessage('Every question is reviewed and no questions are flagged for more work.');return}
  if(!showView('questions'))return;
  reviewHistory=[];
  openQuestionDialog(queue[0],'review');
}
function openPreviousReview(){
  const id=reviewHistory.pop();
  const q=idx.questionById.get(id);
  if(q)openQuestionDialog(q,'review');
}
let saving=false;
async function persistQuestion(nextAfterSave=false){
  if(saving)return false;
  const original=$('originalQuestionId').value.trim();
  const id=$('questionId').value.trim();
  const existing=idx.questionById.get(original);
  const payload={
    id,
    category:$('questionCategory').value,
    difficulty:$('questionDifficulty').value,
    status:$('questionStatus').value,
    question:$('questionText').value.trim(),
    answer:$('answerText').value.trim(),
    reference:$('referenceText').value.trim()||null,
    tags:$('tagsText').value.split(',').map(t=>t.trim()).filter(Boolean),
    passage_text:$('passageText').value.trim()||null,
    internal_notes:$('internalNotes').value.trim()||null,
    edit_count:(existing?.edit_count||0)+1,
    updated_at:new Date().toISOString()
  };
  if(hasColumn('questions','explanation'))payload.explanation=$('explanationText').value.trim()||null;
  if(hasColumn('questions','translation'))payload.translation=$('translationText').value.trim()||null;
  if(!id||!payload.question||!payload.answer){setMessage('Question ID, question, and answer are required.',true);return false}
  if(!original&&idx.questionById.has(id)){setMessage(`Question ID ${id} already exists. Choose another ID.`,true);return false}
  saving=true;$('saveQuestionBtn').disabled=$('saveNextBtn').disabled=true;
  setMessage('Saving question…');
  const cols=columnsFor('questions').join(',');
  const {data,error}=original
    ?await db.from('questions').update(payload).eq('id',original).select(cols).maybeSingle()
    :await db.from('questions').insert(payload).select(cols).maybeSingle();
  saving=false;$('saveQuestionBtn').disabled=$('saveNextBtn').disabled=false;
  if(error){setMessage(`Question could not be saved: ${error.message}`,true);return false}
  if(!data){setMessage(`Nothing was saved: question ${original||id} was not found, or this account is not allowed to change it. Press Refresh and try again.`,true);return false}
  upsertLocal(questions,[data],'id');
  dataChanged();
  editorSnapshot=currentEditorValues();
  const priorId=original||id;
  if(editorMode==='priority'){setMessage('Question saved.');advancePriorityQueue();return true}
  if(nextAfterSave){
    reviewHistory.push(priorId);
    const next=reviewQueue(priorId)[0];
    if(next){openQuestionDialog(next,'review');setMessage('Question saved. Next review question opened.')}
    else{setMessage('Review queue complete. Every question is reviewed and no questions are flagged for more work.');showView('questions')}
  }else{setMessage('Question saved.');showView(editorReturnView)}
  return true;
}
async function removeQuestion(){
  const id=$('originalQuestionId').value.trim();
  if(!id)return;
  const q=idx.questionById.get(id);
  const label=q?.question?`\n\n${q.question}`:'';
  if(!window.confirm(`Remove question ${id}?${label}\n\nThis takes it off the live app and out of Studio queues. The record itself is kept, not deleted.`))return;
  $('deleteQuestionBtn').disabled=true;
  setMessage(`Removing ${id}…`);
  const {data,error}=await db.from('questions').update({status:'Removed',updated_at:new Date().toISOString()}).eq('id',id).select(columnsFor('questions').join(',')).maybeSingle();
  if(error||!data){
    $('deleteQuestionBtn').disabled=false;
    setMessage(error?`Question could not be removed: ${error.message}`:`Question ${id} could not be removed: it was not found, or this account is not allowed to change it.`,true);
    return;
  }
  upsertLocal(questions,[data],'id');
  reviewHistory=reviewHistory.filter(historyId=>historyId!==id);
  dataChanged();
  editorSnapshot=currentEditorValues();
  setMessage(`Question ${id} was removed.`);
  if(editorMode==='priority'){advancePriorityQueue()}else{showView('questions')}
}
async function saveQuestion(e){e.preventDefault();await persistQuestion(false)}

[$('navAddQuestion'),$('overviewAddBtn'),$('quickAdd'),$('addQuestionBtn')].forEach(b=>b.onclick=()=>openQuestionDialog());
[$('navReview'),$('startReviewBtn'),$('quickReview'),$('questionsReviewBtn')].forEach(b=>b.onclick=startReview);
$('cancelDialog').onclick=attemptCloseDialog;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&editorOpen()&&!document.querySelector('dialog[open]'))attemptCloseDialog()});
['questionCategory','questionDifficulty','questionText','answerText','referenceText','passageText','translationText','explanationText'].forEach(id=>{$(id).addEventListener('input',refreshLivePreview);$(id).addEventListener('change',refreshLivePreview)});
$('questionForm').onsubmit=saveQuestion;
$('saveNextBtn').onclick=()=>persistQuestion(true);
$('previousQuestionBtn').onclick=openPreviousReview;
$('deleteQuestionBtn').onclick=removeQuestion;
const rerenderQuestions=()=>{questionsShown=PAGE_SIZE;renderQuestions()};
$('questionSearch').oninput=debounce(rerenderQuestions,200);
[$('questionCategoryFilter'),$('questionStatusFilter'),$('questionReviewFilter')].forEach(el=>el.onchange=rerenderQuestions);
$('titusFilterBtn').onclick=()=>{titusOnly=!titusOnly;rerenderQuestions()};
wireQuestionTable($('questionsBody'),'questions');
wireBulkBar('questions');
