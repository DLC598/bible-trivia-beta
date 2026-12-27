let dialogSubmissionStatus=null; // status shown when the Review Submission window opened

function submissionStatusClass(status='Pending'){
  return `submission-${String(status).toLowerCase().replace(/\s+/g,'-')}`;
}

async function loadQuestionSubmissions(){
  await refreshParts(['submissions']);
  $('submissionsMessage').textContent=failed.has('submissions')?`Submissions could not be loaded: ${failed.get('submissions')}`:`Loaded ${questionSubmissions.length} submission${questionSubmissions.length===1?'':'s'}.`;
  dataChanged();
}

function filteredSubmissions(){
  const search=$('submissionSearch').value.trim().toLowerCase();
  const status=$('submissionStatusFilter').value;
  return questionSubmissions.filter(item=>{
    const hay=[item.question,item.answer,item.scripture,item.category,item.difficulty,item.review_note].join(' ').toLowerCase();
    return(!search||hay.includes(search))&&(status==='all'||item.status===status);
  });
}

function renderQuestionSubmissions(){
  const pending=questionSubmissions.filter(x=>x.status==='Pending').length;
  $('submissionTotalMetric').textContent=shown('submissions',questionSubmissions.length);
  $('submissionPendingMetric').textContent=shown('submissions',pending);
  $('submissionApprovedMetric').textContent=shown('submissions',questionSubmissions.filter(x=>x.status==='Approved').length);
  $('submissionRejectedMetric').textContent=shown('submissions',questionSubmissions.filter(x=>x.status==='Declined').length);
  const rows=filteredSubmissions();
  $('submissionsBody').innerHTML=failed.has('submissions')?'<tr><td colspan="7" class="empty load-error">Submissions could not be loaded. Press Refresh Submissions to try again.</td></tr>':rows.length?rows.map(item=>`<tr>
    <td>${esc(fmtDate(item.submitted_at))}</td>
    <td class="question-cell"><strong>${esc(item.question||'No question supplied')}</strong><br><small>${esc(item.answer||'No answer supplied')}</small></td>
    <td>${esc(item.category||'—')}</td>
    <td>${esc(item.difficulty||'—')}</td>
    <td>${esc(item.scripture||'—')}</td>
    <td><span class="submission-status ${submissionStatusClass(item.status)}">${esc(item.status)}</span></td>
    <td><button class="secondary review-submission" data-id="${esc(item.submission_id)}">Review</button></td>
  </tr>`).join(''):'<tr><td colspan="7" class="empty">No submissions match these filters.</td></tr>';
}

function showSubmissionsView(){
  if(!leaveEditorOk())return;
  activeView='submissions';
  document.querySelectorAll('.view').forEach(view=>view.classList.add('hidden'));
  $('submissionsView').classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(button=>button.classList.remove('active'));
  $('navSubmissions').classList.add('active');
  $('pageTitle').textContent='Question Submissions';
  $('pageSubtitle').textContent='Review, edit, approve, or reject questions submitted from the public app.';
  document.querySelector('.sidebar').classList.remove('open');
  renderView('submissions');
  loadQuestionSubmissions();
}

function nextQuestionId(){return L.nextQuestionId(questions)}

function openSubmissionDialog(id){
  const item=questionSubmissions.find(x=>x.submission_id===id);
  if(!item)return;
  const existingDraft=L.draftFromSubmission(questions,item.submission_id);
  dialogSubmissionStatus=item.status;
  $('submissionId').value=item.submission_id;
  $('submissionQuestionId').value=existingDraft?existingDraft.id:nextQuestionId();
  $('submissionQuestion').value=item.question||'';
  $('submissionAnswer').value=item.answer||'';
  $('submissionReference').value=item.scripture||'';
  $('submissionCategory').value=item.category||'Doctrine';
  $('submissionDifficulty').value=item.difficulty||'Medium';
  $('submissionReviewNote').value=item.review_note||'';
  $('submissionDialogStatus').textContent=item.status;
  $('submissionDialogMessage').textContent=existingDraft&&item.status!=='Approved'?`Draft ${existingDraft.id} was already created from this submission. Approving will only mark the submission Approved.`:'';
  $('approveSubmissionBtn').disabled=item.status==='Approved';
  $('rejectSubmissionBtn').disabled=item.status==='Declined';
  $('submissionDialog').showModal();
}

function submissionPayload(){
  return{
    question:$('submissionQuestion').value.trim()||null,
    answer:$('submissionAnswer').value.trim()||null,
    scripture:$('submissionReference').value.trim()||null,
    category:$('submissionCategory').value||null,
    difficulty:$('submissionDifficulty').value||null,
    review_note:$('submissionReviewNote').value.trim()||null
  };
}
const SUBMISSION_COLS='submission_id,question,answer,scripture,category,difficulty,review_note,status,submitted_at,reviewed_at';

async function saveSubmissionEdits(){
  const id=$('submissionId').value;
  $('submissionDialogMessage').textContent='Saving changes…';
  const {data,error}=await db.from('question_submissions').update(submissionPayload()).eq('submission_id',id).select(SUBMISSION_COLS).maybeSingle();
  if(error||!data){$('submissionDialogMessage').textContent=`Could not save: ${error?error.message:'the submission was not found or cannot be changed by this account.'}`;return false}
  upsertLocal(questionSubmissions,[data],'submission_id');dataChanged();
  $('submissionDialogMessage').textContent='Changes saved.';
  return true;
}
/* Re-reads the submission's status so two windows (or a retry) cannot approve or decline it twice. */
async function submissionStillAsShown(submissionId){
  const {data,error}=await db.from('question_submissions').select('status').eq('submission_id',submissionId).maybeSingle();
  if(error)return{ok:false,msg:`Could not check the submission first: ${error.message}`};
  if(!data)return{ok:false,msg:'This submission no longer exists or cannot be read by this account.'};
  if(data.status!==dialogSubmissionStatus)return{ok:false,msg:`This submission is now ${data.status} (it was ${dialogSubmissionStatus} when you opened it). Close and reopen it to see the latest.`,status:data.status};
  return{ok:true,status:data.status};
}
/* Approve = create a Draft (never Published), then mark the submission Approved.
   If the Draft already exists from an earlier attempt, only the status is updated, so a retry never makes a second Draft. */
async function approveSubmission(){
  const submissionId=$('submissionId').value;
  const id=$('submissionQuestionId').value.trim();
  const question=$('submissionQuestion').value.trim();
  const answer=$('submissionAnswer').value.trim();
  if(!id||!question||!answer){$('submissionDialogMessage').textContent='Question ID, question, and answer are required before approval.';return}
  $('approveSubmissionBtn').disabled=true;
  const check=await submissionStillAsShown(submissionId);
  if(!check.ok||check.status==='Approved'){$('submissionDialogMessage').textContent=check.ok?'This submission is already Approved.':check.msg;$('approveSubmissionBtn').disabled=check.status==='Approved';return}
  let draft=L.draftFromSubmission(questions,submissionId);
  if(!draft){
    if(idx.questionById.has(id)){$('submissionDialogMessage').textContent=`Question ID ${id} already exists. Choose another ID.`;$('approveSubmissionBtn').disabled=false;return}
    $('submissionDialogMessage').textContent='Creating draft question…';
    const questionPayload={
      id,
      category:$('submissionCategory').value,
      difficulty:$('submissionDifficulty').value,
      status:'Draft',
      question,
      answer,
      reference:$('submissionReference').value.trim()||null,
      internal_notes:L.submissionDraftNote(submissionId,$('submissionReviewNote').value.trim()),
      reviewed:false,
      needs_more_work:false,
      updated_at:new Date().toISOString()
    };
    const {data,error:insertError}=await db.from('questions').insert(questionPayload).select(columnsFor('questions').join(',')).maybeSingle();
    if(insertError||!data){$('submissionDialogMessage').textContent=`Question could not be created: ${insertError?insertError.message:'no row came back.'}`;$('approveSubmissionBtn').disabled=false;return}
    upsertLocal(questions,[data],'id');draft=data;dataChanged();
  }
  const {data:sub,error:updateError}=await db.from('question_submissions').update({...submissionPayload(),status:'Approved',reviewed_at:new Date().toISOString()}).eq('submission_id',submissionId).eq('status',dialogSubmissionStatus).select(SUBMISSION_COLS).maybeSingle();
  if(updateError||!sub){
    $('submissionDialogMessage').textContent=`Draft ${draft.id} was created, but the submission could not be marked Approved${updateError?`: ${updateError.message}`:' (its status changed meanwhile)'}. Press Approve again to retry; it will not create a second Draft.`;
    $('approveSubmissionBtn').disabled=false;
    return;
  }
  upsertLocal(questionSubmissions,[sub],'submission_id');
  $('submissionDialog').close();
  dataChanged();
  setMessage(`Submission approved and added to the Question Bank as Draft ${draft.id}.`);
  if(priorityQueueContext){advancePriorityQueue()}else{showSubmissionsView()}
}

async function rejectSubmission(){
  const id=$('submissionId').value;
  if(!window.confirm('Decline this submitted question? It will remain in the submission history.'))return;
  $('rejectSubmissionBtn').disabled=true;
  $('submissionDialogMessage').textContent='Declining submission…';
  const {data,error}=await db.from('question_submissions').update({...submissionPayload(),status:'Declined',reviewed_at:new Date().toISOString()}).eq('submission_id',id).eq('status',dialogSubmissionStatus).select(SUBMISSION_COLS).maybeSingle();
  if(error||!data){$('submissionDialogMessage').textContent=`Could not decline: ${error?error.message:'its status changed since you opened it. Close and reopen it to see the latest.'}`;$('rejectSubmissionBtn').disabled=false;return}
  upsertLocal(questionSubmissions,[data],'submission_id');
  $('submissionDialog').close();
  dataChanged();
  setMessage('Submission declined and retained in the review history.');
  if(priorityQueueContext){advancePriorityQueue()}else{showSubmissionsView()}
}

$('navSubmissions').onclick=showSubmissionsView;
$('submissionSearch').oninput=debounce(renderQuestionSubmissions,200);
$('submissionStatusFilter').onchange=renderQuestionSubmissions;
$('refreshSubmissionsBtn').onclick=loadQuestionSubmissions;
$('closeSubmissionDialog').onclick=()=>{priorityQueueContext=false;$('submissionDialog').close();};
$('cancelSubmissionDialog').onclick=()=>{priorityQueueContext=false;$('submissionDialog').close();};
$('saveSubmissionBtn').onclick=saveSubmissionEdits;
$('approveSubmissionBtn').onclick=approveSubmission;
$('rejectSubmissionBtn').onclick=rejectSubmission;
$('submissionsBody').addEventListener('click',e=>{const b=e.target.closest('.review-submission');if(b)openSubmissionDialog(b.dataset.id)});
