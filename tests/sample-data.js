/* SAMPLE DATA ONLY. Made-up rows shaped like the Studio's tables, for the tests and the preview.
   "full" mirrors the row counts in the Dec 27 brief so request and byte counts are realistic; "preview" is a small labelled set. */
(function(root){
'use strict';
const CATS=['Doctrine','Geography','Gospels','History','People','Writings'];
const REFS=['Genesis 1:1','Exodus 3:10','Joshua 6:20','1 Samuel 17:49','Psalm 23:1','Proverbs 3:5','Isaiah 53:5','Jonah 1:17','Matthew 5:3','Mark 1:9','Luke 2:7','John 11:35','Acts 2:4','Romans 8:28','Ephesians 2:8','Hebrews 11:1','Revelation 21:4','Bel 1:1'];
const LOREM='In the beginning was the Word and the Word was with God and grace and truth came through him and the light shines in the darkness and the darkness has not overcome it ';
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
function text(r,min,max){const n=Math.floor(min+r()*(max-min));let t='';while(t.length<n)t+=LOREM;return t.slice(0,n).trim()}
function iso(daysAgo){return new Date(Date.UTC(2026,11,27)-daysAgo*864e5).toISOString()}

function build(size='full'){
  const r=rng(size==='full'?7:11);
  const counts=size==='full'?{pub:1050,draft:483,removed:437,flags:1597,open:19,views:280,learning:103,feedback:55,sessions:23,subs:4,general:12,pairs:3,titus:6}
                            :{pub:24,draft:8,removed:3,flags:20,open:6,views:60,learning:30,feedback:10,sessions:9,subs:2,general:4,pairs:1,titus:3};
  const questions=[];let n=0;
  const mk=(status,i)=>{
    n++;const cat=CATS[n%6];const id=`BTQ-${String(size==='full'?n:90000+n).padStart(5,'0')}`;
    const hasRef=r()>0.06,hasPassage=r()>0.12;
    return{id,category:cat,difficulty:['Easy','Medium','Hard'][n%3],status,
      question:`SAMPLE question ${n}: ${text(r,40,110)}?`,answer:`Sample answer ${n}`,
      reference:hasRef?REFS[n%REFS.length]:null,tags:['sample',cat.toLowerCase()],
      passage_text:hasPassage?text(r,120,320):null,internal_notes:r()>0.7?text(r,20,80):null,
      reviewed:status==='Published'&&r()>0.35,reviewed_at:null,needs_more_work:false,edit_count:Math.floor(r()*3),
      good_question_count:Math.floor(r()*5),updated_at:iso(Math.floor(r()*200)),created_at:iso(300),
      explanation:null,translation:'ESV',created_by:null};
  };
  for(let i=0;i<counts.pub;i++)questions.push(mk('Published',i));
  for(let i=0;i<counts.draft;i++){const q=mk('Draft',i);if(i<counts.titus){q.created_by='Titus';q.explanation='Sample context note written for the preview.'}questions.push(q)}
  for(let i=0;i<counts.removed;i++)questions.push(mk('Removed',i));
  questions.filter(q=>q.reviewed).forEach(q=>q.reviewed_at=iso(10));
  const pub=questions.filter(q=>q.status==='Published');
  const types=['user_feedback','ai_flagged','duplicate','submission'];
  const reviewFlags=[];
  for(let i=0;i<counts.flags;i++){const q=pub[i%pub.length];reviewFlags.push({id:i+1,question_id:q.id,flag_type:types[i%4],source_ref:null,created_at:iso(30-i%30),resolved_at:i<counts.open?null:iso(5)})}
  const views=[];for(let i=0;i<counts.views;i++){const q=pub[Math.floor(r()*pub.length)];views.push({question_view_event_id:i+1,question_id:q.id,category:q.category,anonymous_session_id:'sample-session',viewed_at:iso(i%20)})}
  const learning=[];for(let i=0;i<counts.learning;i++){const q=pub[Math.floor(r()*pub.length)];learning.push({learning_response_event_id:`lr-${i}`,question_id:q.id,response:r()>0.4?'Knew It':'Still Learning',anonymous_session_id:'sample-session',submitted_at:iso(i%20)})}
  const statuses=['New','New','Under Review','Resolved','Dismissed','Titus_Resolved','Needs_Dan','Titus_In_Progress','open','resolved'];
  const feedback=[];for(let i=0;i<counts.feedback;i++){const q=pub[i*7%pub.length];const st=statuses[i%statuses.length];feedback.push({feedback_event_id:`fb-${i}`,question_id:q.id,vote:i%3?-1:1,issue_tags:i%3?['Answer']:[],comment:i%2?`Sample player comment ${i}`:null,app_version:'2.0',question_version:1,processing_status:st,submitted_at:iso(i),anonymous_session_id:'sample-session',
    resolution_note:['Titus_Resolved','Needs_Dan'].includes(st)?(st==='Needs_Dan'?'Titus: the answer may be disputed; leaving for Dan.':'Titus: corrected the answer wording to match the ESV.'):null,resolved_by:['Titus_Resolved','Needs_Dan'].includes(st)?'Titus':null,resolved_at:['Titus_Resolved','Needs_Dan'].includes(st)?iso(1):null})}
  const editLog=[];
  feedback.filter(f=>f.processing_status==='Titus_Resolved').forEach((f,i)=>{const q=questions.find(x=>x.id===f.question_id);const before=q.answer;q.answer=`${before} (corrected)`;editLog.push({id:i+1,question_id:q.id,feedback_id:f.feedback_event_id,changed_by:'Titus',diff_json:{answer:{before,after:q.answer}},reason:'Player reported the answer wording',created_at:iso(1)})});
  const summaryMap={};feedback.forEach(f=>{const s=summaryMap[f.question_id]||(summaryMap[f.question_id]={question_id:f.question_id,positive_count:0,negative_count:0,total_feedback:0,tagged_count:0,comment_count:0,latest_activity:f.submitted_at});s.total_feedback++;if(f.vote===1)s.positive_count++;else s.negative_count++});
  const sessions=[];for(let i=0;i<counts.sessions;i++)sessions.push({session_id:`sample-session-${i}`,visit_count:1+(i%3===0?2:0),first_seen:iso(40),last_seen:iso(i)});
  const general=[];for(let i=0;i<counts.general;i++)general.push({feedback_id:`gf-${i}`,message:`Sample general message ${i}: love the app.`,contact_email:i%2?null:`reader${i}@example.org`,created_at:iso(i*2),status:'new',processing_status:['New','Needs_Dan','Titus_Resolved','New'][i%4],resolution_note:null,resolved_by:null,resolved_at:null});
  const subs=[];for(let i=0;i<counts.subs;i++)subs.push({submission_id:`sub-${i}`,question:`Sample submitted question ${i}?`,answer:`Sample answer ${i}`,scripture:'Luke 2:7',category:'Gospels',difficulty:'Easy',review_note:null,status:'Pending',submitted_at:iso(i),reviewed_at:null,anonymous_session_id:'sample-session'});
  const pairs=[];for(let i=0;i<counts.pairs;i++)pairs.push({pair_id:`pair-${i}`,question_id_a:pub[i*2].id,question_id_b:pub[i*2+1].id,signals:{same_reference:true,question_similarity:.82,answer_similarity:.9},status:'Flagged',created_at:iso(i)});
  return{questions,question_review_flags:reviewFlags,question_view_events:views,learning_response_events:learning,feedback_events:feedback,feedback_question_summary:Object.values(summaryMap),
    app_sessions:sessions,general_feedback:general,question_submissions:subs,question_duplicate_pairs:pairs,question_edit_log:editLog,announcements:[]};
}
/* Stand-ins for the database functions the Studio calls. */
function rpcs(){
  return{
    is_feedback_admin:()=>true,
    mark_question_reviewed:({p_question_id},t)=>{const q=t.questions.find(x=>x.id===p_question_id);if(!q)throw new Error('not found');q.reviewed=true;q.reviewed_at=new Date().toISOString();t.question_review_flags.forEach(f=>{if(f.question_id===p_question_id&&!f.resolved_at)f.resolved_at=new Date().toISOString()});return null},
    scan_for_duplicates:()=>0,
    dismiss_duplicate_pair:({p_pair_id},t)=>{const p=t.question_duplicate_pairs.find(x=>x.pair_id===p_pair_id);if(p)p.status='Dismissed';return null},
    confirm_duplicate_pair:({p_pair_id,p_survivor_id},t)=>{const p=t.question_duplicate_pairs.find(x=>x.pair_id===p_pair_id);if(!p)throw new Error('pair not found');p.status='Confirmed';const other=p.question_id_a===p_survivor_id?p.question_id_b:p.question_id_a;const q=t.questions.find(x=>x.id===other);if(q)q.status='Removed';return null}
  };
}
const api={build,rpcs};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SampleData=api;
})(typeof window!=='undefined'?window:globalThis);
