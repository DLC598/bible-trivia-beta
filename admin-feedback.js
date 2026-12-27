let triageTab='all';
let editLog=null;        // rows from question_edit_log, or null until first needed
let editLogState='unknown'; // unknown | loading | ready | missing | error

function filteredFeedback(){
  const q=$('feedbackSearch').value.trim().toLowerCase(),vote=$('voteFilter').value,status=$('statusFilter').value;
  return feedback.filter(x=>{
    if(!L.matchesTriageTab(x.processing_status,triageTab))return false;
    const text=[x.question_id,(x.issue_tags||[]).join(' '),x.comment||'',x.resolution_note||''].join(' ').toLowerCase();
    return(!q||text.includes(q))&&(vote==='all'||String(x.vote)===vote)&&(status==='all'||x.processing_status===status);
  });
}
function statusSelect(kind,id,current,enabled=true){
  return `<select class="status-select" data-kind="${kind}" data-id="${esc(id)}"${enabled?'':' disabled title="Apply the proposed triage migration to change this status here."'}>${L.statusOptions(current).map(s=>`<option value="${esc(s)}"${s===current?' selected':''}>${esc(L.statusLabel(s))}</option>`).join('')}</select>`;
}
function logRowsFor(feedbackId){return editLog?editLog.filter(r=>String(r.feedback_id)===String(feedbackId)):[]}
/* Resolution note, who and when, and the before/after from question_edit_log, for items Titus handled or passed to Dan. */
function triageDetailHtml(x,kind){
  const bucket=L.triageBucket(kind==='general'?(x.processing_status??x.status):x.processing_status);
  if(bucket!=='Titus_Resolved'&&bucket!=='Needs_Dan')return'';
  const meta=[x.resolved_by?`By ${esc(x.resolved_by)}`:'',x.resolved_at?esc(fmtDate(x.resolved_at)):''].filter(Boolean).join(' · ');
  let diffHtml='';
  if(kind==='question'){
    if(editLogState==='loading'||editLogState==='unknown')diffHtml='<p class="muted">Loading change history…</p>';
    else if(editLogState==='missing')diffHtml='<p class="muted">Change history is not available yet (question_edit_log has not been created).</p>';
    else if(editLogState==='error')diffHtml='<p class="muted">Change history could not be loaded. Press Refresh to try again.</p>';
    else{
      const logs=logRowsFor(x.feedback_event_id);
      diffHtml=logs.length?logs.map(log=>{
        const rows=L.normalizeDiff(log.diff_json);
        const reverted=editLog.some(r=>String(r.reason||'').includes(`[revert:${log.id}]`));
        return `<div class="edit-log-entry"><small>${esc(log.changed_by||'Unknown')} · ${esc(fmtDate(log.created_at))}${log.reason?` · ${esc(log.reason)}`:''}</small>
          <table class="diff-table"><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>${rows.map(d=>`<tr><td>${esc(d.field)}</td><td>${esc(fmtValue(d.before))}</td><td>${esc(fmtValue(d.after))}</td></tr>`).join('')||'<tr><td colspan="3" class="empty">No field changes recorded.</td></tr>'}</tbody></table>
          ${bucket==='Titus_Resolved'&&rows.length&&!String(log.reason||'').includes('[revert:')?(reverted?'<p class="muted">Already reverted.</p>':`<button type="button" class="secondary revert-edit-btn" data-log="${esc(log.id)}" data-feedback="${esc(x.feedback_event_id)}">Revert</button>`):''}</div>`;
      }).join(''):'<p class="muted">No recorded question changes for this item.</p>';
    }
  }
  return `<div class="triage-detail-body">${x.resolution_note?`<p><strong>Resolution note:</strong> ${esc(x.resolution_note)}</p>`:''}${meta?`<p class="muted">${meta}</p>`:''}${diffHtml}</div>`;
}
function fmtValue(v){return v===null||v===undefined||v===''?'(empty)':Array.isArray(v)?v.join(', '):typeof v==='object'?JSON.stringify(v):String(v)}
function renderFeedbackView(){
  document.querySelectorAll('.triage-tab').forEach(b=>{b.classList.toggle('active',b.dataset.triage===triageTab);b.setAttribute('aria-pressed',String(b.dataset.triage===triageTab))});
  renderFeedback();renderFeedbackInsights();renderGeneralTriage();
  ensureEditLog();
}
function renderFeedback(){
  if(failed.has('feedback')){$('feedbackBody').innerHTML='<tr><td colspan="7" class="empty load-error">Feedback could not be loaded. Press Refresh to try again.</td></tr>';return}
  const rows=filteredFeedback();
  $('feedbackBody').innerHTML=rows.length?rows.map(x=>{
    const tags=(x.issue_tags||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join('')||'<span class="tag">None</span>';
    const detail=triageDetailHtml(x,'question');
    return `<tr><td>${esc(fmtDate(x.submitted_at))}</td><td><strong>${esc(x.question_id)}</strong></td><td><span class="vote ${x.vote===1?'vote-positive':'vote-negative'}">${x.vote===1?'Positive':'Attention'}</span></td><td><div class="tags">${tags}</div></td><td>${esc(x.comment||'')}</td><td>${statusSelect('question',x.feedback_event_id,x.processing_status)}</td><td><div class="row-actions"><button class="secondary edit-feedback-question" data-question-id="${esc(x.question_id)}">Edit Question</button></div></td></tr>${detail?`<tr class="triage-detail"><td colspan="7">${detail}</td></tr>`:''}`;
  }).join(''):'<tr><td colspan="7" class="empty">No feedback matches these filters.</td></tr>';
}
function renderGeneralTriage(){
  if(failed.has('general')){$('generalTriageBody').innerHTML='<tr><td colspan="4" class="empty load-error">General feedback could not be loaded. Press Refresh to try again.</td></tr>';return}
  const canEdit=hasColumn('general_feedback','processing_status');
  const rows=generalFeedback.filter(g=>L.matchesTriageTab(g.processing_status??g.status,triageTab));
  $('generalTriageNote').classList.toggle('hidden',canEdit);
  $('generalTriageBody').innerHTML=rows.length?rows.map(g=>{
    const status=g.processing_status??g.status??'New';
    const detail=triageDetailHtml(g,'general');
    return `<tr><td>${esc(fmtDate(g.created_at))}</td><td>${esc(g.message)}</td><td>${esc(g.contact_email||'No email provided')}</td><td>${canEdit?statusSelect('general',g.feedback_id,status):esc(L.statusLabel(status))}</td></tr>${detail?`<tr class="triage-detail"><td colspan="4">${detail}</td></tr>`:''}`;
  }).join(''):'<tr><td colspan="4" class="empty">No general feedback matches this tab.</td></tr>';
}
function insightRow(s){
  const q=idx.questionById.get(s.question_id);
  const label=q?esc(q.question):`Question ${esc(s.question_id)} (not found)`;
  return `<div class="feedback-row"><div><strong>${label}</strong><small>${esc(s.question_id)} · ${s.positive_count||0} positive / ${s.negative_count||0} negative · ${s.total_feedback||0} total</small></div><button class="secondary open-insight-question" data-question-id="${esc(s.question_id)}">Open Editor</button></div>`;
}
function renderFeedbackInsights(){
  if(failed.has('summary')){$('feedbackInsightsNegative').innerHTML=$('feedbackInsightsTotal').innerHTML=failedHtml('feedback insights');return}
  const topNegative=feedbackSummary.filter(s=>s.negative_count>0).sort((a,b)=>b.negative_count-a.negative_count).slice(0,5);
  const topTotal=feedbackSummary.filter(s=>s.total_feedback>0).sort((a,b)=>b.total_feedback-a.total_feedback).slice(0,5);
  $('feedbackInsightsNegative').innerHTML=topNegative.length?topNegative.map(insightRow).join(''):'<div class="empty">No negative feedback yet.</div>';
  $('feedbackInsightsTotal').innerHTML=topTotal.length?topTotal.map(insightRow).join(''):'<div class="empty">No feedback yet.</div>';
}
function openQuestionById(id){
  const q=idx.questionById.get(id);
  if(!q){setMessage(`Question ${id} could not be found — it may have been deleted.`,true);return}
  openQuestionDialog(q,'normal','feedback');
}
/* The change history is only read when the Feedback view needs it (an item Titus resolved or passed to Dan). */
async function ensureEditLog(force=false){
  if(!force&&editLogState!=='unknown')return;
  const ids=[...feedback,...generalFeedback].filter(x=>['Titus_Resolved','Needs_Dan'].includes(L.triageBucket(x.processing_status??x.status)));
  if(!ids.length){editLogState='unknown';return}
  editLogState='loading';
  const {data,error}=await db.from('question_edit_log').select('id,question_id,feedback_id,changed_by,diff_json,reason,created_at').order('created_at',{ascending:false}).limit(1000);
  if(error){editLogState=L.isMissingTable(error)?'missing':'error';editLog=[]}
  else{editLogState='ready';editLog=data||[]}
  if(activeView==='feedback'){renderFeedback();renderGeneralTriage()}else dirty.add('feedback');
}
async function saveFeedbackStatus(el){
  const general=el.dataset.kind==='general';
  const table=general?'general_feedback':'feedback_events';
  const key=general?'feedback_id':'feedback_event_id';
  const column=general?'processing_status':'processing_status';
  const list=general?generalFeedback:feedback;
  const row=list.find(x=>String(x[key])===el.dataset.id);
  const previous=row?(row[column]??row.status):null;
  el.disabled=true;setMessage('Saving feedback status…');
  const {data,error}=await db.from(table).update({[column]:el.value}).eq(key,el.dataset.id).select(key).maybeSingle();
  el.disabled=false;
  if(error||!data){
    if(previous!==null)el.value=previous;
    const hint=error?.code==='23514'?' The database does not accept this status yet; apply the proposed triage migration first.':'';
    setMessage(error?`Status update failed: ${error.message}.${hint}`:'Status update failed: the item was not found, or this account is not allowed to change it.',true);
    return;
  }
  if(row)row[column]=el.value;
  setMessage('Feedback status saved.');
  dataChanged();
}
/* Revert: put the question back to its "before" values, log the revert, and send the item back to Dan. Each step is reported if it fails. */
async function revertTitusEdit(logId,feedbackId){
  const log=(editLog||[]).find(r=>String(r.id)===String(logId));
  if(!log)return;
  const q=idx.questionById.get(log.question_id);
  if(!q){setMessage(`Question ${log.question_id} is not loaded, so it cannot be reverted. Press Refresh.`,true);return}
  const plan=L.revertPlan(q,L.normalizeDiff(log.diff_json));
  const fields=Object.keys(plan.patch).filter(f=>f!=='explanation'&&f!=='translation'||hasColumn('questions',f));
  if(!fields.length){setMessage('This change has no fields the Studio can revert.',true);return}
  const lines=[`Revert ${q.id} to its values before this change?`,`Fields: ${fields.join(', ')}.`];
  if(plan.conflicts.length)lines.push(`\nWarning: ${plan.conflicts.join(', ')} ${plan.conflicts.length===1?'has':'have'} been changed again since. Reverting will overwrite those later edits too.`);
  if(plan.skipped.length)lines.push(`Not reverted (not editable here): ${plan.skipped.join(', ')}.`);
  lines.push('\nThe feedback item moves to Needs Dan.');
  if(!window.confirm(lines.join('\n')))return;
  const patch={};fields.forEach(f=>patch[f]=plan.patch[f]);
  patch.updated_at=new Date().toISOString();patch.edit_count=(q.edit_count||0)+1;
  setMessage(`Reverting ${q.id}…`);
  const {data,error}=await db.from('questions').update(patch).eq('id',q.id).select(columnsFor('questions').join(',')).maybeSingle();
  if(error||!data){setMessage(`Nothing was reverted: ${error?error.message:'the question was not found or cannot be changed by this account.'}`,true);return}
  upsertLocal(questions,[data],'id');
  const reverse={};fields.forEach(f=>reverse[f]=plan.reverse[f]);
  const {data:logRow,error:logError}=await db.from('question_edit_log').insert({question_id:q.id,feedback_id:feedbackId,changed_by:signedInEmail||'Studio',diff_json:reverse,reason:`Reverted by Dan in the Studio [revert:${log.id}]`}).select('id,question_id,feedback_id,changed_by,diff_json,reason,created_at').maybeSingle();
  if(logRow&&editLog)editLog.unshift(logRow);
  const fbUpdate={processing_status:'Needs_Dan'};
  if(hasColumn('feedback_events','resolution_note')){const row=feedback.find(f=>String(f.feedback_event_id)===String(feedbackId));fbUpdate.resolution_note=`${row?.resolution_note?row.resolution_note+'\n':''}Titus's change reverted by Dan on ${fmtDate(new Date())}.`}
  const {data:fbRow,error:fbError}=await db.from('feedback_events').update(fbUpdate).eq('feedback_event_id',feedbackId).select('feedback_event_id').maybeSingle();
  if(fbRow){const row=feedback.find(f=>String(f.feedback_event_id)===String(feedbackId));if(row)Object.assign(row,fbUpdate)}
  dataChanged();
  const problems=[logError?`the revert could not be logged (${logError.message})`:'',fbError||!fbRow?`the feedback status could not be changed${fbError?` (${fbError.message})`:''}`:''].filter(Boolean);
  setMessage(problems.length?`${q.id} was reverted, but ${problems.join(' and ')}.`:`${q.id} was reverted and the item moved to Needs Dan.`,problems.length>0);
}

$('feedbackSearch').oninput=debounce(renderFeedback,200);
[$('voteFilter'),$('statusFilter')].forEach(el=>el.onchange=renderFeedback);
document.querySelectorAll('.triage-tab').forEach(b=>b.onclick=()=>{triageTab=b.dataset.triage;renderFeedbackView()});
$('feedbackView').addEventListener('change',e=>{const s=e.target.closest('.status-select');if(s)saveFeedbackStatus(s)});
$('feedbackView').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.classList.contains('edit-feedback-question')||b.classList.contains('open-insight-question'))openQuestionById(b.dataset.questionId);
  if(b.classList.contains('revert-edit-btn')){b.disabled=true;revertTitusEdit(b.dataset.log,b.dataset.feedback).finally(()=>{b.disabled=false})}
});
