const PRIORITY_WEIGHTS=L.PRIORITY_WEIGHTS;
let priorityQueueContext=false;
let priorityTab='all';
let prioritySort={key:'score',dir:'desc'};
let priorityShown=PAGE_SIZE;

function sortedPriorityItems(){return L.sortPriorityItems(L.filterPriorityItems(priorityQueueList,priorityTab),prioritySort)}
function renderPriorityQueue(){
  document.querySelectorAll('.priority-tab[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===priorityTab));
  const showDuplicates=priorityTab==='duplicate';
  $('duplicateScanBar').classList.toggle('hidden',!showDuplicates);
  $('duplicatePairs').classList.toggle('hidden',!showDuplicates);
  $('priorityTableWrap').classList.toggle('hidden',showDuplicates);
  if(showDuplicates){renderDuplicatePairs();return}
  if(failed.has('questions')){$('priorityBody').innerHTML='<tr><td colspan="14" class="empty load-error">Questions could not be loaded. Press Refresh to try again.</td></tr>';$('priorityMore').innerHTML='';return}
  const rows=sortedPriorityItems();
  const page=rows.slice(0,priorityShown);
  $('priorityBody').innerHTML=page.length?page.map(item=>`<tr>
    <td class="select-col">${item.type==='question'?draftCheckbox('priority',item.raw):''}</td>
    <td>${item.type==='submission'?'Submission':'Question'}</td>
    <td><strong>${esc(item.id)}</strong></td>
    <td class="question-cell"><strong>${esc(item.title||'')}</strong>${item.type==='question'?questionTags(item.raw):''}</td>
    <td>${esc(item.category||'—')}</td>
    <td>${esc(item.difficulty||'—')}</td>
    <td><span class="status status-${esc(item.status)}">${esc(item.status)}</span></td>
    <td>${esc(item.review)}</td>
    <td><strong>${item.score}</strong></td>
    <td><div class="tags">${item.flagLabels.map(f=>`<span class="tag">${esc(f)}</span>`).join('')||'—'}</div></td>
    <td>${shown('views',item.views)}</td>
    <td>${esc(item.good)}</td>
    <td>${esc(fmtDate(item.updated))}</td>
    <td><div class="row-actions"><button type="button" class="secondary open-priority-item" data-key="${esc(item.key)}">Open</button>${item.type==='question'?approveButton(item.raw):''}</div></td>
  </tr>`).join(''):'<tr><td colspan="14" class="empty">Nothing matches this tab.</td></tr>';
  $('priorityMore').innerHTML=rows.length>page.length?`<span>Showing ${page.length} of ${rows.length}</span><button type="button" class="secondary" id="priorityMoreBtn">Show ${Math.min(PAGE_SIZE,rows.length-page.length)} more</button>`:'';
  if($('priorityMoreBtn'))$('priorityMoreBtn').onclick=()=>{priorityShown+=PAGE_SIZE;renderPriorityQueue()};
  renderBulkBar('priority');
}
function openPriorityItem(item){
  priorityQueueContext=true;
  if(item.type==='submission')openSubmissionDialog(item.raw.submission_id);
  else openQuestionDialog(item.raw,'priority','priority');
}
function advancePriorityQueue(){
  dirty.add('priority');
  const rows=sortedPriorityItems().filter(i=>i.score>0);
  if(rows.length){openPriorityItem(rows[0])}
  else{priorityQueueContext=false;showView('priority');setMessage('Priority queue is clear.')}
}
function pairCardHtml(q,side,pairId){
  if(!q)return `<div class="pair-side empty">Question not found (may have been removed).</div>`;
  return `<div class="pair-side">
    <div class="preview-frame-wrap"><iframe class="pair-preview-frame" title="${esc(side)} preview" loading="lazy" srcdoc="${esc(buildPreviewHtml(q))}"></iframe></div>
    <p class="pair-meta">${esc(q.id)} · ${esc(q.category)} · ${esc(q.difficulty)}</p>
    <button type="button" class="secondary keep-survivor-btn" data-pair="${esc(pairId)}" data-survivor="${esc(q.id)}">Keep This — Remove Other</button>
  </div>`;
}
function renderDuplicatePairs(){
  $('duplicatePairs').innerHTML=failed.has('pairs')?failedHtml('duplicate pairs'):duplicatePairs.length?duplicatePairs.map(p=>{
    const qa=idx.questionById.get(p.question_id_a);
    const qb=idx.questionById.get(p.question_id_b);
    return `<div class="pair-card">
      <div class="pair-signals">${p.signals?.same_reference?'<span class="tag">Same reference</span>':''}${p.signals?.question_similarity?`<span class="tag">Question similarity ${Math.round(p.signals.question_similarity*100)}%</span>`:''}${p.signals?.answer_similarity?`<span class="tag">Answer similarity ${Math.round(p.signals.answer_similarity*100)}%</span>`:''}</div>
      <div class="pair-sides">${pairCardHtml(qa,'A',p.pair_id)}${pairCardHtml(qb,'B',p.pair_id)}</div>
      <div class="pair-actions"><button type="button" class="secondary not-duplicate-btn" data-pair="${esc(p.pair_id)}">Not Duplicates</button></div>
    </div>`;
  }).join(''):'<div class="empty">No flagged duplicate pairs. Run a scan to look for candidates.</div>';
}
/* A scan can add pairs and "Possible duplicate" flags, so only those two parts are re-read. */
async function scanDuplicates(){
  $('scanDuplicatesBtn').disabled=true;
  $('duplicateScanMessage').textContent='Scanning Published questions…';
  const {data,error}=await db.rpc('scan_for_duplicates');
  $('scanDuplicatesBtn').disabled=false;
  if(error){$('duplicateScanMessage').textContent=`Scan failed: ${error.message}`;return}
  $('duplicateScanMessage').textContent=`Scan complete. ${data} new pair${data===1?'':'s'} flagged.`;
  await refreshParts(['pairs','flags']);
  dataChanged();
}
async function dismissPair(pairId){
  const {error}=await db.rpc('dismiss_duplicate_pair',{p_pair_id:pairId});
  if(error){setMessage(`Could not dismiss pair: ${error.message}`,true);return}
  duplicatePairs=duplicatePairs.filter(p=>p.pair_id!==pairId);
  await refreshParts(['flags']);
  dataChanged();
  setMessage('Marked as not duplicates.');
}
/* Confirming moves feedback, views and learning history to the survivor across several tables, so this one action still reloads everything. */
async function confirmPair(pairId,survivorId){
  if(!window.confirm(`Keep ${survivorId} and remove the other question? Its feedback and analytics history will move to ${survivorId}. The record itself is kept, not deleted.`))return;
  const {error}=await db.rpc('confirm_duplicate_pair',{p_pair_id:pairId,p_survivor_id:survivorId});
  if(error){setMessage(`Could not confirm duplicate: ${error.message}`,true);return}
  await loadData();
  setMessage(`Kept ${survivorId}; the duplicate was removed.`);
  const survivor=idx.questionById.get(survivorId);
  if(survivor)openQuestionDialog(survivor,'normal','priority');
}
$('scanDuplicatesBtn').onclick=scanDuplicates;
$('duplicatePairs').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.classList.contains('keep-survivor-btn'))confirmPair(b.dataset.pair,b.dataset.survivor);
  if(b.classList.contains('not-duplicate-btn'))dismissPair(b.dataset.pair);
});
document.querySelectorAll('.priority-tab[data-tab]').forEach(b=>b.onclick=()=>{priorityTab=b.dataset.tab;priorityShown=PAGE_SIZE;renderPriorityQueue()});
document.querySelectorAll('.priority-sort').forEach(th=>th.onclick=()=>{
  const key=th.dataset.sort;
  prioritySort=prioritySort.key===key?{key,dir:prioritySort.dir==='asc'?'desc':'asc'}:{key,dir:'desc'};
  renderPriorityQueue();
});
$('priorityBody').addEventListener('click',e=>{
  const b=e.target.closest('.open-priority-item');if(!b)return;
  const item=priorityQueueList.find(x=>x.key===b.dataset.key);
  if(item)openPriorityItem(item);
});
wireQuestionTable($('priorityBody'),'priority');
wireBulkBar('priority');
