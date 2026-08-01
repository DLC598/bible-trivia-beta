let reviewHistory=[];
let editorMode='normal';
let editorReturnView='questions';
let editorSnapshot=null;

function reviewQueue(excludeId=''){
  const openIds=new Set(reviewFlags.filter(f=>!f.resolved_at).map(f=>f.question_id));
  const candidates=questions.filter(q=>q.id!==excludeId&&q.status==='Published'&&(!q.reviewed||openIds.has(q.id)));
  const flagged=candidates.filter(q=>openIds.has(q.id)).sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  const flaggedIds=new Set(flagged.map(q=>q.id));
  const baseline=candidates.filter(q=>!flaggedIds.has(q.id)).sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  return [...flagged,...baseline];
}
function reviewLabel(q){
  if(q.status!=='Published')return'<span class="review-status">—</span>';
  return q.reviewed?'<span class="review-status reviewed">Reviewed</span>':'<span class="review-status unreviewed">Needs Review</span>';
}
function filteredQuestions(){
  const text=$('questionSearch').value.trim().toLowerCase();
  const cat=$('questionCategoryFilter').value;
  const status=$('questionStatusFilter').value;
  const review=$('questionReviewFilter').value;
  return questions.filter(q=>{
    const hay=[q.id,q.question,q.answer,q.reference,q.category,q.difficulty,q.passage_text,q.internal_notes].join(' ').toLowerCase();
    const reviewMatch=review==='all'||(review==='reviewed'&&q.reviewed)||(review==='unreviewed'&&!q.reviewed);
    const statusMatch=status==='all'?q.status!=='Removed':q.status===status;
    return(!text||hay.includes(text))&&(cat==='all'||q.category===cat)&&statusMatch&&reviewMatch;
  });
}
function renderQuestions(){
  const rows=filteredQuestions();
  $('questionsBody').innerHTML=rows.length?rows.map(q=>`<tr><td><strong>${esc(q.id)}</strong></td><td class="question-cell"><strong>${esc(q.question)}</strong><br><small>${esc(q.answer)}</small></td><td>${esc(q.category)}</td><td>${esc(q.difficulty)}</td><td><span class="status status-${esc(q.status)}">${esc(q.status)}</span></td><td>${reviewLabel(q)}</td><td>${esc(fmtDate(q.updated_at))}</td><td><div class="row-actions"><button class="secondary edit-question" data-id="${esc(q.id)}">Edit</button></div></td></tr>`).join(''):'<tr><td colspan="8" class="empty">No questions match these filters.</td></tr>';
  document.querySelectorAll('.edit-question').forEach(b=>b.onclick=()=>openQuestionDialog(questions.find(q=>q.id===b.dataset.id),'normal'));
}
function currentEditorValues(){
  return{
    id:$('questionId').value,
    category:$('questionCategory').value,
    difficulty:$('questionDifficulty').value,
    status:$('questionStatus').value,
    question:$('questionText').value,
    answer:$('answerText').value,
    reference:$('referenceText').value,
    tags:$('tagsText').value,
    passage_text:$('passageText').value,
    internal_notes:$('internalNotes').value
  };
}
function hasUnsavedChanges(){
  return JSON.stringify(currentEditorValues())!==JSON.stringify(editorSnapshot);
}
function attemptCloseDialog(){
  if(hasUnsavedChanges()&&!window.confirm('Discard unsaved changes to this question?'))return;
  priorityQueueContext=false;
  showView(editorReturnView);
}
function refreshLivePreview(){$('previewFrame').srcdoc=buildPreviewHtml(null);}
function renderEditorStats(q){
  const views=questionViews.filter(v=>v.question_id===q.id).length;
  const qFeedback=feedback.filter(f=>f.question_id===q.id);
  const needsAttention=qFeedback.filter(f=>f.vote===-1).length;
  const qLearning=learningResponses.filter(r=>r.question_id===q.id);
  const knew=qLearning.filter(r=>r.response==='Knew It').length;
  const stillLearning=qLearning.length-knew;
  $('editorStatsGrid').innerHTML=`
    <div><strong>${views}</strong><span>Times Shown</span></div>
    <div><strong>${q.good_question_count||0}</strong><span>Good Question</span></div>
    <div><strong>${needsAttention}</strong><span>Needs Attention</span></div>
    <div><strong>${knew}</strong><span>I Knew This</span></div>
    <div><strong>${stillLearning}</strong><span>Still Learning</span></div>`;
}
function renderEditorFeedbackHistory(q){
  const items=feedback.filter(f=>f.question_id===q.id).sort((a,b)=>new Date(b.submitted_at)-new Date(a.submitted_at));
  $('editorFeedbackHistory').innerHTML=items.length?items.map(f=>{
    const unresolved=f.processing_status!=='Resolved'&&f.processing_status!=='Dismissed';
    const tags=(f.issue_tags||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join('');
    return `<div class="feedback-history-item${unresolved?' unresolved':''}">
      <div class="feedback-history-head"><span class="vote ${f.vote===1?'vote-positive':'vote-negative'}">${f.vote===1?'Positive':'Attention'}</span><small>${esc(fmtDate(f.submitted_at))}</small></div>
      ${tags?`<div class="tags">${tags}</div>`:''}
      ${f.comment?`<p class="feedback-history-comment">${esc(f.comment)}</p>`:''}
      <div class="feedback-history-foot"><span class="review-status">${esc(f.processing_status)}</span>${unresolved?`<button type="button" class="secondary resolve-feedback-btn" data-id="${f.feedback_event_id}">Resolve</button>`:''}</div>
    </div>`;
  }).join(''):'<div class="empty">No feedback yet for this question.</div>';
  document.querySelectorAll('.resolve-feedback-btn').forEach(b=>b.onclick=()=>resolveFeedbackFromEditor(b.dataset.id,q));
}
async function resolveFeedbackFromEditor(id,q){
  const {error}=await db.from('feedback_events').update({processing_status:'Resolved'}).eq('feedback_event_id',id);
  if(error){setMessage(`Feedback could not be resolved: ${error.message}`);return;}
  const row=feedback.find(f=>f.feedback_event_id===id);
  if(row)row.processing_status='Resolved';
  renderEditorFeedbackHistory(q);
  renderFeedback();renderFeedbackInsights();renderOverview();
}
function renderReviewStatus(q){
  if(q.status!=='Published'){
    $('editorReviewStatus').innerHTML='<p class="muted">Review status applies to Published questions.</p>';
    return;
  }
  const open=openFlagsFor(q.id);
  const needsReview=!q.reviewed||open.length>0;
  const flagsHtml=open.length?`<ul class="review-flags-list">${open.map(f=>`<li>${esc(flagTypeLabel(f.flag_type))} · ${esc(fmtDate(f.created_at))}</li>`).join('')}</ul>`:'<p>Not yet reviewed under the new review system.</p>';
  $('editorReviewStatus').innerHTML=needsReview
    ?`<div class="review-status-banner needs-review"><strong>Needs Review</strong>${flagsHtml}<button type="button" id="markReviewedBtn" class="secondary">Mark Reviewed</button></div>`
    :`<div class="review-status-banner reviewed"><strong>Reviewed</strong><p>${q.reviewed_at?`Reviewed ${esc(fmtDate(q.reviewed_at))}.`:''}</p></div>`;
  if($('markReviewedBtn'))$('markReviewedBtn').onclick=()=>markQuestionReviewed(q);
}
async function markQuestionReviewed(q){
  $('markReviewedBtn').disabled=true;
  const {error}=await db.rpc('mark_question_reviewed',{p_question_id:q.id});
  if(error){setMessage(`Could not mark reviewed: ${error.message}`);$('markReviewedBtn').disabled=false;return;}
  await loadData();
  if(editorMode==='priority'){
    setMessage(`${q.id} marked reviewed.`);
    advancePriorityQueue();
    return;
  }
  const fresh=questions.find(x=>x.id===q.id)||q;
  renderReviewStatus(fresh);
  updateEditorQueueText(fresh);
  setMessage(`${q.id} marked reviewed.`);
}
function updateEditorQueueText(q){
  if(editorMode==='review'){
    const queue=reviewQueue(q?.id||'');
    $('editorQueueText').textContent=`Review queue: ${queue.length+(q?1:0)} remaining. Flagged questions are shown first.`;
  }else if(editorMode==='priority'){
    const remaining=sortedPriorityItems().filter(i=>i.score>0).length;
    $('editorQueueText').textContent=`Priority queue: ${remaining} item${remaining===1?'':'s'} remaining.`;
  }else{
    $('editorQueueText').textContent='';
  }
  $('previousQuestionBtn').disabled=!reviewHistory.length;
}
function openQuestionDialog(q=null,mode='normal',returnView='questions'){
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
  $('internalNotes').value=q?.internal_notes||'';
  $('deleteQuestionBtn').classList.toggle('hidden',!q);
  updateEditorQueueText(q);
  $('saveNextBtn').classList.toggle('hidden',mode!=='review');
  editorSnapshot=currentEditorValues();
  if(q){renderEditorStats(q);renderEditorFeedbackHistory(q);renderReviewStatus(q);}
  else{$('editorStatsGrid').innerHTML='<div class="empty">Stats appear once this question is saved.</div>';$('editorFeedbackHistory').innerHTML='<div class="empty">No feedback yet.</div>';$('editorReviewStatus').innerHTML='<p class="muted">Review status applies once this question is saved and Published.</p>';}
  refreshLivePreview();
  openEditorView();
}
function buildPreviewHtml(q){
  const category=esc((q?q.category:$('questionCategory').value)||'');
  const difficulty=esc((q?q.difficulty:$('questionDifficulty').value)||'');
  const question=esc((q?q.question:$('questionText').value).trim())||'(No question text yet)';
  const answer=esc((q?q.answer:$('answerText').value).trim())||'(No answer text yet)';
  const reference=esc((q?q.reference:$('referenceText').value||'').trim())||'No reference provided';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="learning.css">
<style>body{padding:10px}</style>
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
  <div class="scripture-panel"><span>Scripture Reference</span><p>${reference}</p></div>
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
  if(!queue.length){setMessage('Every question is reviewed and no questions are flagged for more work.');return;}
  reviewHistory=[];
  showView('questions');
  openQuestionDialog(queue[0],'review');
}
function openPreviousReview(){
  const id=reviewHistory.pop();
  const q=questions.find(x=>x.id===id);
  if(q)openQuestionDialog(q,'review');
}
async function persistQuestion(nextAfterSave=false){
  const original=$('originalQuestionId').value.trim();
  const id=$('questionId').value.trim();
  const existing=questions.find(q=>q.id===original);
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
  if(!id||!payload.question||!payload.answer){setMessage('Question ID, question, and answer are required.');return false;}
  setMessage('Saving question…');
  let error;
  if(original){({error}=await db.from('questions').update(payload).eq('id',original));}
  else{({error}=await db.from('questions').insert(payload));}
  if(error){setMessage(`Question could not be saved: ${error.message}`);return false;}
  const priorId=original||id;
  await loadData();
  if(editorMode==='priority'){
    setMessage('Question saved.');
    advancePriorityQueue();
    return true;
  }
  if(nextAfterSave){
    reviewHistory.push(priorId);
    const next=reviewQueue(priorId)[0];
    if(next){openQuestionDialog(next,'review');setMessage('Question saved. Next review question opened.');}
    else{setMessage('Review queue complete. Every question is reviewed and no questions are flagged for more work.');showView('questions');}
  }else{setMessage('Question saved.');showView(editorReturnView);}
  return true;
}
async function removeQuestion(){
  const id=$('originalQuestionId').value.trim();
  if(!id)return;
  const q=questions.find(item=>item.id===id);
  const label=q?.question?`\n\n${q.question}`:'';
  if(!window.confirm(`Remove question ${id}?${label}\n\nThis takes it off the live app and out of Studio queues. The record itself is kept, not deleted.`))return;
  $('deleteQuestionBtn').disabled=true;
  setMessage(`Removing ${id}…`);
  const {error}=await db.from('questions').update({status:'Removed',updated_at:new Date().toISOString()}).eq('id',id);
  if(error){
    $('deleteQuestionBtn').disabled=false;
    setMessage(`Question could not be removed: ${error.message}`);
    return;
  }
  reviewHistory=reviewHistory.filter(historyId=>historyId!==id);
  await loadData();
  setMessage(`Question ${id} was removed.`);
  if(editorMode==='priority'){advancePriorityQueue();}else{showView('questions');}
}
async function saveQuestion(e){e.preventDefault();await persistQuestion(false);}

[$('navAddQuestion'),$('overviewAddBtn'),$('quickAdd'),$('addQuestionBtn')].forEach(b=>b.onclick=()=>openQuestionDialog());
[$('navReview'),$('startReviewBtn'),$('quickReview'),$('questionsReviewBtn')].forEach(b=>b.onclick=startReview);
$('cancelDialog').onclick=attemptCloseDialog;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('editorView').classList.contains('hidden'))attemptCloseDialog()});
[$('questionCategory'),$('questionDifficulty'),$('questionText'),$('answerText'),$('referenceText')].forEach(el=>el.addEventListener('input',refreshLivePreview));
$('questionCategory').addEventListener('change',refreshLivePreview);
$('questionDifficulty').addEventListener('change',refreshLivePreview);
$('questionForm').onsubmit=saveQuestion;
$('saveNextBtn').onclick=()=>persistQuestion(true);
$('previousQuestionBtn').onclick=openPreviousReview;
$('deleteQuestionBtn').onclick=removeQuestion;
[$('questionSearch'),$('questionCategoryFilter'),$('questionStatusFilter'),$('questionReviewFilter')].forEach(el=>el.oninput=renderQuestions);
