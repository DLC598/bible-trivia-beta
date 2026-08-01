const PRIORITY_WEIGHTS={submission:13,user_feedback:8,duplicate:5,ai_flagged:3,baseline:1};
let priorityQueueList=[];
let priorityQueueContext=false;
let priorityTab='all';
let prioritySort={key:'score',dir:'desc'};

function buildPriorityQueue(){
  const items=[];
  questionSubmissions.filter(s=>s.status==='Pending').forEach(s=>{
    items.push({type:'submission',key:'sub:'+s.submission_id,raw:s,score:PRIORITY_WEIGHTS.submission,
      flagLabels:['User Submitted'],id:'—',title:s.question||'(No question text supplied)',category:s.category||'—',difficulty:s.difficulty||'—',status:'Pending',review:'—',views:0,good:0,updated:s.submitted_at});
  });
  questions.filter(q=>q.status!=='Removed').forEach(q=>{
    let score=0;const flagLabels=[];
    if(q.status==='Published'){
      openFlagsFor(q.id).forEach(f=>{
        score+=PRIORITY_WEIGHTS[f.flag_type]||0;
        const label=flagTypeLabel(f.flag_type);
        if(!flagLabels.includes(label))flagLabels.push(label);
      });
      if(!flagLabels.length&&!q.reviewed){score=PRIORITY_WEIGHTS.baseline;flagLabels.push('Unreviewed');}
    }
    items.push({type:'question',key:'q:'+q.id,raw:q,score,flagLabels,id:q.id,title:q.question,category:q.category,difficulty:q.difficulty,status:q.status,
      review:q.status==='Published'?(q.reviewed?'Reviewed':'Needs Review'):'—',
      views:questionViews.filter(v=>v.question_id===q.id).length,good:q.good_question_count||0,updated:q.updated_at});
  });
  priorityQueueList=items;
  return items;
}
function filteredPriorityItems(){
  return priorityQueueList.filter(item=>{
    if(priorityTab==='all')return true;
    if(priorityTab==='submission')return item.type==='submission';
    if(priorityTab==='needs-attention')return item.flagLabels.includes('Player feedback');
    if(priorityTab==='duplicate')return item.flagLabels.includes('Possible duplicate');
    if(priorityTab==='ai')return item.flagLabels.includes('AI-suggested edit');
    if(priorityTab==='baseline')return item.flagLabels.includes('Unreviewed');
    return true;
  });
}
function sortedPriorityItems(){
  const {key,dir}=prioritySort;
  const mul=dir==='asc'?1:-1;
  const getVal=item=>{
    if(key==='updated')return new Date(item.updated||0).getTime();
    if(key==='score'||key==='views'||key==='good')return item[key]||0;
    const v=item[key];
    return typeof v==='string'?v.toLowerCase():v;
  };
  return [...filteredPriorityItems()].sort((a,b)=>{
    const av=getVal(a),bv=getVal(b);
    if(av<bv)return -1*mul;if(av>bv)return 1*mul;return 0;
  });
}
function renderPriorityQueue(){
  buildPriorityQueue();
  $('priorityBadge').textContent=priorityQueueList.filter(i=>i.score>0).length;
  document.querySelectorAll('.priority-tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===priorityTab));
  const showDuplicates=priorityTab==='duplicate';
  $('duplicateScanBar').classList.toggle('hidden',!showDuplicates);
  $('duplicatePairs').classList.toggle('hidden',!showDuplicates);
  $('priorityTableWrap').classList.toggle('hidden',showDuplicates);
  if(showDuplicates){renderDuplicatePairs();return;}
  const rows=sortedPriorityItems();
  $('priorityBody').innerHTML=rows.length?rows.map(item=>`<tr>
    <td>${item.type==='submission'?'Submission':'Question'}</td>
    <td><strong>${esc(item.id)}</strong></td>
    <td class="question-cell"><strong>${esc(item.title||'')}</strong></td>
    <td>${esc(item.category||'—')}</td>
    <td>${esc(item.difficulty||'—')}</td>
    <td><span class="status status-${esc(item.status)}">${esc(item.status)}</span></td>
    <td>${esc(item.review)}</td>
    <td><strong>${item.score}</strong></td>
    <td><div class="tags">${item.flagLabels.map(f=>`<span class="tag">${esc(f)}</span>`).join('')||'—'}</div></td>
    <td>${item.views}</td>
    <td>${item.good}</td>
    <td>${esc(fmtDate(item.updated))}</td>
    <td><button type="button" class="secondary open-priority-item" data-key="${esc(item.key)}">Open</button></td>
  </tr>`).join(''):'<tr><td colspan="13" class="empty">Nothing matches this tab.</td></tr>';
  document.querySelectorAll('.open-priority-item').forEach(b=>b.onclick=()=>{
    const item=priorityQueueList.find(x=>x.key===b.dataset.key);
    if(item)openPriorityItem(item);
  });
  document.querySelectorAll('.priority-sort').forEach(th=>{
    th.onclick=()=>{
      const key=th.dataset.sort;
      prioritySort=prioritySort.key===key?{key,dir:prioritySort.dir==='asc'?'desc':'asc'}:{key,dir:'desc'};
      renderPriorityQueue();
    };
  });
}
function openPriorityItem(item){
  priorityQueueContext=true;
  if(item.type==='submission')openSubmissionDialog(item.raw.submission_id);
  else openQuestionDialog(item.raw,'priority','priority',[]);
}
function advancePriorityQueue(){
  buildPriorityQueue();
  renderPriorityQueue();
  const rows=sortedPriorityItems().filter(i=>i.score>0);
  if(rows.length){openPriorityItem(rows[0]);}
  else{priorityQueueContext=false;showView('priority');setMessage('Priority queue is clear.');}
}
function pairCardHtml(q,side,pairId){
  if(!q)return `<div class="pair-side empty">Question not found (may have been removed).</div>`;
  return `<div class="pair-side">
    <div class="preview-frame-wrap"><iframe class="pair-preview-frame" title="${esc(side)} preview" srcdoc="${esc(buildPreviewHtml(q))}"></iframe></div>
    <p class="pair-meta">${esc(q.id)} · ${esc(q.category)} · ${esc(q.difficulty)}</p>
    <button type="button" class="secondary keep-survivor-btn" data-pair="${esc(pairId)}" data-survivor="${esc(q.id)}">Keep This — Remove Other</button>
  </div>`;
}
function renderDuplicatePairs(){
  const pairs=duplicatePairs;
  $('duplicatePairs').innerHTML=pairs.length?pairs.map(p=>{
    const qa=questions.find(x=>x.id===p.question_id_a);
    const qb=questions.find(x=>x.id===p.question_id_b);
    return `<div class="pair-card">
      <div class="pair-signals">${p.signals?.same_reference?'<span class="tag">Same reference</span>':''}${p.signals?.question_similarity?`<span class="tag">Question similarity ${Math.round(p.signals.question_similarity*100)}%</span>`:''}${p.signals?.answer_similarity?`<span class="tag">Answer similarity ${Math.round(p.signals.answer_similarity*100)}%</span>`:''}</div>
      <div class="pair-sides">${pairCardHtml(qa,'A',p.pair_id)}${pairCardHtml(qb,'B',p.pair_id)}</div>
      <div class="pair-actions"><button type="button" class="secondary not-duplicate-btn" data-pair="${esc(p.pair_id)}">Not Duplicates</button></div>
    </div>`;
  }).join(''):'<div class="empty">No flagged duplicate pairs. Run a scan to look for candidates.</div>';
  document.querySelectorAll('.keep-survivor-btn').forEach(b=>b.onclick=()=>confirmPair(b.dataset.pair,b.dataset.survivor));
  document.querySelectorAll('.not-duplicate-btn').forEach(b=>b.onclick=()=>dismissPair(b.dataset.pair));
}
async function scanDuplicates(){
  $('scanDuplicatesBtn').disabled=true;
  $('duplicateScanMessage').textContent='Scanning Published questions…';
  const {data,error}=await db.rpc('scan_for_duplicates');
  $('scanDuplicatesBtn').disabled=false;
  if(error){$('duplicateScanMessage').textContent=`Scan failed: ${error.message}`;return;}
  $('duplicateScanMessage').textContent=`Scan complete. ${data} new pair${data===1?'':'s'} flagged.`;
  await loadData();
}
async function dismissPair(pairId){
  const {error}=await db.rpc('dismiss_duplicate_pair',{p_pair_id:pairId});
  if(error){setMessage(`Could not dismiss pair: ${error.message}`);return;}
  await loadData();
  setMessage('Marked as not duplicates.');
}
async function confirmPair(pairId,survivorId){
  if(!window.confirm(`Keep ${survivorId} and remove the other question? Its feedback and analytics history will move to ${survivorId}. The record itself is kept, not deleted.`))return;
  const {error}=await db.rpc('confirm_duplicate_pair',{p_pair_id:pairId,p_survivor_id:survivorId});
  if(error){setMessage(`Could not confirm duplicate: ${error.message}`);return;}
  await loadData();
  setMessage(`Kept ${survivorId}; the duplicate was removed.`);
  const survivor=questions.find(x=>x.id===survivorId);
  if(survivor)openQuestionDialog(survivor,'normal','priority');
}
$('scanDuplicatesBtn').onclick=scanDuplicates;
document.querySelectorAll('.priority-tab').forEach(b=>b.onclick=()=>{priorityTab=b.dataset.tab;renderPriorityQueue();});
