let importPresent=new Set();
let xlsxLoading=null;
/* The Excel reader (about 880 KB) is only fetched when the Import window opens, not on every visit. */
function loadXlsx(){
  if(window.XLSX)return Promise.resolve();
  if(!xlsxLoading)xlsxLoading=new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src='vendor/xlsx-0.18.5.full.min.js';
    s.onload=()=>resolve();
    s.onerror=()=>{xlsxLoading=null;s.remove();reject(new Error('The Excel reader did not load. Check your connection and try again.'))};
    document.head.appendChild(s);
  });
  return xlsxLoading;
}
function openImportDialog(){
  importRows=[];workbook=null;importPresent=new Set();$('importFile').value='';$('importSheet').innerHTML='<option>First available sheet</option>';$('importSheet').disabled=true;$('analyzeImportBtn').disabled=true;$('importResults').classList.add('hidden');$('importMessage').textContent='';$('importDialog').showModal();
  loadXlsx().catch(()=>{});
}
function closeImportDialog(){$('importDialog').close()}
function validateImport(rawRows){
  importPresent=L.importColumnsPresent(rawRows);
  return L.validateImport(rawRows,$('importStatus').value,new Set(questions.map(q=>q.id)));
}
function displayImportResults(rows){
  importRows=rows;const valid=rows.filter(r=>!r.errors.length),warnings=rows.filter(r=>r.warnings.length),blocked=rows.filter(r=>r.errors.length);
  $('importRows').textContent=rows.length;$('importValid').textContent=valid.length;$('importWarnings').textContent=warnings.length;$('importBlocked').textContent=blocked.length;
  const issueCounts={};rows.flatMap(r=>[...r.errors,...r.warnings]).forEach(x=>issueCounts[x]=(issueCounts[x]||0)+1);
  $('importSummary').innerHTML=Object.keys(issueCounts).length?Object.entries(issueCounts).map(([k,n])=>`<span>${esc(k)}: <strong>${n}</strong></span>`).join(''):'<span class="validation-ok">All rows passed validation.</span>';
  $('importPreviewBody').innerHTML=rows.slice(0,100).map(r=>`<tr><td>${r.row}</td><td><strong>${esc(r.id||'—')}</strong></td><td>${esc(r.question||'—')}</td><td>${esc(r.category)}</td><td>${esc(r.difficulty)}</td><td><span class="import-result ${r.errors.length?'blocked':r.warnings.length?'warning':'valid'}">${r.errors.length?esc(r.errors.join('; ')):r.warnings.length?esc(r.warnings.join('; ')):'Valid'}</span></td></tr>`).join('');
  $('commitImportBtn').disabled=!valid.length;$('commitImportBtn').textContent=`Import ${valid.length} Valid Question${valid.length===1?'':'s'}`;$('importResults').classList.remove('hidden');$('importMessage').textContent=rows.length>100?'Preview shows the first 100 rows. All valid rows will be imported.':'';
}
async function readSelectedFile(){
  const file=$('importFile').files[0];if(!file)return;
  $('importMessage').textContent='Reading file…';
  try{
    const ext=file.name.split('.').pop().toLowerCase();
    if(ext==='json'){const raw=JSON.parse(await file.text());displayImportResults(validateImport(Array.isArray(raw)?raw:[raw]));return}
    await loadXlsx();
    const data=await file.arrayBuffer();workbook=XLSX.read(data,{type:'array'});
    $('importSheet').innerHTML=workbook.SheetNames.map(n=>`<option>${esc(n)}</option>`).join('');$('importSheet').disabled=false;
    analyzeWorkbookSheet();
  }catch(err){$('importMessage').textContent=`Could not read file: ${err.message}`}
}
function analyzeWorkbookSheet(){if(!workbook)return;const sheet=workbook.Sheets[$('importSheet').value||workbook.SheetNames[0]];const raw=XLSX.utils.sheet_to_json(sheet,{defval:''});displayImportResults(validateImport(raw))}
async function analyzeCurrentLiveBank(){
  $('importMessage').textContent='Loading current live question bank…';
  const res=await PARTS.questions.load();
  if(res.error){$('importMessage').textContent=`Could not load live bank: ${res.error.message}`;return}
  questions=res.data;failed.delete('questions');dataChanged();
  displayImportResults(validateImport(questions));
}
const IMPORT_FIELD_NAMES={reference:'Scripture Reference',passage_text:'Passage Text',internal_notes:'Internal Notes',explanation:'Explanation',translation:'Translation',created_by:'Created By'};
function importWarningText(impact,status){
  const lines=[`Import ${impact.total} question${impact.total===1?'':'s'}?`,'',`• ${impact.added} new question${impact.added===1?'':'s'} will be added (as ${status} unless the file says otherwise).`];
  if(impact.updated){
    lines.push(`• ${impact.updated} existing question${impact.updated===1?'':'s'} will be overwritten by ID.`);
    if(impact.reviewReset)lines.push(`• ${impact.reviewReset} of them ${impact.reviewReset===1?'is':'are'} marked Reviewed now and will go back to Needs Review.`);
    if(impact.revived)lines.push(`• ${impact.revived} of them ${impact.revived===1?'is':'are'} currently Removed and will come back with the file's status.`);
    if(impact.untouched.length)lines.push(`• Left unchanged on existing questions (not in the file): ${impact.untouched.map(f=>IMPORT_FIELD_NAMES[f]).join(', ')}.`);
  }
  lines.push('','Nothing is deleted.');
  return lines.join('\n');
}
/* Writes in chunks of 200 and, if one fails, says exactly which file rows were saved and which were not. */
async function commitImport(){
  const allowed=L.IMPORT_OPTIONAL.filter(f=>!['explanation','translation','created_by'].includes(f)||hasColumn('questions',f));
  const valid=importRows.filter(r=>!r.errors.length);
  const list=L.importPayload(importRows,importPresent,allowed);
  if(!list.length)return;
  const impact=L.importImpact(importRows,idx.questionById,new Set([...importPresent].filter(f=>allowed.includes(f))));
  if(!window.confirm(importWarningText(impact,$('importStatus').value)))return;
  $('commitImportBtn').disabled=true;
  const chunks=L.chunk(list,200),rowChunks=L.chunk(valid,200);
  const written=[];let failure=null;
  for(let i=0;i<chunks.length;i++){
    $('importMessage').textContent=`Importing ${Math.min((i+1)*200,list.length)} of ${list.length}…`;
    const {error}=await db.from('questions').upsert(chunks[i],{onConflict:'id'});
    if(error){failure={index:i,error};break}
    written.push(i);
  }
  if(written.length){await refreshParts(['questions']);dataChanged()}
  if(failure){
    const done=written.length?`Saved: ${written.map(i=>`chunk ${i+1} (${L.describeRowSpan(rowChunks[i])})`).join(', ')}.`:'Nothing was saved.';
    const rest=chunks.length-failure.index-1;
    $('importMessage').textContent=`Import stopped. ${done} Failed: chunk ${failure.index+1} (${L.describeRowSpan(rowChunks[failure.index])}): ${failure.error.message}.${rest?` Not attempted: ${rest} later chunk${rest===1?'':'s'}.`:''} Importing the file again is safe: rows are matched by ID.`;
    $('commitImportBtn').disabled=false;
    return;
  }
  $('importMessage').textContent=`Imported ${list.length} questions successfully.`;
  setTimeout(()=>{closeImportDialog();showView('questions')},700);
}
function exportPublished(){const data=questions.filter(q=>q.status==='Published').map(({id,category,difficulty,question,answer,reference})=>({id,category,difficulty,question,answer,reference}));const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='questions.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage(`Exported ${data.length} published questions.`)}

[$('navImport'),$('importBtn'),$('questionsImportBtn')].forEach(b=>b.onclick=openImportDialog);
$('closeImportDialog').onclick=$('cancelImportBtn').onclick=closeImportDialog;
$('importFile').onchange=()=>{$('analyzeImportBtn').disabled=!$('importFile').files.length;if($('importFile').files.length)readSelectedFile()};
$('analyzeImportBtn').onclick=readSelectedFile;
$('importSheet').onchange=analyzeWorkbookSheet;
$('importLiveBankBtn').onclick=analyzeCurrentLiveBank;
$('commitImportBtn').onclick=commitImport;
$('exportBtn').onclick=exportPublished;
