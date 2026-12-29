/* Studio Trivia QA view. Reads the questions already loaded in memory. No writes. */
function qaOptionsFromForm(){
  return{
    status:$('qaStatus').value,
    nearThreshold:Number($('qaNear').value),
    thinThreshold:Number($('qaThin').value),
    longQuestionChars:Number($('qaLong').value)
  };
}
function downloadText(filename,text,mime){
  const blob=new Blob([text],{type:mime||'text/plain'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
let lastQaReport=null;
function renderTriviaQa(){
  if(failed.has('questions')){$('qaSummary').textContent='';$('qaBody').innerHTML=failedHtml('questions');return}
  const report=StudioQA.auditBank(questions,qaOptionsFromForm());
  lastQaReport=report;
  $('qaSummary').textContent=StudioQA.summaryLine(report);
  const byId=new Map(questions.map(q=>[q.id,q]));
  const qText=id=>esc((byId.get(id)||{}).question||'');
  const exact=report.duplicates.exact.length?`<table><thead><tr><th>IDs</th><th>Question</th></tr></thead><tbody>${report.duplicates.exact.map(g=>`<tr><td>${esc(g.ids.join(', '))}</td><td>${qText(g.ids[0])}</td></tr>`).join('')}</tbody></table>`:'<p class="muted">No exact duplicates.</p>';
  const near=report.duplicates.near.length?`<table><thead><tr><th>Score</th><th>IDs</th><th>Questions</th></tr></thead><tbody>${report.duplicates.near.slice(0,80).map(p=>`<tr><td>${p.score.toFixed(2)}</td><td>${esc(p.a)} · ${esc(p.b)}</td><td>${qText(p.a)}<br>${qText(p.b)}</td></tr>`).join('')}</tbody></table>${report.duplicates.near.length>80?`<p class="muted">${report.duplicates.near.length-80} more pairs are in the exported report.</p>`:''}`:'<p class="muted">No near duplicates at this threshold.</p>';
  const grid=`<div class="qa-grid">${report.coverage.rows.map(r=>`<div class="qa-cell ${r.status}" title="${esc(r.book)}"><strong>${esc(StudioQA.shortBook(r.book))}</strong><span>${r.count}</span><small>${r.status==='ok'?'':r.status}</small></div>`).join('')}</div>`;
  const unknown=report.coverage.unknownBooks.length?`<ul class="qa-unknown">${report.coverage.unknownBooks.map(u=>`<li>“${esc(u.name)}” · ${esc(u.ids.join(', '))}</li>`).join('')}</ul>`:'<p class="muted">Every reference matched a known book.</p>';
  const quality=report.quality.length?`<table><thead><tr><th>ID</th><th>Flag</th><th>Detail</th></tr></thead><tbody>${report.quality.map(f=>`<tr><td>${esc(f.id)}</td><td>${esc(StudioQA.QUALITY_LABEL[f.kind])}</td><td>${esc(f.detail)}</td></tr>`).join('')}</tbody></table>`:'<p class="muted">No quality flags.</p>';
  $('qaBody').innerHTML=`
    <section class="panel"><div class="panel-head"><div><h2>Duplicates</h2><p>Exact matches ignore case, punctuation and spacing. Near matches use content-word similarity.</p></div></div>${exact}<h3>Near duplicates</h3>${near}</section>
    <section class="panel"><div class="panel-head"><div><h2>66-book coverage</h2><p>None means no questions. Thin means fewer than ${report.options.thinThreshold}.</p></div></div>
      <p class="muted">${66-report.coverage.zero.length} of 66 books have at least one question. ${report.coverage.zero.length} have none; ${report.coverage.thin.length} are thin.</p>
      ${grid}<h3>Unknown book names</h3>${unknown}</section>
    <section class="panel"><div class="panel-head"><div><h2>Quality</h2><p>Missing answer or reference, answer repeated in the question, and over-long questions.</p></div></div>${quality}</section>`;
}
function exportQa(kind){
  if(!lastQaReport)renderTriviaQa();
  if(!lastQaReport)return;
  const stamp=new Date().toISOString().slice(0,10);
  if(kind==='md')downloadText(`bible-trivia-qa-${stamp}.md`,StudioQA.reportMarkdown(lastQaReport,questions,'Studio question bank'),'text/markdown');
  else downloadText(`bible-trivia-qa-${stamp}.csv`,StudioQA.reportCsv(lastQaReport,questions),'text/csv');
}
['qaStatus','qaNear','qaThin','qaLong'].forEach(id=>{const el=$(id);if(el)el.addEventListener('input',()=>{if($('qaNearVal'))$('qaNearVal').textContent=Number($('qaNear').value).toFixed(2);if(activeView==='qa')renderTriviaQa()})});
if($('qaExportMd'))$('qaExportMd').onclick=()=>exportQa('md');
if($('qaExportCsv'))$('qaExportCsv').onclick=()=>exportQa('csv');
if($('qaRunBtn'))$('qaRunBtn').onclick=()=>renderTriviaQa();
