const projectUrl='https://crmywofbrznzgxibdevr.supabase.co';
const publicKey='sb_publishable_LV4AP960e5zTc4hTwCwTaw_Ha_e2B2J';
const db=window.supabase.createClient(projectUrl,publicKey);
const L=window.StudioLogic;
const {esc,flagTypeLabel,allowedDifficulties}=L;
const $=id=>document.getElementById(id);
const categoryBanners={Doctrine:'Doctrine Banner.png',Geography:'Geography Banner.png',Gospels:'Gospels Banner.png',History:'History Banner.png',People:'People Banner.png',Writings:'Writings Banner.png'};
let feedback=[];
let questions=[];
let feedbackSummary=[];
let learningResponses=[];
let importRows=[];
let workbook=null;
let questionViews=[];
let generalFeedback=[];
let reviewFlags=[];
let duplicatePairs=[];
let questionSubmissions=[];
let visitorCounts={total:0,returning:0};
let idx=L.buildIndexes();
let priorityQueueList=[];
let signedInEmail='';
let notAdmin=false;
const failed=new Map(); // part name -> error message from its last load

function fmtDate(v){return v?new Intl.DateTimeFormat(undefined,{dateStyle:'medium'}).format(new Date(v)):''}
function showDashboard(active){$('loginView').classList.toggle('hidden',active);$('dashboardView').classList.toggle('hidden',!active)}
function setMessage(text='',isError=false){const el=$('dashboardMessage');el.textContent=text;el.classList.toggle('message-error',isError)}
function debounce(fn,ms=200){let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>fn(...a),ms)}}
function openFlagsFor(id){return L.openFlagsFor(idx,id)}
/* A number, or a dash when the data behind it failed to load (never a misleading 0). */
function shown(part,n){return failed.has(part)||notAdmin?'—':n}
function failedHtml(part){return `<div class="empty load-error">Could not load ${esc(part)}. Press Refresh to try again.</div>`}

/* ---------- Columns the Studio uses (optional ones may not exist yet; see the proposed migration) ---------- */
const COLS={
  questions:{required:['id','category','difficulty','status','question','answer','reference','tags','passage_text','internal_notes','reviewed','reviewed_at','edit_count','updated_at'],optional:['good_question_count','explanation','translation','created_by']},
  feedback_events:{required:['feedback_event_id','question_id','vote','issue_tags','comment','processing_status','submitted_at'],optional:['resolution_note','resolved_by','resolved_at']},
  general_feedback:{required:['feedback_id','message','contact_email','created_at','status'],optional:['processing_status','resolution_note','resolved_by','resolved_at']}
};
/* Columns found missing are remembered for 6 hours (or until sign-out), so the check costs extra requests only once. */
const MISSING_KEY='studioMissingColumns';
let missingCols=readMissing();
function readMissing(){try{const v=JSON.parse(localStorage.getItem(MISSING_KEY)||'null');if(v&&Date.now()-v.at<6*36e5)return v.cols||{}}catch{}return{}}
function saveMissing(){try{localStorage.setItem(MISSING_KEY,JSON.stringify({at:Date.now(),cols:missingCols}))}catch{}}
function hasColumn(table,col){return !(missingCols[table]||[]).includes(col)}
function columnsFor(table){const c=COLS[table];return[...c.required,...c.optional.filter(x=>hasColumn(table,x))]}

async function fetchPages(table,cols,apply,limit,page=1000){
  const firstSize=limit?Math.min(limit,page):page;
  const first=await apply(db.from(table).select(cols,{count:'exact'})).range(0,firstSize-1);
  if(first.error)return{error:first.error};
  let rows=first.data||[];
  const total=Math.min(first.count??rows.length,limit??Infinity);
  const step=rows.length;
  if(!step||rows.length>=total)return{data:rows};
  const starts=[];for(let s=step;s<total;s+=step)starts.push(s);
  const pages=await Promise.all(starts.map(s=>apply(db.from(table).select(cols)).range(s,Math.min(s+step,total)-1)));
  const bad=pages.find(p=>p.error);if(bad)return{error:bad.error};
  for(const p of pages)rows=rows.concat(p.data||[]);
  return{data:rows};
}
/* Reads every row (in pages, so the server's row cap never cuts the list short) and drops optional columns the database does not have yet. */
async function selectRows(table,{apply=q=>q,limit=null}={}){
  const opt=COLS[table].optional;
  for(let attempt=0;attempt<=opt.length;attempt++){
    const res=await fetchPages(table,columnsFor(table).join(','),apply,limit);
    if(!res.error)return res;
    const miss=L.missingColumnFrom(res.error,opt.filter(c=>hasColumn(table,c)));
    if(!miss)return res;
    missingCols[table]=[...new Set([...(missingCols[table]||[]),...(miss==='*'?opt:[miss])])];saveMissing();
  }
  return{error:{message:`${table}: required columns missing`}};
}
function plain(table,cols,apply=q=>q,limit=null){return()=>fetchPages(table,cols,apply,limit)}

/* ---------- Loading: each part can be refreshed on its own ---------- */
const PARTS={
  questions:{label:'questions',load:()=>selectRows('questions',{apply:q=>q.order('id')}),set:d=>questions=d}, // paged by ID (never changes), shown newest-updated first
  feedback:{label:'feedback',load:()=>selectRows('feedback_events',{apply:q=>q.order('submitted_at',{ascending:false})}),set:d=>feedback=d},
  summary:{label:'feedback insights',load:plain('feedback_question_summary','question_id,positive_count,negative_count,total_feedback'),set:d=>feedbackSummary=d},
  learning:{label:'learning responses',load:plain('learning_response_events','question_id,response',q=>q.order('learning_response_event_id')),set:d=>learningResponses=d},
  visitors:{label:'visitor analytics',load:async()=>{
    const [all,ret]=await Promise.all([db.from('app_sessions').select('session_id',{count:'exact',head:true}),db.from('app_sessions').select('session_id',{count:'exact',head:true}).gt('visit_count',1)]);
    const error=all.error||ret.error;return error?{error}:{data:{total:all.count||0,returning:ret.count||0}};
  },set:d=>visitorCounts=d},
  views:{label:'question views',load:plain('question_view_events','question_id,category'),set:d=>questionViews=d},
  general:{label:'general feedback',load:()=>selectRows('general_feedback',{apply:q=>q.order('created_at',{ascending:false}),limit:200}),set:d=>generalFeedback=d},
  flags:{label:'review flags',load:plain('question_review_flags','id,question_id,flag_type,source_ref,created_at,resolved_at',q=>q.is('resolved_at',null).order('created_at')),set:d=>reviewFlags=d},
  pairs:{label:'duplicate pairs',load:plain('question_duplicate_pairs','pair_id,question_id_a,question_id_b,signals,created_at',q=>q.eq('status','Flagged').order('created_at',{ascending:false})),set:d=>duplicatePairs=d},
  submissions:{label:'submissions',load:plain('question_submissions','submission_id,question,answer,scripture,category,difficulty,review_note,status,submitted_at,reviewed_at',q=>q.order('submitted_at',{ascending:false})),set:d=>questionSubmissions=d}
};
const partSeq={};let seqCounter=0;
/* Loads the named parts side by side. A response that arrives after a newer request for the same part is ignored. */
async function refreshParts(names){
  const mine={};names.forEach(n=>mine[n]=partSeq[n]=++seqCounter);
  const results=await Promise.all(names.map(n=>PARTS[n].load().catch(err=>({error:{message:err?.message||String(err)}}))));
  const changed=[];
  names.forEach((n,i)=>{
    if(partSeq[n]!==mine[n])return;
    const r=results[i];
    if(r.error){failed.set(n,r.error.message||'unknown error');return}
    failed.delete(n);PARTS[n].set(r.data);changed.push(n);
  });
  return changed;
}
let loadSeq=0;
async function loadData(){
  const seq=++loadSeq;
  editLogState='unknown';editLog=null;
  setMessage('Loading dashboard…');
  const adminCheck=db.rpc('is_feedback_admin').then(r=>r,()=>({error:true}));
  await refreshParts(Object.keys(PARTS));
  const admin=await adminCheck;
  if(seq!==loadSeq)return;
  notAdmin=!admin.error&&admin.data===false;
  dataChanged();
  if(notAdmin){setMessage(`You're signed in as ${signedInEmail||'this email'}, but it isn't on the Studio's admin list, so no editorial data can be shown. Ask the project owner to add it, or sign out.`,true);return}
  const errs=[...failed].map(([n,m])=>`${PARTS[n].label} (${m})`);
  setMessage(errs.length?`Some data could not be loaded: ${errs.join(' | ')}. Those figures show — until you press Refresh.`:`Loaded ${questions.length} questions and ${feedback.length} feedback items.`,errs.length>0);
  $('submissionsMessage').textContent=failed.has('submissions')?`Submissions could not be loaded: ${failed.get('submissions')}`:`Loaded ${questionSubmissions.length} submission${questionSubmissions.length===1?'':'s'}.`;
}
/* Puts changed rows from the server into memory without reloading anything else. */
function upsertLocal(list,rows,key){const pos=new Map(list.map((x,i)=>[x[key],i]));for(const r of rows){const i=pos.get(r[key]);if(i===undefined)list.unshift(r);else list[i]=r}return list}
async function refetchQuestions(ids){
  if(!ids.length)return true;
  const res=await selectRows('questions',{apply:q=>q.in('id',ids)});
  if(res.error){setMessage(`Saved, but the Studio could not re-read ${ids.join(', ')}: ${res.error.message}. Press Refresh.`,true);return false}
  upsertLocal(questions,res.data,'id');return true;
}
async function refetchOpenFlags(ids){
  if(!ids.length)return true;
  const {data,error}=await db.from('question_review_flags').select('id,question_id,flag_type,source_ref,created_at,resolved_at').is('resolved_at',null).in('question_id',ids);
  if(error){setMessage(`Review flags could not be re-read: ${error.message}. Press Refresh.`,true);return false}
  const set=new Set(ids);reviewFlags=reviewFlags.filter(f=>!set.has(f.question_id)).concat(data||[]);return true;
}

/* ---------- Rendering: only the visible view is drawn; others are redrawn when opened ---------- */
let activeView='overview';
const RENDERERS={overview:()=>renderOverview(),questions:()=>renderQuestions(),priority:()=>renderPriorityQueue(),feedback:()=>renderFeedbackView(),categories:()=>renderCategories(),coverage:()=>renderScriptureCoverage(),qa:()=>renderTriviaQa(),submissions:()=>renderQuestionSubmissions()};
const dirty=new Set(Object.keys(RENDERERS));
const byUpdatedDesc=(a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||''));
function dataChanged(){
  questions.sort(byUpdatedDesc);
  idx=L.buildIndexes({questions,reviewFlags,questionViews,learningResponses,feedback});
  priorityQueueList=L.buildPriorityItems(questions,questionSubmissions,idx);
  populateCategoryControls();
  Object.keys(RENDERERS).forEach(v=>dirty.add(v));
  updateBadges();
  renderView(activeView);
}
function renderView(name){if(!RENDERERS[name]||!dirty.has(name))return;dirty.delete(name);RENDERERS[name]()}
function updateBadges(){
  $('priorityBadge').textContent=priorityQueueList.filter(i=>i.score>0).length;
  $('reviewBadge').textContent=L.reviewQueue(questions,idx).length;
  $('feedbackBadge').textContent=feedback.filter(f=>L.triageBucket(f.processing_status)==='New').length;
  $('submissionBadge').textContent=questionSubmissions.filter(x=>x.status==='Pending').length;
  const needsDan=[...feedback.map(f=>f.processing_status),...generalFeedback.map(g=>g.processing_status??g.status)].filter(s=>L.triageBucket(s)==='Needs_Dan').length;
  if($('needsDanBadge'))$('needsDanBadge').textContent=needsDan;
}

/* ---------- Unsaved-changes guard: any way out of the editor asks first ---------- */
function editorOpen(){return !$('editorView').classList.contains('hidden')}
function leaveEditorOk(){
  if(!editorOpen()||typeof hasUnsavedChanges!=='function'||!hasUnsavedChanges())return true;
  if(!window.confirm('Discard unsaved changes to this question?'))return false;
  editorSnapshot=currentEditorValues();return true;
}
window.addEventListener('beforeunload',e=>{if(editorOpen()&&hasUnsavedChanges()){e.preventDefault();e.returnValue=''}});

function showView(name){
  if(!leaveEditorOk())return false;
  activeView=name;
  document.querySelectorAll('.view').forEach(v=>v.classList.add('hidden'));
  $(`${name}View`).classList.remove('hidden');
  document.querySelectorAll('.nav-item[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  const titles={overview:['Welcome back, Daniel','Here is what is happening with your Bible Trivia app.'],priority:['Priority Queue','Every question and pending submission, scored by what needs attention most.'],questions:['Question Bank','Add, edit, publish, retire, or import questions.'],feedback:['Feedback Review','Review reports and track each item to resolution.'],categories:['Categories','See question distribution across the app.'],coverage:['Scripture Coverage','See which parts of the Bible are over or under-represented.'],qa:['Trivia QA','Read-only duplicate, coverage and quality checks. Nothing is written.']};
  if(titles[name]){$('pageTitle').textContent=titles[name][0];$('pageSubtitle').textContent=titles[name][1]}
  document.querySelector('.sidebar').classList.remove('open');
  renderView(name);
  return true;
}
function openEditorView(){
  activeView='editor';
  document.querySelectorAll('.view').forEach(v=>v.classList.add('hidden'));
  $('editorView').classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.remove('active'));
  document.querySelector('.sidebar').classList.remove('open');
}

function questionMetrics(){
  let active=0,published=0,reviewed=0,flaggedCount=0;
  for(const q of questions){
    if(q.status==='Removed')continue;active++;
    if(q.status!=='Published')continue;published++;
    if(q.reviewed)reviewed++;
    if(idx.openFlagsById.has(q.id))flaggedCount++;
  }
  const percent=published?Math.round(reviewed/published*100):0;
  $('totalQuestionsMetric').textContent=shown('questions',active);
  $('reviewedMetric').textContent=shown('questions',reviewed);
  $('remainingMetric').textContent=shown('questions',published-reviewed);
  $('moreWorkMetric').textContent=shown('flags',flaggedCount);
  $('reviewedPercentText').textContent=failed.has('questions')?'Not loaded':`${percent}% complete`;
  $('reviewProgressText').textContent=failed.has('questions')?'Questions could not be loaded':`${reviewed} of ${published} reviewed`;
  $('reviewProgressBar').style.width=`${percent}%`;
}
function categoryCounts(){const map={};for(const q of questions){if(q.status==='Removed')continue;map[q.category]=(map[q.category]||0)+1}return map}
function populateCategoryControls(){
  const categories=[...new Set([...Object.keys(categoryBanners),...questions.map(q=>q.category).filter(Boolean)])].sort();
  const key=categories.join('|');if(populateCategoryControls.key===key)return;populateCategoryControls.key=key;
  const filter=$('questionCategoryFilter'),editor=$('questionCategory');const keepF=filter.value,keepE=editor.value;
  filter.innerHTML='<option value="all">All categories</option>'+categories.map(c=>`<option>${esc(c)}</option>`).join('');
  editor.innerHTML=categories.map(c=>`<option>${esc(c)}</option>`).join('');
  if(keepF)filter.value=keepF;if(!filter.value)filter.value='all';
  if(keepE&&categories.includes(keepE))editor.value=keepE;
}
function renderOverview(){
  questionMetrics();
  const recent=questions.filter(q=>q.status!=='Removed').sort((a,b)=>new Date(b.updated_at||0)-new Date(a.updated_at||0)).slice(0,5);
  $('recentQuestions').innerHTML=failed.has('questions')?failedHtml('questions'):recent.length?recent.map(q=>`<div class="question-row"><div><strong>${esc(q.question)}</strong><small>${esc(q.id)} · ${esc(q.category)} · ${esc(q.difficulty)}</small></div>${reviewLabel(q)}</div>`).join(''):'<div class="empty">No questions have been imported yet.</div>';
  $('recentFeedback').innerHTML=failed.has('feedback')?failedHtml('feedback'):feedback.slice(0,5).map(f=>`<div class="feedback-row"><div><strong>${esc(f.comment||((f.vote===1)?'Good question':'Needs attention'))}</strong><small>${esc(f.question_id)} · ${esc((f.issue_tags||[]).join(', ')||'No issue tag')}</small></div><span class="vote ${f.vote===1?'vote-positive':'vote-negative'}">${f.vote===1?'Positive':'Attention'}</span></div>`).join('')||'<div class="empty">No feedback yet.</div>';
  const counts=categoryCounts();
  $('categoryPreview').innerHTML=failed.has('questions')?failedHtml('questions'):Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([c,n])=>`<div class="category-pill"><strong>${esc(c)}</strong><span>${n} question${n===1?'':'s'}</span></div>`).join('')||'<div class="empty">Import the current bank to see categories.</div>';
  renderLearningAnalytics();renderAnalytics();renderGeneralFeedback();
}
function renderLearningAnalytics(){
  if(failed.has('learning')){$('learningKnewItBar').style.width='0%';$('learningOverallText').textContent='Learning responses could not be loaded. Press Refresh.';$('learningByCategory').innerHTML='';return}
  const {total,percent,byCategory}=L.learningAnalytics(learningResponses,idx.questionById);
  $('learningKnewItBar').style.width=`${percent}%`;
  $('learningOverallText').textContent=total?`${percent}% Knew It · ${100-percent}% Still Learning (${total} response${total===1?'':'s'})`:'No learning responses yet.';
  const rows=Object.entries(byCategory).sort((a,b)=>b[1].total-a[1].total);
  $('learningByCategory').innerHTML=rows.length?rows.map(([cat,d])=>{const pct=d.total?Math.round(d.knewIt/d.total*100):0;return `<div class="learning-category-row"><strong>${esc(cat)}</strong><div class="progress-track small"><span style="width:${pct}%"></span></div><small>${pct}% Knew It (${d.total})</small></div>`}).join(''):'<div class="empty">No learning responses yet.</div>';
}
function renderCategories(){const counts=categoryCounts();const categories=[...new Set([...Object.keys(categoryBanners),...Object.keys(counts)])].sort();$('categoriesGrid').innerHTML=categories.map(c=>`<article class="category-card"><h3>${esc(c)}</h3><p>${shown('questions',counts[c]||0)} question${counts[c]===1?'':'s'}</p><small>${categoryBanners[c]?'Banner connected':'No banner assigned'}</small></article>`).join('')}
function renderAnalytics(){
  $('totalVisitorsMetric').textContent=shown('visitors',visitorCounts.total);
  $('returningVisitorsMetric').textContent=shown('visitors',visitorCounts.returning);
  $('totalQuestionViewsMetric').textContent=shown('views',questionViews.length);
  const byCategory=L.countBy(questionViews.map(v=>({c:v.category||'Uncategorized'})),'c');
  const rows=[...byCategory].sort((a,b)=>b[1]-a[1]);
  $('viewsByCategory').innerHTML=failed.has('views')?failedHtml('question views'):rows.length?rows.map(([c,n])=>`<div class="category-pill"><strong>${esc(c)}</strong><span>${n} view${n===1?'':'s'}</span></div>`).join(''):'<div class="empty">No question views recorded yet.</div>';
}
function renderGeneralFeedback(){
  $('generalFeedbackList').innerHTML=failed.has('general')?failedHtml('general feedback'):generalFeedback.length?generalFeedback.map(f=>`<div class="feedback-row"><div><strong>${esc(f.message)}</strong><small>${esc(f.contact_email||'No email provided')} · ${esc(fmtDate(f.created_at))}</small></div></div>`).join(''):'<div class="empty">No feedback submitted yet.</div>';
}

$('loginForm').onsubmit=async e=>{e.preventDefault();const email=$('emailInput').value.trim();if(!email)return;$('loginMessage').textContent='Sending secure sign-in link…';const {error}=await db.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+location.pathname}});$('loginMessage').textContent=error?`Sign-in failed: ${error.message}`:'Check your email for the secure sign-in link.'};
$('sendAnnouncementBtn').onclick=async()=>{
  const message=$('announcementText').value.trim();
  if(!message){$('announcementMessage').textContent='Please enter a message before sending.';return}
  $('sendAnnouncementBtn').disabled=true;$('announcementMessage').textContent='Sending…';
  const {error}=await db.from('announcements').insert({message,created_by_email:signedInEmail});
  $('announcementMessage').textContent=error?`Could not send: ${error.message}`:'Announcement sent.';
  if(!error)$('announcementText').value='';
  $('sendAnnouncementBtn').disabled=false;
};
$('signOutBtn').onclick=async()=>{if(!leaveEditorOk())return;loadSeq++;missingCols={};saveMissing();await db.auth.signOut();showDashboard(false)};
$('refreshBtn').onclick=()=>loadData();
$('menuBtn').onclick=()=>document.querySelector('.sidebar').classList.toggle('open');
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>showView(b.dataset.view));
document.querySelectorAll('.sidebar .nav-item').forEach(b=>b.addEventListener('click',()=>{if(editorOpen())return;document.querySelectorAll('.nav-item').forEach(x=>x.classList.remove('active'));b.classList.add('active')}));
/* supabase-js v2 reports the stored session once at start-up (INITIAL_SESSION) and again on sign-in or token refresh.
   Load once per signed-in user, and outside the callback as supabase-js recommends. */
let loadedUserId=null;
db.auth.onAuthStateChange((_event,session)=>{
  showDashboard(Boolean(session));
  if(!session){loadedUserId=null;return}
  signedInEmail=session.user?.email||'';
  const uid=session.user?.id||signedInEmail;
  if(uid===loadedUserId)return;
  loadedUserId=uid;
  setTimeout(()=>loadData(),0);
});
