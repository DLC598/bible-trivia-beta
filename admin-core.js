const projectUrl='https://crmywofbrznzgxibdevr.supabase.co';
const publicKey=['sb','publishable','LV4AP960e5zTc4hTwCwTaw','Ha','e2B2J'].join('_');
const db=window.supabase.createClient(projectUrl,publicKey);
const $=id=>document.getElementById(id);
const statuses=['New','Under Review','Revision Planned','Resolved','Dismissed'];
const categoryBanners={Doctrine:'Doctrine Banner.png',Geography:'Geography Banner.png',Gospels:'Gospels Banner.png',History:'History Banner.png',People:'People Banner.png',Writings:'Writings Banner.png'};
const allowedDifficulties=['Easy','Medium','Hard'];
let feedback=[];
let questions=[];
let feedbackSummary=[];
let learningResponses=[];
let importRows=[];
let workbook=null;
let appSessions=[];
let questionViews=[];
let generalFeedback=[];
let reviewFlags=[];
let duplicatePairs=[];
function flagTypeLabel(t){return{submission:'New submission',user_feedback:'Player feedback',ai_flagged:'AI-suggested edit',duplicate:'Possible duplicate'}[t]||t}
function openFlagsFor(id){return reviewFlags.filter(f=>f.question_id===id&&!f.resolved_at)}

function esc(v=''){return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}
function fmtDate(v){return v?new Intl.DateTimeFormat(undefined,{dateStyle:'medium'}).format(new Date(v)):''}
function showDashboard(active){$('loginView').classList.toggle('hidden',active);$('dashboardView').classList.toggle('hidden',!active)}
function setMessage(text=''){$('dashboardMessage').textContent=text}
function normalizeHeader(v=''){return String(v).trim().toLowerCase().replace(/[^a-z0-9]+/g,'')}
function firstValue(row,names){const keys=Object.keys(row);for(const name of names){const key=keys.find(k=>normalizeHeader(k)===name);if(key&&row[key]!==undefined&&row[key]!==null)return String(row[key]).trim()}return''}

function showView(name){
  document.querySelectorAll('.view').forEach(v=>v.classList.add('hidden'));
  $(`${name}View`).classList.remove('hidden');
  document.querySelectorAll('.nav-item[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  const titles={overview:['Welcome back, Daniel','Here is what is happening with your Bible Trivia app.'],priority:['Priority Queue','Every question and pending submission, scored by what needs attention most.'],questions:['Question Bank','Add, edit, publish, retire, or import questions.'],feedback:['Feedback Review','Review reports and track each item to resolution.'],categories:['Categories','See question distribution across the app.'],coverage:['Scripture Coverage','See which parts of the Bible are over or under-represented.']};
  $('pageTitle').textContent=titles[name][0];$('pageSubtitle').textContent=titles[name][1];
  document.querySelector('.sidebar').classList.remove('open');
  if(name==='priority')renderPriorityQueue();
  if(name==='coverage')renderScriptureCoverage();
}

function openEditorView(){
  document.querySelectorAll('.view').forEach(v=>v.classList.add('hidden'));
  $('editorView').classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.remove('active'));
  document.querySelector('.sidebar').classList.remove('open');
}
function questionMetrics(){
  const active=questions.filter(q=>q.status!=='Removed');
  const published=active.filter(q=>q.status==='Published');
  const reviewed=published.filter(q=>q.reviewed).length;
  const remaining=published.length-reviewed;
  const openIds=new Set(reviewFlags.filter(f=>!f.resolved_at).map(f=>f.question_id));
  const flaggedCount=published.filter(q=>openIds.has(q.id)).length;
  const percent=published.length?Math.round(reviewed/published.length*100):0;
  $('totalQuestionsMetric').textContent=active.length;
  $('reviewedMetric').textContent=reviewed;
  $('remainingMetric').textContent=remaining;
  $('moreWorkMetric').textContent=flaggedCount;
  $('reviewedPercentText').textContent=`${percent}% complete`;
  $('reviewProgressText').textContent=`${reviewed} of ${published.length} reviewed`;
  $('reviewProgressBar').style.width=`${percent}%`;
  $('reviewBadge').textContent=reviewQueue().length;
  const newCount=feedback.filter(f=>f.processing_status==='New').length;
  $('feedbackBadge').textContent=newCount;
}
function categoryCounts(){const map={};questions.forEach(q=>{if(q.status==='Removed')return;map[q.category]=(map[q.category]||0)+1});return map}
function populateCategoryControls(){
  const categories=[...new Set([...Object.keys(categoryBanners),...questions.map(q=>q.category).filter(Boolean)])].sort();
  $('questionCategoryFilter').innerHTML='<option value="all">All categories</option>'+categories.map(c=>`<option>${esc(c)}</option>`).join('');
  $('questionCategory').innerHTML=categories.map(c=>`<option>${esc(c)}</option>`).join('');
}
function renderOverview(){
  questionMetrics();
  const recent=questions.filter(q=>q.status!=='Removed').sort((a,b)=>new Date(b.updated_at||0)-new Date(a.updated_at||0)).slice(0,5);
  $('recentQuestions').innerHTML=recent.length?recent.map(q=>`<div class="question-row"><div><strong>${esc(q.question)}</strong><small>${esc(q.id)} · ${esc(q.category)} · ${esc(q.difficulty)}</small></div>${reviewLabel(q)}</div>`).join(''):'<div class="empty">No questions have been imported yet.</div>';
  $('recentFeedback').innerHTML=feedback.slice(0,5).map(f=>`<div class="feedback-row"><div><strong>${esc(f.comment||((f.vote===1)?'Good question':'Needs attention'))}</strong><small>${esc(f.question_id)} · ${esc((f.issue_tags||[]).join(', ')||'No issue tag')}</small></div><span class="vote ${f.vote===1?'vote-positive':'vote-negative'}">${f.vote===1?'Positive':'Attention'}</span></div>`).join('')||'<div class="empty">No feedback yet.</div>';
  const counts=categoryCounts();
  $('categoryPreview').innerHTML=Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([c,n])=>`<div class="category-pill"><strong>${esc(c)}</strong><span>${n} question${n===1?'':'s'}</span></div>`).join('')||'<div class="empty">Import the current bank to see categories.</div>';
  renderLearningAnalytics();
}
function learningAnalytics(){
  const total=learningResponses.length;
  const knewIt=learningResponses.filter(r=>r.response==='Knew It').length;
  const percent=total?Math.round(knewIt/total*100):0;
  const byCategory={};
  learningResponses.forEach(r=>{
    const q=questions.find(item=>item.id===r.question_id);
    const cat=q?.category||'Uncategorized';
    byCategory[cat]=byCategory[cat]||{knewIt:0,total:0};
    byCategory[cat].total++;
    if(r.response==='Knew It')byCategory[cat].knewIt++;
  });
  return{total,knewIt,percent,byCategory};
}
function renderLearningAnalytics(){
  const {total,knewIt,percent,byCategory}=learningAnalytics();
  $('learningKnewItBar').style.width=`${percent}%`;
  $('learningOverallText').textContent=total?`${percent}% Knew It · ${100-percent}% Still Learning (${total} response${total===1?'':'s'})`:'No learning responses yet.';
  const rows=Object.entries(byCategory).sort((a,b)=>b[1].total-a[1].total);
  $('learningByCategory').innerHTML=rows.length?rows.map(([cat,d])=>{const pct=d.total?Math.round(d.knewIt/d.total*100):0;return `<div class="learning-category-row"><strong>${esc(cat)}</strong><div class="progress-track small"><span style="width:${pct}%"></span></div><small>${pct}% Knew It (${d.total})</small></div>`}).join(''):'<div class="empty">No learning responses yet.</div>';
}
function renderCategories(){const counts=categoryCounts();const categories=[...new Set([...Object.keys(categoryBanners),...Object.keys(counts)])].sort();$('categoriesGrid').innerHTML=categories.map(c=>`<article class="category-card"><h3>${esc(c)}</h3><p>${counts[c]||0} question${counts[c]===1?'':'s'}</p><small>${categoryBanners[c]?'Banner connected':'No banner assigned'}</small></article>`).join('')}
function renderAnalytics(){
  const totalVisitors=appSessions.length;
  const returningVisitors=appSessions.filter(s=>(s.visit_count||0)>1).length;
  const totalViews=questionViews.length;
  $('totalVisitorsMetric').textContent=totalVisitors;
  $('returningVisitorsMetric').textContent=returningVisitors;
  $('totalQuestionViewsMetric').textContent=totalViews;
  const byCategory={};
  questionViews.forEach(v=>{const cat=v.category||'Uncategorized';byCategory[cat]=(byCategory[cat]||0)+1});
  const rows=Object.entries(byCategory).sort((a,b)=>b[1]-a[1]);
  $('viewsByCategory').innerHTML=rows.length?rows.map(([c,n])=>`<div class="category-pill"><strong>${esc(c)}</strong><span>${n} view${n===1?'':'s'}</span></div>`).join(''):'<div class="empty">No question views recorded yet.</div>';
}
function renderGeneralFeedback(){
  $('generalFeedbackList').innerHTML=generalFeedback.length?generalFeedback.map(f=>`<div class="feedback-row"><div><strong>${esc(f.message)}</strong><small>${esc(f.contact_email||'No email provided')} · ${esc(fmtDate(f.created_at))}</small></div></div>`).join(''):'<div class="empty">No feedback submitted yet.</div>';
}
function renderAll(){populateCategoryControls();renderOverview();renderQuestions();renderFeedback();renderFeedbackInsights();renderCategories();renderAnalytics();renderGeneralFeedback();renderPriorityQueue();renderScriptureCoverage()}

async function loadData(){
  setMessage('Loading dashboard…');
  const [qRes,fRes,fsRes,lrRes,asRes,qvRes,gfRes,rfRes,dpRes]=await Promise.all([
    db.from('questions').select('*').order('updated_at',{ascending:false}).limit(5000),
    db.from('feedback_events').select('feedback_event_id,question_id,vote,issue_tags,comment,app_version,question_version,processing_status,submitted_at').order('submitted_at',{ascending:false}).limit(1000),
    db.from('feedback_question_summary').select('*').limit(5000),
    db.from('learning_response_events').select('learning_response_event_id,question_id,response,submitted_at').order('submitted_at',{ascending:false}).limit(5000),
    db.from('app_sessions').select('session_id,visit_count').limit(20000),
    db.from('question_view_events').select('question_id,category').limit(20000),
    db.from('general_feedback').select('feedback_id,message,contact_email,created_at,status').order('created_at',{ascending:false}).limit(200),
    db.from('question_review_flags').select('id,question_id,flag_type,source_ref,created_at,resolved_at').limit(10000),
    db.from('question_duplicate_pairs').select('*').eq('status','Flagged').order('created_at',{ascending:false}).limit(2000)
  ]);
  questions=qRes.error?[]:(qRes.data||[]);feedback=fRes.error?[]:(fRes.data||[]);
  feedbackSummary=fsRes.error?[]:(fsRes.data||[]);learningResponses=lrRes.error?[]:(lrRes.data||[]);
  appSessions=asRes.error?[]:(asRes.data||[]);questionViews=qvRes.error?[]:(qvRes.data||[]);
  generalFeedback=gfRes.error?[]:(gfRes.data||[]);reviewFlags=rfRes.error?[]:(rfRes.data||[]);
  duplicatePairs=dpRes.error?[]:(dpRes.data||[]);
  const errors=[qRes.error?.message,fRes.error?.message,fsRes.error?.message,lrRes.error?.message,asRes.error?.message,qvRes.error?.message,gfRes.error?.message,rfRes.error?.message,dpRes.error?.message].filter(Boolean);
  setMessage(errors.length?`Some data could not be loaded: ${errors.join(' | ')}`:`Loaded ${questions.length} questions and ${feedback.length} feedback items.`);
  renderAll();
  await loadQuestionSubmissions();
}

$('loginForm').onsubmit=async e=>{e.preventDefault();const email=$('emailInput').value.trim();if(!email)return;$('loginMessage').textContent='Sending secure sign-in link…';const {error}=await db.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+location.pathname}});$('loginMessage').textContent=error?`Sign-in failed: ${error.message}`:'Check your email for the secure sign-in link.'};
$('sendAnnouncementBtn').onclick=async()=>{
  const message=$('announcementText').value.trim();
  if(!message){$('announcementMessage').textContent='Please enter a message before sending.';return}
  $('sendAnnouncementBtn').disabled=true;$('announcementMessage').textContent='Sending…';
  const {data:{session}}=await db.auth.getSession();
  const {error}=await db.from('announcements').insert({message,created_by_email:session?.user?.email||''});
  $('announcementMessage').textContent=error?`Could not send: ${error.message}`:'Announcement sent.';
  if(!error)$('announcementText').value='';
  $('sendAnnouncementBtn').disabled=false;
};
$('signOutBtn').onclick=async()=>{await db.auth.signOut();showDashboard(false)};
$('refreshBtn').onclick=loadData;
$('menuBtn').onclick=()=>document.querySelector('.sidebar').classList.toggle('open');
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>showView(b.dataset.view));
document.querySelectorAll('.sidebar .nav-item').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.nav-item').forEach(x=>x.classList.remove('active'));b.classList.add('active')}));
db.auth.onAuthStateChange((_event,session)=>{showDashboard(Boolean(session));if(session)loadData()});
(async()=>{const {data:{session}}=await db.auth.getSession();showDashboard(Boolean(session));if(session)loadData()})();
