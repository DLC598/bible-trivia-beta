function renderScriptureCoverage(){
  if(failed.has('questions')){$('coverageBars').innerHTML=failedHtml('questions');$('coverageUnparsed').textContent='';$('coverageUnparsedExamples').innerHTML='';return}
  const {counts,unparsed,examples}=L.coverageCounts(questions);
  const total=Object.values(counts).reduce((a,b)=>a+b,0);
  const max=Math.max(1,...Object.values(counts));
  $('coverageBars').innerHTML=L.COVERAGE_GROUP_ORDER.map(g=>{
    const n=counts[g];
    const pct=total?Math.round(n/total*1000)/10:0;
    const barPct=Math.round(n/max*100);
    return `<div class="coverage-row"><span class="coverage-label">${esc(g)}</span><div class="coverage-track"><span style="width:${barPct}%"></span></div><span class="coverage-count">${n} <small>(${pct}%)</small></span></div>`;
  }).join('');
  $('coverageUnparsed').textContent=unparsed
    ?`${unparsed} Published question${unparsed===1?'':'s'} had a reference that couldn't be matched to a book, and ${unparsed===1?'is':'are'} excluded from the counts above.`
    :'Every Published question\'s reference was matched to a book.';
  $('coverageUnparsedExamples').innerHTML=examples.map(e=>`<li>${esc(e)}</li>`).join('');
}
