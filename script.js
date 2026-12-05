(function(){
const DAY=864e5, KEY='course-audit-demo-v4';
const CRITERIA=['Search on Dell Learning works','Course Description (PDF) works','Enrollment works','Launch URL works',
  'Course launches on first attempt','No error page','No access denied','Completion recorded'];
// the same criteria worded as the problem, for places that list what failed (a criterion answered No)
const CRIT_PROBLEM=['Not found in Dell Learning search','Course Description (PDF) not working','Enrollment fails','Launch URL not working',
  "Doesn't launch on first attempt",'Error page appears','Access denied','Completion not recorded'];

const answers=i=>i<3?['Yes','N/A','No']:['Yes','No']; // only H–J can be N/A
// the team a case is assigned to after it is escalated; each has its own notes column in the SELM sheet
const STAKEHOLDERS=['Team A','Team B','Team C','Team D']; // the starting list; teams can be added, renamed and hidden
// each team gets a "<team> Notes" column in the SELM sheet; a renamed team keeps its column name
const TEAM_NOTES={};
const teamRecs=()=>S.teams||(S.teams=STAKEHOLDERS.map(name=>({name,hidden:false})));
const allTeams=()=>teamRecs().map(x=>x.name), activeTeams=()=>teamRecs().filter(x=>!x.hidden).map(x=>x.name);
const teamNorm=v=>String(v??'').replace(/\s+/g,' ').trim(), findTeam=v=>allTeams().find(x=>impKey(x)===impKey(v));
// the placeholder names used before, renamed in saved data
const OLD_STAKEHOLDERS={'Stakeholder 1':'Team A','Stakeholder 2':'Team B','Stakeholder 3':'Team C'};
// where the stakeholder is with the fix, as the auditors hear it; it goes to the SELM export
// Cloud and Converged Infrastructure were one domain by mistake; saved courses are split by their name
const splitCloudCI=name=>/cloud|apex/i.test(name||'')?'Cloud':'Converged Infrastructure';
const domSel=(id,cur)=>`<select id="${id}"><option value=""${cur?'':' selected'}>Choose a category</option>${withCur(DOMAINS,cur).map(d=>`<option${d===cur?' selected':''}>${esc(d)}</option>`).join('')}</select>`;
// lists an admin can change on the Admin page; the data keeps their order and which ones are hidden
const LIST_DEFAULTS={domains:['Big Data','Cloud','Converged Infrastructure','Data Protection','Networking','Storage','Servers'],
  categories:['Content','Edutube','Course Setup','Learning Plan Setup','Pricing','CD PDF','IT issue','Other'],
  audiences:['Partner','DSP','Customer','Tailored','TD'],shStatus:['In Progress','Resolved','Discontinue Course']};
const listRecs=k=>k==='teams'?teamRecs():((S.lists=S.lists||{})[k]||(S.lists[k]=LIST_DEFAULTS[k].map(name=>({name,hidden:false}))));
const listAll=k=>listRecs(k).map(x=>x.name), listActive=k=>listRecs(k).filter(x=>!x.hidden).map(x=>x.name);
// the names that can be picked, refreshed whenever the lists change
let DOMAINS=[],CATS=[],AUDIENCES=[],SH_STATUS=[];
function syncLists(){DOMAINS=listActive('domains');CATS=listActive('categories');AUDIENCES=listActive('audiences');SH_STATUS=listActive('shStatus')}
// a hidden value that is already picked stays in its dropdown
const withCur=(list,...cur)=>[...list,...cur.flat().filter(x=>x&&!list.includes(x))];
const USERS=[
  {id:'u1',name:'Rick',role:'Auditor',admin:true},
  {id:'u2',name:'Calvin',role:'Auditor'},
  {id:'u3',name:'Gary',role:'SELM'},
  {id:'u5',name:'Jocelyn',role:'SELM'},
  {id:'u4',name:'Eddy',role:'Course Owner'}];
// earlier demo names, renamed in saved data so case ownership and history carry over
const OLD_NAMES={'Alex Tan':'Rick','Priya Nair':'Calvin','Sam Wong':'Gary','Mei Lin':'Jocelyn','Jordan Lee':'Eddy'};
const PV_RES='Pending Verification - Resolved', PV_DIS='Pending Verification - Discontinued', CLOSED='Closed / Archived';
const WORKING=['Escalated','In Progress','Retest Failed'];
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const STAGES=[['all','All'],['audit','Pending audit'],['issues','Non-compliant'],['verify','Ready to revalidate'],['healthy','Compliant'],['disc','Discontinued']];

let S, view={name:'dashboard'}, user=null, filter='all', myF=false, catFilter='', csF='', domainF='', asgF='', labF=false, tkF='', auditedF='', openRecs=new Set(), rejecting=null, search='', histQ='', rptFrom, rptTo, draft=null, page=1, rowTotal=0;

/* ---------- helpers ---------- */
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const fmtD=t=>{if(!t)return '—';const d=new Date(t);return `${pad(d.getMonth()+1)}-${pad(d.getDate())}-${d.getFullYear()}`};
const fmtDT=t=>{const d=new Date(t);return `${fmtD(t)} ${pad(d.getHours())}:${pad(d.getMinutes())}`};
const toInput=t=>{const d=new Date(t);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const fromInput=s=>s?new Date(s+'T00:00:00').getTime():null;
const dayStart=t=>{const d=new Date(t);d.setHours(0,0,0,0);return d.getTime()};
const daysSince=t=>Math.floor((dayStart(Date.now())-dayStart(t))/DAY);
const week=t=>t?`${MONTHS[new Date(t).getMonth()]}_Wk${Math.ceil(new Date(t).getDate()/7)}`:'TBD';
const audList=s=>String(s||'').split(',').map(x=>x.trim()).filter(Boolean);
const course=id=>S.courses.find(c=>c.id===id);
const ticket=id=>S.tickets.find(t=>t.id===id);
const ticketsOf=cid=>S.tickets.filter(t=>t.courseId===cid);
const openOf=cid=>ticketsOf(cid).filter(t=>t.status!==CLOSED);
// two 7-day clocks: raised -> escalated, then escalated -> fix date set
const slaFrom=t=>t.status==='New'?t.slaStart||t.createdAt:(t.status==='Escalated'||t.status==='Retest Failed')&&!t.fixDate?t.escalatedAt:null;
const isOverdue=t=>{const s=slaFrom(t);return !!s&&Date.now()-s>7*DAY};
// a course waiting for audit has 30 days, counted from when it was added or restored; older data may also say it was queued for re-audit
const pendingSince=c=>Math.max(c.createdAt||0,...S.logs.filter(l=>l.courseId===c.id&&['Course registered','Course restored','Re-audit queued'].includes(l.action)).map(l=>l.ts));
const AUDIT_DAYS=180;
// a Healthy course whose last full audit is over 180 days old goes back to Pending audit for a re-audit
const REAUDIT_DAYS=180, dueReaudit=c=>c.health==='Healthy'&&c.auditorStatus==='Completed'&&!!c.lastAudited&&daysSince(c.lastAudited)>REAUDIT_DAYS&&!openOf(c.id).length;
const auditLate=c=>stage(c)==='audit'&&!dueReaudit(c)&&Date.now()-pendingSince(c)>AUDIT_DAYS*DAY;
function auditFlag(c){if(stage(c)!=='audit')return '';if(dueReaudit(c))return `<span class="aud-sla">Re-audit due · last audited ${daysSince(c.lastAudited)}d ago</span>`;const d=daysSince(pendingSince(c));
  if(auditLate(c))return `<span class="aud-sla late">${d}d not audited</span>`;
  return `<span class="aud-sla">${AUDIT_DAYS-d>0?`${AUDIT_DAYS-d}d left to audit`:'Last day to audit'}</span>`}
// a Healthy course whose latest audit had cases cancelled instead of fixed says so, until the next audit
const fullAudits=c=>S.audits.filter(a=>a.courseId===c.id&&a.note!==REVERIFY);
function cancelFlag(c){if(stage(c)!=='healthy')return '';const last=S.audits.filter(a=>a.courseId===c.id&&a.note!==REVERIFY).sort((a,b)=>b.date-a.date)[0];
  const n=last?S.tickets.filter(t=>t.auditId===last.id&&t.closedAs==='Cancelled').length:0;return n?`<span class="aud-sla cancelled">${n} case${n>1?'s':''} cancelled</span>`:''}
// fix date tracking: how often it moved and whether it was missed
const movesOf=t=>S.logs.filter(l=>l.ticketId===t.id&&l.action==='Fix date changed').length;
const etaMissed=t=>t.fixDate&&WORKING.includes(t.status)?Math.max(0,daysSince(t.fixDate)):0;
const tkFlag=t=>isOverdue(t)?slaLate(t):etaMissed(t)?`ETA missed ${etaMissed(t)}d`:'';
const slaLate=t=>`${daysSince(slaFrom(t))}d ${t.status==='New'?'not escalated':'no fix date'}`;
function slaLeft(t){const s=slaFrom(t);if(!s||isOverdue(t))return '';const d=7-daysSince(s),what=t.status==='New'?'to escalate':'to set a fix date';return d>0?`${d}d left ${what}`:`last day ${what}`}
const isAdmin=()=>!!user?.admin, roleText=u=>u.role+(u.admin?' · Admin':'');
const isAud=()=>user.role==='Auditor', isSelm=()=>user.role==='SELM', isOwner=()=>user.role==='Course Owner';
// SELMs and auditors can both work on cases; a case belongs to whoever escalated it, and others can only view it or take it over
const canWork=()=>isSelm()||isAud();
const mine=t=>!t.escalatedBy||t.escalatedBy===user.name;
// active courses that look like the same one: same code, or the same name ignoring case and extra spaces
const INVISIBLE=/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u200B-\u200F\u2060-\u2064\uFEFF]/g;
const normName=s=>String(s||'').replace(INVISIBLE,'').trim().replace(/\s+/g,' ').toLowerCase();
// a course code copied from elsewhere can carry hidden characters, odd dashes or extra spaces; these must not make it look like a new code
const cleanCode=v=>String(v??'').replace(INVISIBLE,'').normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g,'-').replace(/\s+/g,' ').trim().toUpperCase(); // course codes are always upper case, as in the Master File
const codeKey=v=>cleanCode(v).toLowerCase();
// a team's card shows the letter that tells it apart: Team A shows A, not T
const teamInitial=n=>(n.replace(/\bteam\b/ig,'').trim()||n)[0].toUpperCase();
const sameCourses=c=>S.courses.filter(x=>x.id!==c.id&&x.health!=='Discontinued'&&(codeKey(x.code)===codeKey(c.code)||normName(x.name)===normName(c.name)));
const readyToVerify=c=>{const o=openOf(c.id);return o.length>0&&o.every(t=>t.status===PV_RES||t.status===PV_DIS)};

function stage(c){
  if(c.health==='Discontinued')return 'disc';
  if(dueReaudit(c))return 'audit';
  if(c.auditorStatus==='Pending'||c.lockedBy&&c.auditorStatus!=='Completed')return 'audit';
  if(openOf(c.id).length)return readyToVerify(c)?'verify':'issues';
  return 'healthy';
}
function nextStep(c){
  const st=stage(c), o=openOf(c.id);
  if(st==='audit'){
    if(c.lockedBy&&c.lockedBy!==user.name)return [`Being audited by ${c.lockedBy}`,false];
    if(c.lockedBy)return ['Finish your audit',true];
    return isAud()?[dueReaudit(c)?'Re-audit':'Start audit',true]:['Waiting for auditor',false];
  }
  if(st==='issues'){const n=o.filter(t=>t.status==='New'||WORKING.includes(t.status)).length, v=o.length-n;
    if(isAud()&&v)return [`${v} case${v>1?'s':''} to verify`,true];
    const m=o.filter(t=>t.status==='New'||WORKING.includes(t.status)&&mine(t)).length;
    return canWork()&&m?[`${m} case${m>1?'s':''} to handle`,true]:['In progress',false]}
  if(st==='verify')return isAud()?['Verify fixes',true]:['Waiting for auditor',false];
  if(st==='healthy')return [`Audited ${daysSince(c.lastAudited)}d ago`,false];
  return ['Archived',false];
}
function tone(s){
  return ({'Healthy':'t-ok','Passed':'t-ok','Completed':'t-ok',[CLOSED]:'t-gray',
    'Unhealthy':'t-bad','Failed':'t-bad','Retest Failed':'t-bad',
    'Pending Audit':'t-warn','Pending':'t-warn','New':'t-warn',
    'Escalated':'t-info','In Progress':'t-acc','Ready to revalidate':'t-pv',[PV_RES]:'t-pv',[PV_DIS]:'t-pv','Discontinued':'t-gray'})[s]||'t-gray';
}
// saved data keeps Healthy / Unhealthy; on screen and in files they read as audit terms
const HEALTH_TEXT={'Healthy':'Compliant','Unhealthy':'Non-compliant'}, showH=s=>HEALTH_TEXT[s]||s;
const pill=s=>`<span class="pill ${tone(s)}">${esc(showH(s))}</span>`;
const healthLabel=c=>stage(c)==='verify'?'Ready to revalidate':dueReaudit(c)?'Pending Audit':c.health;
const shortStatus=s=>({[PV_RES]:'Verify fix',[PV_DIS]:'Verify cancel'})[s]||s;

function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}}
function load(){try{let v=localStorage.getItem(KEY);if(!v)return null;
  for(const [o,n] of Object.entries(OLD_NAMES))v=v.split(JSON.stringify(o)).join(JSON.stringify(n));
  // "ticket" is now called "case": TKT-1001 → CASE-1001, "Ticket closed" → "Case closed" in saved ids, actions and details
  // (the "tickets" key itself stays, so the lookahead skips it)
  v=v.replace(/TKT-/g,'CASE-').replace(/\b([Tt])icket(s?)\b(?!":)/g,(m,t,s)=>(t==='T'?'Case':'case')+s);
  return JSON.parse(v)}catch(e){return null}}
function fresh(){S={courses:[],audits:[],tickets:[],logs:[],imports:[],seq:{t:1001,a:1,c:1,l:1}};syncLists();save()}

/* ---------- shell ---------- */
let openHist=new Set(), openEdits=new Set(); // courses whose older audits are unfolded; audits whose criteria edits are listed
let animTree=false, animatedFor=null, enterAnim=true, rowAnim=true, flashId=null, impFlash=null, impPending=null, editingT=null; // editingT: case whose SELM form is open
// demo sign-in: choose a user, no password. A real sign-in belongs on the server
const LOGIN_KEY='course-audit-demo-login';
function vLogin(){return `<form class="login" id="loginForm" novalidate>
  <div class="login-h"><h1>Course Audit Central</h1><p class="muted">Sign in to continue</p></div>
  <fieldset class="login-users"><legend>Choose your account</legend>
    ${USERS.map(u=>`<label class="login-user"><input type="radio" name="loginUser" value="${u.id}"><span class="login-name">${esc(u.name)}</span><span class="login-role">${esc(roleText(u))}</span></label>`).join('')}</fieldset>
  <span class="err" id="loginErr"></span>
  <button type="submit" class="btn primary login-go">Sign in</button>
  <p class="muted small login-note">Demo sign-in: no password is needed, and it does not protect the data.</p></form>`}
function render(){
  document.body.classList.toggle('signed-out',!user);
  if(!user){$('#who').innerHTML='';$('#tabs').innerHTML='';$('#view').innerHTML=vLogin();return}
  $('#who').innerHTML=`<span class="who-me"><b>${esc(user.name)}</b><span>${esc(roleText(user))}</span></span><button class="btn sm" data-a="signOut">Sign out</button>`;
  if(editingT&&mine(ticket(editingT)))stashForm(editingT);
  if(view.name==='course'){animTree=animatedFor!==view.id;animatedFor=view.id}else{animTree=false;animatedFor=null}
  const cur=view.name==='course'?'courses':view.name==='auditor'?'team':view.name;
  if(view.name==='admin'&&!isAdmin())view={name:'dashboard'};
  $('#tabs').innerHTML=[['dashboard','Dashboard'],['courses','Courses'],['team','Team'],...(isAdmin()?[['admin','Admin']]:[])] // History tab hidden for now; vHistory() is kept
    .map(([k,l])=>`<button class="tab" data-a="go" data-id="${k}" aria-current="${cur===k}">${l}</button>`).join('');
  $('#view').innerHTML=({courses:vCourses,course:vCourse,dashboard:vDash,history:vHistory,team:vTeam,auditor:vAuditor,admin:vAdmin})[view.name]();
  if(view.name==='course'&&draft)renderIssues();
  if(enterAnim){const v=$('#view');v.classList.remove('enter');void v.offsetWidth;v.classList.add('enter');enterAnim=false}
  rowAnim=false;flashId=null;impFlash=null;
  if(animTree)setTimeout(()=>$('#tree')?.classList.remove('anim'),1600);
  paintFocus();
}
// focus view: the case card itself moves into a large panel and back, so forms keep what was typed and every action works as usual;
// its place on the page is held, and a redraw simply moves the fresh card in again
let focusT=null;
function paintFocus(){
  const host=$('#focusHost');if(!host)return;
  const card=focusT&&document.querySelector(`#view .tk[data-tid="${focusT}"]`);
  if(!card){focusT=null;host.innerHTML='';return}
  const c=course(ticket(focusT).courseId);
  if(!host.firstChild)host.innerHTML=`<div class="fc-back" data-a="unfocusT"></div><div class="fc-box" role="dialog" aria-modal="true"><div class="fc-head"><span class="fc-course"></span><button type="button" class="x" data-a="unfocusT" aria-label="Close">×</button></div><div class="fc-body"></div></div>`;
  host.querySelector('.fc-course').innerHTML=`<span class="mono muted">${esc(c.code)}</span> ${esc(c.name)}`;
  card.parentElement.style.minHeight=card.offsetHeight+'px';
  host.querySelector('.fc-body').replaceChildren(card);
}
function closeFocus(){
  const id=focusT,host=$('#focusHost'),card=host?.querySelector('.tk');focusT=null;if(!id)return;
  const slot=document.querySelector(`#view [data-slot="${id}"]`);
  if(slot&&card){slot.style.minHeight='';slot.appendChild(card)}
  host.innerHTML='';
}
let draftStart='', leaveNext=null;
function leaveGuard(next,sameCourse){if(!draft||sameCourse||JSON.stringify(draft)===draftStart)return false;leaveNext=next;
  openModal(`<div class="ov-h"><h3>Leave this audit?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">What you entered in this audit hasn't been submitted and will be lost.</p></div>
    <div class="ov-f"><button class="btn" data-a="close">Keep auditing</button><button class="btn danger" data-a="leaveAudit">Leave audit</button></div>`);return true}
function go(name,id){
  if(leaveGuard(()=>go(name,id),name==='course'&&id===draft?.courseId))return;
  // leaving the page abandons an unfinished audit: the course goes back to how it was and the next audit starts fresh
  if(draft&&!(name==='course'&&id===draft.courseId)){const c=course(draft.courseId);if(c){c.lockedBy=null;c.lockedAt=null;if(!draft.re)c.auditorStatus='Pending'}draft=null;save()}
  if(editingT)stashForm(editingT);
  closeFocus();view={name,id};editingT=null;assigning=null;escPick=null;commenting=null;enterAnim=true;rowAnim=true;render();window.scrollTo(0,0)}

/* ---------- courses list ---------- */
function vCourses(){
  const counts={};STAGES.forEach(([k])=>counts[k]=0);
  S.courses.forEach(c=>{if(stage(c)!=='disc')counts.all++;counts[stage(c)]++});
  const canAdd=isAud()||isOwner(), myN=S.tickets.filter(t=>t.status!==CLOSED&&t.escalatedBy===user.name).length;
  return `<div class="head"><h2>Courses</h2>${canAdd||canWork()?`<div class="imp-dl">${canWork()?'<button class="btn" data-a="selmExport" title="Every open case, in the SELM sheet layout">Export for SELM</button>':''}${canAdd?'<button class="btn" data-a="importOpen">Import</button><button class="btn primary" data-a="addCourse">+ Add course</button>':''}</div>`:''}</div>
  ${impBanner()}<div class="toolbar"><div class="chips-bar">${STAGES.map(([k,l])=>`<button class="fchip${k==='disc'?' sep':''}" data-a="filter" data-id="${k}" aria-pressed="${filter===k}">${l} <b>${counts[k]}</b></button>`).join('')}
    <button class="fchip lab" data-a="toggleLab" aria-pressed="${labF}" title="Show only courses with a lab">Lab <b>${S.courses.filter(c=>c.lab&&(filter==='disc'?stage(c)==='disc':stage(c)!=='disc')).length}</b></button>
    ${canWork()?`<button class="fchip mine" data-a="toggleMine" aria-pressed="${myF}">My cases <b>${myN}</b></button>`:''}</div>
    </div>
  <div class="tk-legend" role="group" aria-label="Highlight cases"><span class="lbl">Highlight cases</span>${TK_OPTS.map(([v,l])=>`<button class="lchip" data-a="tkHl" data-id="${v}" aria-pressed="${tkF===v}">${v==='closed'?'<span class="dot chk">✓</span>':`<span class="dot ${tone(v==='verify'?PV_RES:v)}"></span>`}${l} <b>${tkCount(v)}</b></button>`).join('')}<label class="tsel"><span class="lbl">Team:</span>${fsel('asgF',asgF,'All teams',[...allTeams().filter(x=>activeTeams().includes(x)||S.tickets.some(t=>assignable(t)&&t.assignedTo===x)).map(x=>[x,x]),['none','Not assigned']],'Filter by team')}</label></div>
  <div class="tbl-wrap"><table class="courses-tbl"><colgroup><col style="width:19%"><col style="width:13%"><col style="width:13%"><col style="width:30%"><col style="width:11%"><col style="width:14%"></colgroup>
    <thead><tr>${SORTS.map(([k,l])=>`<th data-sort="${k}"${sortK===k?` aria-sort="${sortD>0?'ascending':'descending'}"`:''}><button type="button" class="th-sort" data-a="sortBy" data-id="${k}">${l}<i aria-hidden="true">${sortMark(k)}</i></button></th>`).join('')}</tr>
    <tr class="frow"><th><input type="search" id="search" placeholder="Search code or name" value="${esc(search)}" aria-label="Search courses"></th>
    <th>${fsel('domainF',domainF,'All categories',[...listAll('domains').filter(x=>DOMAINS.includes(x)||S.courses.some(c=>c.domain===x)).map(x=>[x,x]),...(S.courses.some(c=>!c.domain)?[['none','No category']]:[])],'Filter by category')}</th>
    <th>${fsel('statusF',filter==='all'?'':filter,'All statuses',STAGES.slice(1),'Filter by status')}</th>
    <th><div class="fpair">${fsel('catFilter',catFilter,'All issue categories',listAll('categories').filter(x=>CATS.includes(x)||S.tickets.some(t=>t.category===x)).map(x=>[x,x]),'Filter by issue category')}${fsel('csF',csF,'Any status',TK_OPTS,'Filter by case status')}</div></th>
    <th>${fsel('auditedF',auditedF,'Any time',AUDITED_OPTS,'Filter by last audited')}</th>
    <th><button class="link small" data-a="clearF">Clear filters</button></th></tr></thead><tbody id="courseRows">${courseRows()}
  </tbody></table></div><div class="pager" id="pager">${pagerHtml()}</div>`;
}

const TK_OPTS=[['New','New'],['Escalated','Escalated'],['In Progress','In Progress'],['Retest Failed','Retest Failed'],['verify','Waiting for verification'],['closed','Closed']];
const tkIs=(t,v)=>v==='open'?t.status!==CLOSED:v==='verify'?t.status===PV_RES||t.status===PV_DIS:v==='closed'?t.status===CLOSED:t.status===v;
const tkMatch=t=>tkIs(t,tkF);
const tkCount=v=>S.courses.flatMap(shownOf).filter(t=>tkIs(t,v)).length; // cases the table shows in that state
// category and My cases narrow the course list; the case status filter only highlights, so no course is hidden by it
// a case can be assigned once it is escalated and until it is closed
const assignable=t=>t.status!=='New'&&t.status!==CLOSED;
// a case put back to New keeps its team for the next escalation, but it isn't with that team, so the filter skips it;
// Not assigned is every open case no team is working on: New ones, and older ones escalated without a team
const asgOk=t=>!asgF||(asgF==='none'?t.status!==CLOSED&&(!assignable(t)||!t.assignedTo):assignable(t)&&t.assignedTo===asgF);
const tkKeep=t=>(!catFilter||t.category===catFilter)&&(!csF||tkIs(t,csF))&&asgOk(t)&&(!myF||!canWork()||t.escalatedBy===user.name);
const tkHit=t=>tkKeep(t)&&(!tkF||tkMatch(t));
// while the cycle is still open, cases already approved stay listed with a check mark
const shownOf=c=>openOf(c.id).length?ticketsOf(c.id).filter(t=>t.status!==CLOSED||t.auditId===c.cycleAuditId):[];
// its last audited date turns amber while it waits
const auditOld=dueReaudit;
const AUDITED_OPTS=[['never','Never audited'],['7','Last 7 days'],['30','Last 30 days'],['old','Over 30 days ago'],['180','Over 180 days ago']];
const fsel=(id,cur,all,opts,label)=>`<select id="${id}" class="${cur?'on':''}" aria-label="${label}"><option value="">${all}</option>${opts.map(([v,l])=>`<option value="${esc(v)}"${cur===v?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
function auditedOk(c){
  if(!auditedF)return true;
  if(auditedF==='never')return !c.lastAudited;
  if(!c.lastAudited)return false;
  const d=daysSince(c.lastAudited);
  return auditedF==='old'?d>30:auditedF==='180'?d>REAUDIT_DAYS:d<=+auditedF;
}
// filtering only swaps the table rows, so the page itself never redraws
// clicking a column title sorts by it: ascending, then descending, then back to the usual order
const SORTS=[['code','Course'],['domain','Category'],['status','Status'],['issues','Issue categories'],['audited','Last audited'],['next','Next step']];
let sortK='',sortD=1;
const sortMark=k=>sortK!==k?'↕':sortD>0?'▲':'▼';
const textCmp=(a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'});
function sortCmp(a,b){
  // a course never audited stays at the end either way
  if(sortK==='audited'&&!a.lastAudited!==!b.lastAudited)return a.lastAudited?-1:1;
  // so does a course without a domain
  if(sortK==='domain'&&!a.domain!==!b.domain)return a.domain?-1:1;
  const r=sortK==='code'?textCmp(a.code,b.code):sortK==='domain'?textCmp(a.domain||'',b.domain||''):sortK==='status'?textCmp(healthLabel(a),healthLabel(b))
    :sortK==='issues'?openOf(a.id).length-openOf(b.id).length:sortK==='audited'?(a.lastAudited||0)-(b.lastAudited||0):textCmp(nextStep(a)[0],nextStep(b)[0]);
  return sortD*r||textCmp(a.code,b.code)}
function refreshRows(keepPage){
  if(!keepPage)page=1; // any filter change starts again from the first page
  document.querySelectorAll('.fchip[data-a=filter]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===filter));
  $('.fchip.mine')?.setAttribute('aria-pressed',myF);
  $('.fchip.lab')?.setAttribute('aria-pressed',labF);
  document.querySelectorAll('.lchip').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===tkF));
  const sf=$('#statusF');if(sf){sf.value=filter==='all'?'':filter;sf.classList.toggle('on',filter!=='all')}
  // remember where each row was and what was faded, then let the new rows slide and fade from there
  const body=$('#courseRows'),wrap=body.closest('.tbl-wrap'),h0=wrap.offsetHeight,prev={};
  body.querySelectorAll('tr[data-id]').forEach(tr=>{prev[tr.dataset.id]={top:tr.getBoundingClientRect().top,dim:tr.classList.contains('dim'),
    other:new Set([...tr.querySelectorAll('.ci.other')].map(ci=>ci.title))}});
  body.innerHTML=courseRows();$('#pager').innerHTML=pagerHtml();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  glide(wrap,h0); // the table grows or shrinks smoothly instead of jumping
  const ease={duration:320,easing:'cubic-bezier(.2,.7,.3,1)'},op=d=>({opacity:d?.4:1});
  body.querySelectorAll('tr[data-id]').forEach(tr=>{const p=prev[tr.dataset.id];
    if(!p)return tr.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],ease);
    const dy=p.top-tr.getBoundingClientRect().top;if(Math.abs(dy)>1)tr.animate([{transform:`translateY(${dy}px)`},{transform:'none'}],ease);
    const dim=tr.classList.contains('dim');if(dim!==p.dim)tr.querySelectorAll('td').forEach(td=>td.animate([op(p.dim),op(dim)],ease));
    tr.querySelectorAll('.ci').forEach(ci=>{const was=p.other.has(ci.title),is=ci.classList.contains('other');
      if(was!==is)[...ci.children].forEach(el=>el.animate([op(was),op(is)],ease))});
  });
}
const PAGE=10;
// the first page, the last page and the ones around the current page; null marks a gap, and a gap of one page just shows that page
function pageNums(pages){const out=[];let last=0;
  for(let n=1;n<=pages;n++){if(n!==1&&n!==pages&&Math.abs(n-page)>1)continue;
    if(n-last===2)out.push(n-1);else if(n-last>2)out.push(null);
    out.push(n);last=n}
  return out}
// "Showing 11–20 of 23" and page buttons; nothing when everything fits on one page
function pagerHtml(){
  const pages=Math.ceil(rowTotal/PAGE);if(pages<=1)return '';
  const from=(page-1)*PAGE+1,to=Math.min(page*PAGE,rowTotal);
  return `<span class="muted small">Showing ${from}–${to} of ${rowTotal}</span><div class="pg">
    <button class="btn sm" data-a="pg" data-id="${page-1}"${page===1?' disabled':''}>‹ Prev</button>
    ${pageNums(pages).map(n=>n==null?'<span class="pg-gap" aria-hidden="true">…</span>':`<button class="btn sm${n===page?' on':''}" data-a="pg" data-id="${n}" aria-current="${n===page}">${n}</button>`).join('')}
    <button class="btn sm" data-a="pg" data-id="${page+1}"${page===pages?' disabled':''}>Next ›</button>${pages>5?`<span class="pg-go"><label for="pgGo">Go to page</label><input type="text" id="pgGo" inputmode="numeric" autocomplete="off" placeholder="1–${pages}"><button class="btn sm" data-a="pgGo">Go</button></span>`:''}</div>`;
}
function courseRows(){
  const q=search.trim().toLowerCase();
  const list=S.courses.filter(c=>(filter==='all'?stage(c)!=='disc':stage(c)===filter)&&(!q||(c.code+' '+c.name).toLowerCase().includes(q))
      &&(!labF||c.lab)&&(!domainF||(domainF==='none'?!c.domain:c.domain===domainF))&&auditedOk(c)&&(!(catFilter||csF||asgF||myF&&canWork())||shownOf(c).some(tkKeep)))
    .sort(sortK?sortCmp:(a,b)=>(tkF?shownOf(b).some(tkHit)-shownOf(a).some(tkHit):0)||(nextStep(b)[1]-nextStep(a)[1])||b.createdAt-a.createdAt);
  // one page of PAGE rows at a time
  rowTotal=list.length;page=Math.min(page,Math.max(1,Math.ceil(list.length/PAGE)));
  const pageList=list.slice((page-1)*PAGE,page*PAGE);
  return `  ${list.length?pageList.map((c,i)=>{const [txt,me]=nextStep(c), shown=shownOf(c), hit=!tkF||shown.some(tkHit), fade=hit&&(catFilter||csF||asgF||tkF||myF&&canWork());return `<tr class="click${hit?'':' dim'}${rowAnim?' row-in':''}${c.id===flashId||impFlash&&c.importId===impFlash?' flash':''}" style="--i:${Math.min(i,12)}" data-a="open" data-id="${c.id}" tabindex="0">
    <td><div class="cname"><span class="mono">${esc(c.code)}${c.lab?'<span class="lab-tag">Lab</span>':''}</span><b>${esc(c.name)}</b></div></td>
    <td>${c.domain?esc(c.domain):'<span class="muted">—</span>'}</td>
    <td>${pill(healthLabel(c))}${auditFlag(c)}${cancelFlag(c)}</td>
    <td>${shown.length?`<div class="catlist">${shown.map(t=>{const done=t.status===CLOSED,dis=t.closedAs==='Cancelled'||t.closedAs==='Discontinued';
      return `<div class="ci${done?' closed':''}${fade&&!tkHit(t)?' other':''}" title="${t.id}">${done?`<span class="dot chk${dis?' dis':''}">✓</span>`:`<span class="dot ${tone(t.status)}"></span>`}<span class="cn">${esc(t.category)}${t.assignedTo&&assignable(t)?`<small class="cn-asg" title="Assigned to ${esc(t.assignedTo)}">→ ${esc(t.assignedTo)}</small>`:''}</span>
      ${done?`<span class="cs ${dis?'':'ok'}">${dis?esc(t.closedAs):'Approved'}</span>`:`<span class="cs${isOverdue(t)||etaMissed(t)?' late':''}">${esc(shortStatus(t.status))}${tkFlag(t)?`<small>${tkFlag(t)}</small>`:''}</span>`}</div>`}).join('')}</div>`:'<span class="muted">—</span>'}</td>
    <td class="mono nowrap${auditOld(c)?' audit-old':''}">${fmtD(c.lastAudited)}</td>
    <td><span class="next${me?' me':''}${auditOld(c)?' old':''}">${esc(txt)}</span></td></tr>`}).join('')
  :`<tr><td colspan="6" class="empty">${S.courses.length?'No courses match.':'No courses yet. Add the first one with “+ Add course”.'}</td></tr>`}`;
}

/* ---------- course page ---------- */
// changes to the course code, name, type and domain, newest first
function infoLog(c){const ls=S.logs.filter(l=>l.courseId===c.id&&l.action==='Course info updated').reverse(),k='info-'+c.id;if(!ls.length)return '';
  return `<div class="panel"><h3>Course info changes (${ls.length})</h3><div class="info-log">${ls.slice(0,listOpen.has(k)?ls.length:LIST_MAX).map(l=>`<div><span class="mono muted small">${fmtDT(l.ts)}</span> <b>${esc(l.actor)}</b> <span>${esc(l.detail)}</span></div>`).join('')}</div>${moreBtn(ls.length,k)}</div>`}
function vCourse(){
  const c=course(view.id); if(!c){view={name:'courses'};return vCourses()}
  const st=stage(c), open=openOf(c.id), closed=ticketsOf(c.id).filter(t=>t.status===CLOSED);
  // My cases uses the same switch as the course list; here it fades the other cases and hides none
  const myOpen=open.filter(t=>t.escalatedBy===user.name), onlyMine=myF&&canWork();
  const runs=S.audits.filter(a=>a.courseId===c.id).sort((a,b)=>b.date-a.date);
  let btn='';
  if(c.lockedBy&&c.lockedBy!==user.name)btn=`<span class="muted small">🔒 Being audited by ${esc(c.lockedBy)}</span>`;
  else if(st==='audit'&&isAud()&&!c.lockedBy)btn=dueReaudit(c)?`<button class="btn primary" data-a="reaudit" data-id="${c.id}">Re-audit</button>`:`<button class="btn primary" data-a="startAudit" data-id="${c.id}">Start audit</button>`;
  else if(st==='healthy'&&!c.lockedBy&&isAud())btn=`<button class="btn" data-a="reaudit" data-id="${c.id}">Re-audit</button>`;
  else if(st==='audit'&&!isAud())btn=`<span class="muted small">Waiting for an auditor</span>`;
  const stats=`<div class="stats"><span>Audits <b>${fullAudits(c).length}</b></span><span${auditOld(c)?' class="audit-old"':''}>Last audited <b>${fmtD(c.lastAudited)}</b>${c.lastAudited?` (${daysSince(c.lastAudited)}d ago)`:''}</span>
      <span>By <b>${esc(c.lastAuditor||'—')}</b></span><span id="priceBox">${priceView(c)}</span><span id="audBox">${audView(c)}</span>${c.lastAudited?`<span>Lab <b>${c.lab?'Yes':'No'}</b></span>`:''}${c.learningPlan?`<span>${c.learningPlan.includes(',')?'Learning plans':'Learning plan'} <b class="mono">${esc(c.learningPlan)}</b>${c.learningPlanName?` · <b>${esc(c.learningPlanName)}</b>`:''}</span>`:''}</div>`;
  return `<button class="link back" data-a="go" data-id="courses">← All courses</button>
  <div class="panel cover${st==='disc'?' gone':''}"><div class="chead"><div style="display:flex;flex-direction:column;gap:6px">
      <span class="mono muted">${esc(c.code)} · ${esc(c.type)} · ${esc(c.domain||'No category')}${open.length?` · ${open.length} open issue${open.length>1?'s':''}`:''}</span><h2>${esc(c.name)}</h2>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${pill(healthLabel(c))}${auditFlag(c)}${cancelFlag(c)}${discInfo(c)}</div></div>
      <div class="chead-act">${isOwner()&&st!=='disc'?`<button class="btn" data-a="editCourse" data-id="${c.id}">Edit course</button>`:''}${btn}${(isAud()||isOwner())&&st!=='disc'?(!runs.length&&!ticketsOf(c.id).length?(c.lockedBy?'':`<button class="btn danger" data-a="delCourse" data-id="${c.id}">Delete course</button>`)
        :`<button class="btn danger" data-a="discCourse" data-id="${c.id}">Discontinue course</button>`):''}${isAud()&&st==='disc'?`<button class="btn" data-a="restoreCourse" data-id="${c.id}">Restore course</button>`:''}</div></div>
    ${stats}</div>
  ${draft&&draft.courseId===c.id&&c.lockedBy===user.name?`<div class="expander open done">${auditForm(c)}</div>`:''}
  ${open.length||closed.length?`<div class="panel">${open.length?`<div class="panel-h"><h3>Open cases (${open.length})</h3>${isAud()&&c.cycleAuditId?`<button class="btn sm" data-a="addTk" data-id="${c.id}">+ Add case</button>`:''}${canWork()?`<button class="fchip mine" data-a="toggleMine" aria-pressed="${myF}">My cases <b>${myOpen.length}</b></button>`:''}</div>
    <div class="tree${animTree?' anim':''}" id="tree"><div class="tree-kids">${open.map((t,i)=>`<div class="tree-kid${onlyMine&&t.escalatedBy!==user.name?' faded':''}" data-slot="${t.id}" style="--i:${i}">${ticketRow(c,t,st)}</div>`).join('')}</div></div>`:''}
    ${closed.length?`<details><summary>Closed cases (${closed.length})${closed.some(t=>t.selfApproved)?` · <span class="tk-self-n">${closed.filter(t=>t.selfApproved).length} self-approved</span>`:''}</summary><div class="tree-kids closed-kids">${closed.map(t=>`<div class="tree-kid" data-slot="${t.id}">${ticketRow(c,t,st)}</div>`).join('')}</div></details>`:''}</div>`:''}
  ${infoLog(c)}
  <div class="panel"><h3>Audit history</h3>
    ${runs.length?`<div class="hist${openHist.has(c.id)?' open':''}" id="hist-${c.id}">${runs.map((a,i)=>`<div class="iter${i>=3?' old':''}"><span class="n">${a.note===REVERIFY?'✓':`#${runs.slice(i).filter(x=>x.note!==REVERIFY).length}`}</span><span class="mono">${fmtD(a.date)}</span>
      <div class="body" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${pill(a.result)}<span>${esc(a.auditor)}</span>${a.note?`<span class="muted small">${esc(a.note)}</span>`:''}
        ${a.checklist&&isAud()&&a.id===c.cycleAuditId&&open.length?`<button class="link small" data-a="editCrit" data-id="${a.id}">Edit criteria</button>`:''}</div>
      ${a.checklist?`<div class="ck" id="ck-${a.id}">${critChips(a)}</div>`:''}${auditInfo(a,runs[i+1])}${editTrail(a)}</div>`).join('')}</div>
    ${runs.length>3?`<button type="button" class="link small hist-more" data-a="toggleHist" data-id="${c.id}" data-n="${runs.length-3}">${openHist.has(c.id)?'Show less':`Show ${runs.length-3} earlier audit${runs.length-3>1?'s':''}`}</button>`:''}`
    :'<span class="muted">Not audited yet.</span>'}
  </div>`;
}

// when and why a course was retired, shown on its overview card
const discInfo=c=>{if(c.health!=='Discontinued')return '';const l=[...S.logs].reverse().find(x=>x.courseId===c.id&&x.action==='Course discontinued');
  return l?`<span class="muted small">${fmtD(l.ts)}${l.actor?` by ${esc(l.actor)}`:''}${l.detail?` · ${esc(l.detail)}`:''}</span>`:''};
// Docebo pricing can be corrected in place by the auditor or SELM; every change is logged
const canPrice=()=>isAud()||isSelm();
// pricing is stored as a number (null = not filled in); '' → null, anything that isn't a non-negative number → NaN
const MAX_CODE=50, MAX_NAME=200, MAX_PRICE=99999999.99, MAX_PRICE_TEXT='99,999,999.99';
const toPrice=v=>{v=String(v??'').trim();if(!v)return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&n<=MAX_PRICE?Math.round(n*100)/100:NaN};
const fmtPrice=p=>p==null?'—':Number(p).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
// a Healthy course has passed its audit, so its pricing and audience change only through a re-audit
// pricing and audience come from the audit form; on the card they can only be corrected while cases are being fixed
const canEditInfo=c=>canPrice()&&c.health==='Unhealthy'&&!c.lockedBy;
// redraw the edit trail under the current audit in place, opened and lit up so the new change is seen
function refreshTrail(c){const a=S.audits.find(x=>x.id===c.cycleAuditId),iter=a&&$('#ck-'+a.id)?.closest('.iter');if(!iter)return;
  openEdits.add(a.id);iter.querySelector('.aedit')?.remove();iter.querySelector('.ainfo').insertAdjacentHTML('afterend',editTrail(a));iter.querySelector('.aedit')?.classList.add('fresh')}
const refreshInfo=c=>{if($('#priceBox'))$('#priceBox').innerHTML=priceView(c);if($('#audBox'))$('#audBox').innerHTML=audView(c)};
const priceView=c=>`Pricing <b>${fmtPrice(c.price)}</b>${canEditInfo(c)?` <button class="link small" data-a="editPrice" data-id="${c.id}">Edit</button>`:''}`;
const audView=c=>`Audience <b>${esc(c.audience||'—')}</b>${canEditInfo(c)?` <button class="link small" data-a="editAud" data-id="${c.id}">Edit</button>`:''}`;
// dashboard breakdown cards can be folded away; the choice is remembered per browser
const FOLD_KEY='course-audit-fold';
let fold=(()=>{try{return JSON.parse(localStorage.getItem(FOLD_KEY))||{}}catch(e){return {}}})();
const foldBtn=k=>`<button class="fold-btn" data-a="fold" data-id="${k}" aria-expanded="${!fold[k]}"><span class="fl"><span>Hide details</span><span>Show details</span></span><i>▾</i></button>`;
// pricing and audience changes belong to the audit round they were made in; older logs without
// an auditId fall back to the latest audit of that course made before the change
const INFO_EDITS={'Pricing updated':'Pricing','Audience updated':'Audience'};
const roundOf=l=>l.auditId||S.audits.filter(a=>a.courseId===l.courseId&&a.date<=l.ts).sort((x,y)=>y.date-x.date)[0]?.id;
const editText=l=>INFO_EDITS[l.action]?`${INFO_EDITS[l.action]} ${l.detail}`:l.detail;
// who changed this audit's answers, pricing or audience afterwards, newest first; the changes unfold under the summary line
function editTrail(a){
  const ed=S.logs.filter(l=>(l.action==='Criteria updated'||l.action==='Case removed')&&l.auditId===a.id||INFO_EDITS[l.action]&&l.courseId===a.courseId&&roundOf(l)===a.id).reverse();if(!ed.length)return '';
  const open=openEdits.has(a.id),last=ed[0];
  return `<div class="aedit${open?' open':''}" id="ae-${a.id}"><div class="aedit-h">✎ Edited ${ed.length} time${ed.length>1?'s':''} · last by ${esc(last.actor)}, ${fmtDT(last.ts)}
    <button type="button" class="link small" data-a="toggleEdits" data-id="${a.id}">${open?'Hide changes':'Show changes'}</button></div>
    <ol>${ed.map(l=>`<li><span class="mono">${fmtDT(l.ts)}</span><b>${esc(l.actor)}</b><span class="chg-list">${editText(l).split('; ').map(esc).join('<br>')}</span></li>`).join('')}</ol></div>`;
}
const critChips=a=>{const no=CRIT_PROBLEM.filter((_,j)=>a.checklist[j]==='No'),yes=a.checklist.filter(v=>v==='Yes').length,na=a.checklist.filter(v=>v==='N/A').length;
  return `<div class="chips crit-sum">${no.map(l=>`<span class="cchip t-bad">✕ ${esc(l)}</span>`).join('')}<span class="cchip t-ok">✓ ${no.length?`${yes} Yes`:'All Yes'}</span>${na?`<span class="cchip t-gray">${na} N/A</span>`:''}</div>`};
// pricing and audience as they were at that audit; a value that differs from the audit before it shows what it was
const auditInfo=(a,prev)=>{const v=(k,f)=>a[k]===undefined?'—':f(a[k]),moved=k=>prev&&a[k]!==undefined&&prev[k]!==undefined&&prev[k]!==a[k];
  const part=(l,k,f)=>`<span>${l} ${moved(k)?`<s>${esc(f(prev[k]))}</s> → <b class="chg">${esc(v(k,f))}</b>`:`<b>${esc(v(k,f))}</b>`}</span>`;
  return `<div class="ainfo">${part('Pricing','price',fmtPrice)}${part('Audience','audience',x=>x||'—')}${a.learningPlan?`<span>${a.learningPlan.includes(',')?'Learning plans':'Learning plan'} <b>${esc(a.learningPlan)}</b></span>`:''}</div>`};
// the auditor can correct the criteria of the current audit while its cases are still open
function critEditor(a){
  return `<div class="crit-edit"><div class="crit">${CRITERIA.map((l,i)=>`<div class="crit-row${a.checklist[i]==='No'?' no':''}"><span>${l}</span>
    <div class="seg" role="radiogroup" aria-label="${l}">${answers(i).map(v=>`<label><input type="radio" name="e${i}" value="${v}"${a.checklist[i]===v?' checked':''}><span class="${v==='Yes'?'y':v==='No'?'n':'na'}">${v}</span></label>`).join('')}</div></div>`).join('')}</div>
    <div class="tk-btns"><span class="err" id="ckErr-${a.id}" style="margin-right:auto"></span><button class="btn primary sm" data-a="saveCrit" data-id="${a.id}">Save criteria</button><button type="button" class="btn sm tk-back" data-a="cancelCrit" data-id="${a.id}" aria-label="Back without saving" title="Back without saving"><span aria-hidden="true">←</span> Back</button></div></div>`;
}
const tkFoot=h=>`<div class="tk-btns tk-act">${h}</div>`;
const waitText=t=>t.status==='New'?'Not escalated yet':WORKING.includes(t.status)?`With ${esc(t.escalatedBy||'SELM')}`:'Waiting for auditor';
const approveBox=t=>`<div class="tk-btns tk-act tk-approve"><button class="btn okb sm approve-big" data-a="approve" data-id="${t.id}"><span>${t.status===PV_DIS?'Approve cancel':'Approve'}</span></button><button class="btn sm" data-a="startReject" data-id="${t.id}">Reject</button>${t.escalatedBy===user.name?`<button class="btn sm tk-undo" data-a="takeBack" data-id="${t.id}"><span aria-hidden="true">↶</span> Take back</button>`:''}</div>`;
const rejectBox=t=>`<div class="tk-form"><label class="field grow"><span class="req">Reason for rejecting</span><input type="text" id="rej-${t.id}" placeholder="What still fails"></label>
      <div class="tk-btns"><button class="btn danger sm" data-a="reject" data-id="${t.id}">Send back</button><button type="button" class="btn sm tk-back" data-a="cancelReject" aria-label="Back without sending" title="Back without sending"><span aria-hidden="true">←</span> Back</button></div></div>`;
// redraw the page, then let each case card that is still there slide from where it was to where it is now
function flipRender(closedPing){
  const pos={};document.querySelectorAll('.tree-kid .tk[data-tid]').forEach(k=>pos[k.dataset.tid]=k.parentElement.getBoundingClientRect());
  render();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  document.querySelectorAll('.tree-kid .tk[data-tid]').forEach(k=>{const p=pos[k.dataset.tid];if(!p)return;
    const r=k.parentElement.getBoundingClientRect(),dx=p.left-r.left,dy=p.top-r.top;
    if(dx||dy)k.parentElement.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration:340,easing:'cubic-bezier(.2,.7,.3,1)'})});
  if(closedPing)document.querySelector('.panel details>summary')?.classList.add('ping');
}
// card contents changed, so don't replay the cards' entrance animation
function relayout(){$('#tree')?.classList.remove('anim')}
// let a card glide from its old height to its current one
function glide(el,h0){
  const h1=el.offsetHeight;if(h0===h1||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  el.style.overflow='hidden';
  el.animate([{height:h0+'px'},{height:h1+'px'}],{duration:280,easing:'cubic-bezier(.2,.7,.3,1)'}).onfinish=()=>{el.style.overflow=''};
}
// redraw one case card in place (no page redraw); returns the new card
function swapCard(id,flash){
  const old=document.querySelector(`.tk[data-tid="${id}"]`),t=ticket(id),c=course(t.courseId);if(!old){render();return null}
  const box=document.createElement('div');flashId=flash?id:null;box.innerHTML=ticketRow(c,t,stage(c));flashId=null;
  const nu=box.firstElementChild,h0=old.offsetHeight;old.replaceWith(nu);relayout();glide(nu,h0);return nu;
}
// opening or closing the SELM form only swaps the bottom of the card, so the records above never redraw
function swapSelm(id,open){
  if(!open)stashForm(id);
  const card=document.querySelector(`.tk[data-tid="${id}"]`),part=card?.querySelector('.tk-act,.tk-form');if(!part)return swapCard(id);
  const h0=card.offsetHeight;part.outerHTML=open?selmForm(ticket(id)):selmAct(ticket(id));card.querySelector('.tk-act,.tk-form').classList.add('enter');glide(card,h0);return card;
}
// while a case is still New (no SELM has touched it) the auditor can correct or remove it
const audAct=t=>`<div class="tk-btns tk-act tk-aud"><button class="btn escb sm" data-a="escalate" data-id="${t.id}"><span aria-hidden="true">↑</span> Escalate</button><button class="btn sm" data-a="editTk" data-id="${t.id}">Edit</button><button class="btn danger sm" data-a="rmTk" data-id="${t.id}">Remove</button></div>`;
const audEdit=t=>`<div class="tk-form tk-aud"><label class="field"><span>Issue category</span><select id="ekCat-${t.id}">${withCur(CATS,t.category).map(x=>`<option${x===t.category?' selected':''}>${x}</option>`).join('')}</select></label>
      <label class="field grow"><span class="req">What is wrong</span><input type="text" id="ekDesc-${t.id}" value="${esc(t.detail)}"></label>
      <div class="tk-btns"><button class="btn primary sm" data-a="saveTk" data-id="${t.id}">Save</button><button type="button" class="btn sm tk-back" data-a="cancelTk" data-id="${t.id}" aria-label="Back without saving" title="Back without saving"><span aria-hidden="true">←</span> Back</button></div>
      <span class="err" id="ekErr-${t.id}"></span></div>`;
// swap the auditor's part at the bottom of a case card, letting the card glide to its new height
function swapAud(id,html){const card=document.querySelector(`.tk[data-tid="${id}"]`),part=card?.querySelector('.tk-aud');if(!part)return swapCard(id);
  const h0=card.offsetHeight;part.outerHTML=html;card.querySelector('.tk-aud').classList.add('enter');glide(card,h0);return card}
// a double click on Save must not land on the Edit or Update button that takes its place
const justSaved={};
const formDrafts={}, draftKey=id=>`${user.name}:${id}`;
function stashForm(id){const f=$(`#fix-${id}`),sh=$(`#shn-${id}`),sm=$(`#smn-${id}`),a=$(`#fasg-${id}`),ss=$(`#fshs-${id}`),t=ticket(id);if(!f||!sh||!t)return;
  const changed=f.value!==(t.fixDate?toInput(t.fixDate):'')||(a&&(a.value||null)!==(t.assignedTo||null))||(ss&&(ss.value||null)!==(t.shStatus||null));
  if(sh.value.trim()||sm?.value.trim()||changed)formDrafts[draftKey(id)]={fix:f.value,sh:sh.value,sm:sm?.value||'',a:a?.value??'',ss:ss?.value??''};else delete formDrafts[draftKey(id)]}
// what the stakeholder and SELM said, kept per case; each saved note is added, older ones stay
const XNOTES=[['shn','shNotes','Stakeholder note'],['smn','selmNotes','SELM note']];
// the two notes typed in the form as one line, used as the reason for a fix date move or a cancellation
const xNote=id=>XNOTES.map(([el,,action])=>{const v=$(`#${el}-${id}`)?.value.trim();return v?`${action.replace(' note','')}: ${v}`:''}).filter(Boolean).join(' · ');
// a stakeholder note belongs to the team the case is assigned to, so the case needs one first
const shNoteBlocked=t=>!($(`#fasg-${t.id}`)?teamFrom(`fasg-${t.id}`,t.assignedTo).team:t.assignedTo)&&!!$(`#shn-${t.id}`)?.value.trim();
const SH_NEED_TEAM='Assign the case to a team before adding a stakeholder note.';
function saveXNotes(t){XNOTES.forEach(([el,key,action])=>{const box=$(`#${el}-${t.id}`),v=box?.value.trim();if(!v)return;(t[key]=t[key]||[]).push({ts:Date.now(),by:user.name,text:v,...(el==='shn'?{team:t.assignedTo}:{})});tlog(t,action,v)})}
const selmAct=t=>`<div class="tk-btns tk-act"><button class="btn updb sm" data-a="openT" data-id="${t.id}">Update <span class="arr" aria-hidden="true">→</span></button>${formDrafts[draftKey(t.id)]?'<span class="tk-unsaved">Unsaved changes</span>':''}</div>`;
// an escalation can be undone by the same SELM until a fix date is set;
// the first escalation's date is kept, so escalating again can't restart the 7-day clock
const canUndoEsc=t=>t.status==='Escalated'&&!t.fixDate&&mine(t);
// checks the fix date and note typed in the form; shows the problem on the form and returns false
function fixFormOk(t,resolving){const id=t.id,fix=fromInput($(`#fix-${id}`).value),note=xNote(id);
  const stop=(msg,el)=>{$(`#fixErr-${id}`).textContent=msg;$(`#${el}-${id}`).focus();return false};
  const moved=t.fixDate&&(fix?toInput(fix):'')!==toInput(t.fixDate);
  if(moved&&!fix)return stop("A fix date can't be removed. Pick a new date.",'fix');
  // 4. a new date can't be in the past; a past date already saved can stay while a note is added
  if(fix&&fix<dayStart(Date.now())&&(!t.fixDate||moved))return stop('Pick today or a later date.','fix');
  if(resolving&&!fix)return stop('Set a tentative fix date before resolving.','fix');
  const pick=$(`#fasg-${id}`)?teamFrom(`fasg-${id}`,t.assignedTo):null;
  if(pick?.bad)return stop('Pick a team from the list.','fasg');
  if(pick&&!pick.team&&t.assignedTo)return stop('Choose a team.','fasg');
  if(shNoteBlocked(t))return stop(SH_NEED_TEAM,'shn');
  if(moved&&!note)return stop('Add a stakeholder or SELM note with the reason for changing the fix date.','shn');
  $(`#fixErr-${id}`).textContent='';return true}
const selmForm=t=>{const d=formDrafts[draftKey(t.id)],team=d?.a??t.assignedTo,st=d?.ss??t.shStatus;return `<div class="tk-form">
      <div class="tk-form-row"><label class="field"><span>Assign to</span>${teamCombo(`fasg-${t.id}`,team,'Type or pick a team')}</label>
      <label class="field"><span>Stakeholder status</span><select id="fshs-${t.id}"><option value="">Not set</option>${withCur(SH_STATUS,st).map(x=>`<option${x===st?' selected':''}>${esc(x)}</option>`).join('')}</select></label></div>
      <label class="field"><span>Tentative fix date</span><input type="date" id="fix-${t.id}" min="${toInput(Date.now())}" value="${formDrafts[draftKey(t.id)]?.fix??(t.fixDate?toInput(t.fixDate):'')}"></label>
      <label class="field grow"><span id="shnL-${t.id}">${shLabel(team)}</span><input type="text" id="shn-${t.id}" placeholder="${shHint(team)}" value="${esc(formDrafts[draftKey(t.id)]?.sh||'')}"></label>
      <label class="field grow"><span>SELM note</span><input type="text" id="smn-${t.id}" placeholder="What SELM said" value="${esc(formDrafts[draftKey(t.id)]?.sm||'')}"></label>
      <span class="err" id="fixErr-${t.id}"></span>
      <div class="tk-btns"><button class="btn sm" data-a="saveT" data-id="${t.id}">Save</button><button class="btn okb sm" data-a="resolveT" data-id="${t.id}">Resolved</button><button class="btn danger sm" data-a="discT" data-id="${t.id}">Cancel</button>${canUndoEsc(t)?`<button type="button" class="btn sm" data-a="undoEsc" data-id="${t.id}" title="Put it back to New"><span aria-hidden="true">↶</span> Undo escalate</button>`:''}<button type="button" class="btn sm tk-back" data-a="cancelT" aria-label="Back without saving" title="Back without saving (Esc)"><span aria-hidden="true">←</span> Back</button></div></div>`};
// the stakeholder note is named after the team chosen in the form
const shLabel=team=>team?`${esc(team)} note`:'Stakeholder note', shHint=team=>team?`What ${esc(team)} said`:'Assign a team first';
// shown only in the focus view: the facts that matter
function focusSummary(t){
  const moves=movesOf(t), esc1=S.logs.find(l=>l.ticketId===t.id&&l.action==='Escalated'), who=S.audits.find(a=>a.id===t.auditId)?.auditor;
  const sub=[moves?`Moved ${moves}×${t.firstFix?` · first was ${fmtD(t.firstFix)}`:''}`:'',slaLeft(t)].filter(Boolean).join(' · ');
  const kv=(k,v)=>`<span>${k}</span><span>${v}</span>`;
  return `<div class="fc-sum"><div class="fc-eta"><span>Tentative fix date</span><b>${t.fixDate?fmtD(t.fixDate):'Not set'}</b>${sub?`<small>${esc(sub)}</small>`:''}</div>
    <div class="fc-kv">${kv('Owner',esc(t.escalatedBy||'—'))}${assignable(t)||t.assignedTo?kv('Assigned to',esc(t.assignedTo||'Not assigned'))+kv('Stakeholder status',esc(t.shStatus||'Not set')):''}${kv('Raised',`${fmtD(t.createdAt)}${who?` by ${esc(who)}`:''}`)}${t.escalatedAt&&t.status!=='New'?kv('Escalated',`${fmtD(t.escalatedAt)}${esc1?` by ${esc(esc1.actor)}`:''}`):''}${t.closedAt?kv('Closed',`${fmtD(t.closedAt)} · ${esc(t.closedAs||'')}`):''}</div></div>`;
}
// the assigned line on an escalated case; any auditor can assign, change or clear it
let assigning=null;
// a case is escalated to a team: Escalate first asks which one
let escPick=null;
// team picker: type to narrow the list; the teams you picked lately come first
const teamCombo=(id,cur,ph)=>`<div class="combo"><input type="text" id="${id}" class="combo-in" value="${esc(cur||'')}" placeholder="${ph}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-autocomplete="list"><div class="combo-list" role="listbox" hidden></div></div>`;
// what the box holds: a team on the list (any capitals or spacing), nothing, or a name that isn't a team
function teamFrom(id,cur){const raw=teamNorm($(`#${id}`)?.value);if(!raw)return {team:null};
  const t=findTeam(raw);return t&&(activeTeams().includes(t)||t===cur)?{team:t}:{team:null,bad:raw}}
function recentTeams(){const out=[];
  for(const l of [...S.logs].reverse()){if(l.actor!==user.name||!['Assigned','Reassigned'].includes(l.action))continue;
    const t=findTeam(/→ (.+?)(?: · imported)?$/.exec(l.detail||'')?.[1]||'');if(t&&activeTeams().includes(t)&&!out.includes(t))out.push(t);if(out.length===3)break}
  return out}
let comboAt=-1;
function comboOpen(inp,all){const q=all?'':impKey(inp.value),box=inp.nextElementSibling,ok=x=>!q||impKey(x).includes(q);
  const top=recentTeams().filter(ok),rest=activeTeams().filter(x=>!top.includes(x)&&ok(x)).sort(textCmp),opt=x=>`<div class="combo-opt" role="option" data-v="${esc(x)}">${esc(x)}</div>`;
  box.innerHTML=top.length||rest.length?`${top.length?`<div class="combo-h">Recent</div>${top.map(opt).join('')}`:''}${rest.length&&top.length?'<div class="combo-h">All teams</div>':''}${rest.map(opt).join('')}`
    :`<div class="combo-none">No team matches “${esc(inp.value.trim())}”. Ask an admin to add it.</div>`;
  box.hidden=false;inp.setAttribute('aria-expanded','true');comboAt=q?0:-1;comboMark(box)}
function comboMark(box){box.querySelectorAll('.combo-opt').forEach((o,i)=>o.classList.toggle('on',i===comboAt));box.querySelector('.combo-opt.on')?.scrollIntoView({block:'nearest'})}
function comboClose(inp){const box=inp.nextElementSibling;box.hidden=true;inp.setAttribute('aria-expanded','false');comboAt=-1}
function comboPick(inp,v){inp.value=v;comboClose(inp);inp.dispatchEvent(new Event('change',{bubbles:true}))}
// ↑↓ move, Enter picks, Esc closes the list; returns true when the key was used here
function comboKey(e){const inp=e.target,box=inp.nextElementSibling,opts=[...box.querySelectorAll('.combo-opt')];
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(box.hidden)comboOpen(inp,true);
    const n=box.querySelectorAll('.combo-opt').length;if(n){comboAt=e.key==='ArrowDown'?Math.min(n-1,comboAt+1):Math.max(0,comboAt-1);comboMark(box)}return true}
  if(e.key==='Enter'){e.preventDefault();if(!box.hidden&&(opts[comboAt]||opts.length===1))comboPick(inp,(opts[comboAt]||opts[0]).dataset.v);return true}
  if(e.key==='Escape'&&!box.hidden){e.preventDefault();comboClose(inp);return true}
  if(e.key==='Tab')comboClose(inp);
  return false}
const escForm=t=>`<div class="tk-asg editing tk-esc"><label class="field"><span class="req">Escalate to</span>${teamCombo(`esc-${t.id}`,t.assignedTo,'Type or pick a team')}</label>
    <label class="field"><span>Stakeholder status</span><select id="escs-${t.id}"><option value="">Not set</option>${withCur(SH_STATUS,t.shStatus).map(x=>`<option${x===t.shStatus?' selected':''}>${esc(x)}</option>`).join('')}</select></label>
    <div class="tk-btns"><button class="btn escb sm" data-a="escalateGo" data-id="${t.id}"><span aria-hidden="true">↑</span> Escalate</button><button type="button" class="btn sm" data-a="escBack" data-id="${t.id}">Back</button></div><span class="err" id="escErr-${t.id}"></span></div>`;
function setAssign(t,v,sv){const old=t.assignedTo||null,sold=t.shStatus||null;
  if(v!==old){t.assignedTo=v;tlog(t,v?(old?'Reassigned':'Assigned'):'Unassigned',`${old||'Not assigned'} → ${v||'Not assigned'}`)}
  if(sv!==sold){t.shStatus=sv;tlog(t,'Stakeholder status',`${sold||'Not set'} → ${sv||'Not set'}`)}}
// the team and stakeholder status picked in the open case form
const formAssign=t=>{if($(`#fasg-${t.id}`))setAssign(t,teamFrom(`fasg-${t.id}`,t.assignedTo).team,$(`#fshs-${t.id}`).value||null)};
function assignLine(t){if(!assignable(t))return '';
  if(assigning===t.id&&isAud())return `<div class="tk-asg editing"><label class="field"><span>Assign to</span>${teamCombo(`asg-${t.id}`,t.assignedTo,'Type or pick a team')}</label>
    <label class="field"><span>Stakeholder status</span><select id="shs-${t.id}"><option value="">Not set</option>${withCur(SH_STATUS,t.shStatus).map(x=>`<option${x===t.shStatus?' selected':''}>${esc(x)}</option>`).join('')}</select></label>
    <div class="tk-btns"><button class="btn primary sm" data-a="assignSave" data-id="${t.id}">Save</button><button type="button" class="btn sm" data-a="assignBack" data-id="${t.id}">Back</button></div><span class="err" id="asgErr-${t.id}"></span></div>`;
  const v=(x,none)=>x?`<b>${esc(x)}</b>`:`<span class="muted">${none}</span>`;
  return `<div class="tk-asg"><span class="muted">Assigned to</span> ${v(t.assignedTo,'Not assigned')}<span class="muted">· Stakeholder status</span> ${v(t.shStatus,'Not set')}${isAud()?` <button class="btn sm" data-a="assignOpen" data-id="${t.id}">${t.assignedTo||t.shStatus?'Change':'Assign'}</button>`:''}</div>`}
// anyone can leave a comment on a case without taking it over; it shows in the records
let commenting=null;
const commentBox=t=>commenting===t.id?`<div class="tk-cmt editing"><textarea id="cmt-${t.id}" rows="2" maxlength="1000" placeholder="Write a comment"></textarea>
    <div class="tk-btns"><button class="btn primary sm" data-a="cmtSave" data-id="${t.id}">Post</button><button type="button" class="btn sm" data-a="cmtBack" data-id="${t.id}">Cancel</button></div><span class="err" id="cmtErr-${t.id}"></span></div>`
  :`<div class="tk-cmt"><button type="button" class="link small" data-a="cmtOpen" data-id="${t.id}"><span aria-hidden="true">💬</span> Add comment</button></div>`;
function ticketRow(c,t,st){
  const pv=t.status===PV_RES||t.status===PV_DIS;
  let note='';
  if(t.status==='Retest Failed'&&t.rejection)note=`<div class="tk-note bad"><b>Auditor:</b> ${esc(t.rejection)}</div>`;
  else if(t.status===PV_DIS&&t.justification)note=`<div class="tk-note"><b>Reason to cancel:</b> ${esc(t.justification)}</div>`;
  let below='';
  if(t.status===CLOSED)below='';
  else if(escPick===t.id&&t.status==='New'&&canWork())below=escForm(t);
  else if(isSelm()&&t.status==='New')below=tkFoot(`<button class="btn escb sm" data-a="escalate" data-id="${t.id}"><span aria-hidden="true">↑</span> Escalate</button>`);
  else if(canWork()&&WORKING.includes(t.status)&&mine(t))below=editingT===t.id?selmForm(t):selmAct(t);
  else if(canWork()&&WORKING.includes(t.status)&&!mine(t))below=tkFoot(`<span class="muted small">With ${esc(t.escalatedBy)}</span><button class="btn sm tk-undo" data-a="takeOver" data-id="${t.id}"><span aria-hidden="true">⇄</span> Take over</button>`);
  else if(isSelm()&&pv&&mine(t))below=tkFoot(`<span class="muted small">Waiting for auditor</span><button class="btn sm tk-undo" data-a="takeBack" data-id="${t.id}"><span aria-hidden="true">↶</span> Take back</button>`);
  else if(isAud()&&t.status==='New')below=audAct(t);
  else if(isAud()&&pv)below=rejecting===t.id?rejectBox(t):approveBox(t);
  else below=tkFoot(`<span class="muted small">${waitText(t)}</span>`);
  const eta=t.status===CLOSED?`Closed ${fmtD(t.closedAt)} · ${t.closedAs}`:t.fixDate?`ETA ${week(t.fixDate)} · ${fmtD(t.fixDate)}`:'ETA TBD';
  return `<div class="tk${t.id===flashId?' flash':''}" data-tid="${t.id}"><div class="tk-main">
    <div class="tk-top"><span class="mono muted">${t.id}</span><b>${esc(t.category)}</b><span class="st ${tone(t.status)}" title="${esc(t.status)}"><i></i>${esc(shortStatus(t.status))}</span>${t.selfApproved?'<span class="tk-self" title="The same person handled and approved this case">Self-approved</span>':''}
      ${isOverdue(t)?`<span class="late">${slaLate(t)}</span>`:etaMissed(t)?`<span class="late">ETA missed ${etaMissed(t)}d</span>`:''}<span class="tk-eta">${eta}</span><button type="button" class="tk-expand" data-a="focusT" data-id="${t.id}" aria-label="Expand ${t.id}" title="Expand"><span aria-hidden="true">⤢</span></button></div>
    <div class="tk-dates">Raised ${fmtD(t.createdAt)}${slaLeft(t)?` · ${slaLeft(t)}`:''}${movesOf(t)?` · Moved ${movesOf(t)}×${t.firstFix?`, first ETA ${fmtD(t.firstFix)}`:''}`:''}</div>
    <div class="tk-desc">${esc(t.detail)}</div>${note}${assignLine(t)}${records(t)}${commentBox(t)}${focusSummary(t)}</div>
    ${below}</div>`;
}

// every action on a case, newest first; older entries fold away after the first 3,
// and a closed case hides its whole record list until asked
// stored action names stay as they are; on screen every row reads as a short past-tense step
const REC_LABEL={'Case created':'Created','Edited by auditor':'Edited','Status → In Progress':'In Progress','Case closed':'Closed',
  'Proposed cancellation':'Cancel requested','Proposed discontinuation':'Cancel requested','Cancellation rejected':'Cancel rejected',
  'Discontinuation rejected':'Cancel rejected','Retest failed':'Rejected','Note added':'Note'};
const REC_QUIET=new Set(['Sent for auditor verification','Fix date saved']); // details that only repeat the action
const recDetail=l=>{const d=(l.detail||'').replace(/ · by the auditor$/,'');return REC_QUIET.has(d)?'':d};
function records(t){
  const recs=S.logs.filter(l=>l.ticketId===t.id).reverse(); // logs are stored oldest first
  // a case added after the audit already has its own first row; others start with the audit that raised them
  if(!recs.some(l=>l.action==='Added after audit'))recs.push({ts:t.createdAt,actor:S.audits.find(a=>a.id===t.auditId)?.auditor||'',action:'Case created',detail:''});
  const closed=t.status===CLOSED, keep=closed?0:3;
  // time · step · person on one line, any detail on the line below; the name shows only where the person changes,
  // and the time only where it changes, so steps saved together read as one group
  const row=(l,i)=>{const d=recDetail(l),same=i>0&&fmtDT(l.ts)===fmtDT(recs[i-1].ts);return `<li${i>=keep?' class="old"':''}><span class="mono"${same?' aria-label="Same time"':''}>${same?'':fmtDT(l.ts)}</span><b>${esc(REC_LABEL[l.action]||l.action)}</b>${l.actor&&l.actor!==recs[i-1]?.actor?`<i>${esc(l.actor)}</i>`:''}${d?`<span class="rd">${esc(d)}</span>`:''}</li>`};
  const more=recs.length-keep, open=openRecs.has(t.id);
  const on=closed?'Hide records':'Show less', off=closed?`Show records (${more})`:`Show ${more} earlier`;
  // one list: older rows unfold under the first 3, and the toggle stays at the bottom
  return `<div class="recs${open?' open':''}${closed?' shut':''}"><div class="recs-h">Records</div><ol>${recs.map(row).join('')}</ol>
    ${more>0?`<button type="button" class="link small recs-more" data-a="toggleRecs" data-id="${t.id}" data-on="${on}" data-off="${off}">${open?on:off}</button>`:''}</div>`;
}
function auditForm(c){
  const d=draft;
  return `<form class="audit" id="auditForm" novalidate>
  <div class="audit-h"><h3>Audit #${fullAudits(c).length+1}</h3><div class="audit-h-act"><label class="lp-tick"><input type="checkbox" id="fLab"${draft.lab?' checked':''}> Lab</label><label class="lp-tick"><input type="checkbox" id="fLpOn"${draft.lpOn?' checked':''}> Part of learning plan</label><input type="text" id="fLp" class="lp-code" placeholder="Course codes, separated by commas" aria-label="Learning plan course codes, separated by commas" autocomplete="off" value="${esc(draft.lp)}"${draft.lpOn?'':' hidden'}><input type="text" id="fLpName" class="lp-code" placeholder="Learning plan name (optional)" aria-label="Learning plan name, optional" autocomplete="off" maxlength="${MAX_NAME}" value="${esc(draft.lpName)}"${draft.lpOn?'':' hidden'}><button type="button" class="btn sm" data-a="cancelAudit" data-id="${c.id}">Cancel audit</button></div></div>
  <div class="audit-b">
    <div class="info-fields">
      <label class="field"><span>Docebo pricing</span><input type="text" id="fPrice" inputmode="decimal" autocomplete="off" value="${esc(d.price)}"></label>
      <fieldset class="aud"><legend>Catalog audience</legend><div class="aud-opts">${withCur(AUDIENCES,d.aud).map(a=>`<label class="aud-opt"><input type="checkbox" name="fAud" value="${a}"${d.aud.includes(a)?' checked':''}> ${a}</label>`).join('')}</div></fieldset>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="sec-label">Criteria <span class="auto-yes" id="autoYes"></span></span><button type="button" class="btn sm" data-a="markAllYes">All Yes</button></div>
    <div class="crit">${CRITERIA.map((l,i)=>`<div class="crit-row${d.crit[i]==='No'?' no':''}" id="cr${i}"><span>${l}</span>
      <div class="seg" role="radiogroup" aria-label="${l}">${answers(i).map(v=>`<label><input type="radio" name="c${i}" value="${v}"${d.crit[i]===v?' checked':''}><span class="${v==='Yes'?'y':v==='No'?'n':'na'}">${v}</span></label>`).join('')}</div></div>`).join('')}</div>
    <div id="issues"></div>
  </div>
  <div class="audit-f"><span class="err" id="formErr" style="margin-right:auto"></span><button type="submit" class="btn primary submit-fill" id="submitBtn"><span>Submit audit</span></button></div></form>`;
}
function renderIssues(){
  const box=$('#issues');if(!box||!draft)return;
  const anyNo=draft.crit.includes('No');
  if(anyNo&&!draft.issues.length)draft.issues=[{desc:'',cat:''}];
  document.querySelectorAll('.crit-row').forEach((r,i)=>r.classList.toggle('no',draft.crit[i]==='No'));
  const blank=draft.crit.filter(v=>!v).length;if($('#autoYes'))$('#autoYes').textContent=anyNo&&blank?`· ${blank} unanswered will be saved as Yes`:'';
  // with no No the box stays in place but locked, so the auditor still sees where issues are written
  const list=draft.issues.length?draft.issues:[{desc:'',cat:''}],off=anyNo?'':' disabled';
  box.className='issues'+(anyNo?'':' off');
  box.innerHTML=`<div class="sec-label">${anyNo?'Issues · each one becomes a case':'Issues · mark a criterion No to add one'}</div>`+list.map((x,i)=>`<div class="issue"><div class="issue-h"><span>Issue ${i+1}</span>${anyNo&&list.length>1?`<button type="button" class="btn sm" data-a="rmIssue" data-id="${i}">Remove</button>`:''}</div>
      <label class="field"><span class="req">What is wrong</span><textarea id="iDesc${i}" data-i="${i}" rows="2" placeholder="Page, module or link, and what happens"${off}>${esc(x.desc)}</textarea></label>
      <label class="field"><span class="req">Issue category</span><select id="iCat${i}" data-i="${i}"${off}><option value="">Choose…</option>${CATS.map(c=>`<option${x.cat===c?' selected':''}>${c}</option>`).join('')}</select></label></div>`).join('')
      +`<div><button type="button" class="btn sm" data-a="addIssue"${off}>+ Add issue</button></div>`;
}
function submitAudit(){
  const c=course(draft.courseId), err=m=>{$('#formErr').textContent=m};
  const left=draft.crit.filter(v=>!v).length;
  if(left&&!draft.crit.includes('No'))return err(`Answer all criteria (${left} left), or mark the failed ones No.`);
  const price=toPrice(draft.price);
  if(Number.isNaN(price))return err(`Docebo pricing must be a number from 0 to ${MAX_PRICE_TEXT}.`);
  // several codes are separated by commas; repeats count once, whatever their case
  const plans=(draft.lpOn?String(draft.lp).split(/[,;\n]+/):[]).map(cleanCode).filter(Boolean).filter((p,i,l)=>l.findIndex(x=>codeKey(x)===codeKey(p))===i),learningPlan=plans.join(', '),learningPlanName=draft.lpOn?String(draft.lpName||'').trim().slice(0,MAX_NAME):'';
  const planSet=v=>String(v||'').split(', ').filter(Boolean).map(codeKey).sort().join();
  if(plans.some(p=>p.length>MAX_CODE)){$('#fLp')?.focus();return err(`A learning plan course code can't be longer than ${MAX_CODE} characters.`)}
  if(draft.lpOn&&!plans.length){$('#fLp')?.focus();return err('Enter at least one learning plan course code.')}
  if(plans.some(p=>codeKey(p)===codeKey(c.code))){$('#fLp')?.focus();return err(`${c.code} is this course's own code, so it can't be its learning plan.`)}
  // the form starts with the last answers, so an unchanged re-audit asks once before it counts as checked today
  const audSet=v=>audList(v).map(impKey).sort().join();
  if(draft.re&&!draft.same&&!draft.crit.includes('No')&&draft.base&&draft.crit.join()===draft.base.join()&&planSet(learningPlan)===planSet(c.learningPlan)&&learningPlanName===(c.learningPlanName||'')&&!!draft.lab===!!c.lab&&price===(c.price??null)&&audSet(draft.aud.join(','))===audSet(c.audience))
    return openModal(`<div class="ov-h"><h3>Confirm no changes?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
      <div class="ov-b"><p style="margin:0">All answers for <b>${esc(c.code)}</b> are the same as the last audit. This records a passed audit dated today, and Last audited updates.</p></div>
      <div class="ov-f"><button class="btn" data-a="close">Back to form</button><button class="btn okb" data-a="confirmSame">Yes, submit</button></div>`);
  const audience=draft.aud.join(', '), info={price,audience,learningPlan,learningPlanName,lab:!!draft.lab}, ts=Date.now();
  const started=c.lockedAt?` · started ${fmtDT(c.lockedAt)}`:'';
  if(draft.crit.includes('No')){
    const bad=draft.issues.findIndex(x=>!x.desc.trim()||!x.cat);
    if(bad>-1)return err(`Issue ${bad+1}: describe it and choose an issue category.`);
    if(draft.re&&!draft.ok){const n=draft.crit.filter(v=>v==='No').length,k=draft.issues.length;
      return openModal(`<div class="ov-h"><h3>Mark ${esc(c.code)} Non-compliant?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
        <div class="ov-b"><p style="margin:0">${n} criteri${n>1?'a':'on'} marked No. The course changes from Compliant to Non-compliant and ${k} case${k>1?'s are':' is'} created.</p></div>
        <div class="ov-f"><button class="btn" data-a="close">Back to form</button><button class="btn danger" data-a="confirmFail">Mark Non-compliant</button></div>`)}
    c.price=price;c.audience=audience;c.learningPlan=learningPlan;c.learningPlanName=learningPlanName;c.lab=!!draft.lab;
    const a=addAudit(c,'Failed',draft.crit.map(v=>v||'Yes'),info,draft.issues.map(x=>({...x})));
    const made=draft.issues.map(x=>{const t={id:'CASE-'+S.seq.t++,courseId:c.id,auditId:a.id,category:x.cat,detail:x.desc.trim(),status:'New',createdAt:ts,createdBy:user.name,
      escalatedAt:null,escalatedBy:null,fixDate:null,notes:[],justification:null,rejection:null,closedAt:null,closedAs:null};S.tickets.push(t);return t});
    c.health='Unhealthy';c.auditorStatus='In Progress';c.cycleAuditId=a.id;c.lastAudited=ts;c.lastAuditor=user.name;c.auditCount=fullAudits(c).length;
    log({courseId:c.id,ticketIds:made.map(t=>t.id),action:'Audit failed',detail:`${made.length} case(s) created: ${made.map(t=>`${t.id} ${t.category}`).join(', ')}${started}`});
    var msg=`Non-compliant · created ${made.map(t=>t.id).join(', ')}`, fill='--bad', label=`${made.length} case${made.length>1?'s':''} created`;
  }else{
    c.price=price;c.audience=audience;c.learningPlan=learningPlan;c.learningPlanName=learningPlanName;c.lab=!!draft.lab;
    addAudit(c,'Passed',[...draft.crit],info);
    c.health='Healthy';c.auditorStatus='Completed';c.auditCount=fullAudits(c).length;c.lastAudited=ts;c.lastAuditor=user.name;
    log({courseId:c.id,action:'Audit passed',detail:`Iteration ${c.auditCount}${started}`});
    var msg=`Compliant · audit counter now ${c.auditCount}`, fill='--ok', label='Passed ✓';
  }
  c.lockedBy=null;c.lockedAt=null;draft=null;save();
  // fill the button, fold the form away, then land on the Courses list with this row highlighted
  const done=()=>{filter='all';search='';catFilter='';csF='';domainF='';asgF='';labF=false;tkF='';auditedF='';page=1;flashId=c.id;go('courses');toast(msg)};
  const b=$('#submitBtn'),x=$('#auditForm')?.parentElement;
  if(!b||matchMedia('(prefers-reduced-motion: reduce)').matches)return done();
  b.disabled=true;b.style.setProperty('--fill',`var(${fill})`);b.classList.add('filling');
  setTimeout(()=>{b.querySelector('span').textContent=label;b.classList.add('done')},450);
  setTimeout(()=>x?.classList.remove('done','open'),900);
  setTimeout(done,1350);
}

/* ---------- dashboard ---------- */
// how often each criterion was marked No, laid out like the category panel
function critPanel(){
  const runs=S.audits.filter(a=>a.checklist?.length);
  const rows=CRIT_PROBLEM.map((l,i)=>[l,runs.filter(a=>a.checklist[i]==='No').length]).filter(r=>r[1]).sort((a,b)=>b[1]-a[1]);
  const max=Math.max(1,...rows.map(r=>r[1]));
  return `<div class="panel"><div class="panel-h"><h3>Most common problems</h3><span class="muted small">Number of audits where each check failed</span></div>
    <div class="bars wide">${rows.length?rows.map(([l,n])=>`<div class="bar"><span>${esc(l)}</span><div class="track"><div class="fill" style="width:${n/max*100}%;background:var(--bad)"></div></div><span class="v">${n}</span></div>`).join('')
    :`<span class="muted">${runs.length?'No problems found':'No audits yet'}</span>`}</div></div>`;
}
// long dashboard lists show the first few; the rest open on request
const LIST_MAX=5, listOpen=new Set();
// everything past its deadline, in one list: the longest overdue first
const ALERT_KINDS=[['audit','Not audited'],['esc','Not escalated'],['fix','No fix date'],['eta','Fix date missed']];
let alertF='all';
function alertRows(){const rows=[];
  S.courses.filter(auditLate).forEach(c=>rows.push({kind:'audit',c,t:null,owner:'Auditors',late:Math.max(1,daysSince(pendingSince(c))-AUDIT_DAYS)}));
  S.tickets.filter(t=>t.status!==CLOSED).forEach(t=>{const c=course(t.courseId);
    if(isOverdue(t))rows.push(t.status==='New'?{kind:'esc',c,t,owner:'Not assigned',late:Math.max(1,daysSince(slaFrom(t))-7)}:{kind:'fix',c,t,owner:t.escalatedBy||'—',late:Math.max(1,daysSince(slaFrom(t))-7)});
    else if(etaMissed(t))rows.push({kind:'eta',c,t,owner:t.escalatedBy||'—',late:etaMissed(t)})});
  return rows.sort((a,b)=>b.late-a.late)}
function alertPanel(){const all=alertRows(),count=k=>all.filter(r=>r.kind===k).length,kinds=ALERT_KINDS.filter(([k])=>count(k));
  if(!all.length)return `<div class="panel alert-panel calm" id="alertPanel"><h3>Needs attention <b class="alert-n">0</b></h3><span class="muted">Nothing is overdue.</span></div>`;
  if(alertF!=='all'&&!count(alertF))alertF='all';
  const rows=alertF==='all'?all:all.filter(r=>r.kind===alertF),label=k=>ALERT_KINDS.find(x=>x[0]===k)[1],shown=listOpen.has('alerts')?rows:rows.slice(0,LIST_MAX);
  return `<div class="panel alert-panel" id="alertPanel"><div class="panel-h"><h3>Needs attention <b class="alert-n">${all.length}</b></h3>
    <div class="alert-chips">${kinds.length>1?`<button class="fchip" data-a="alertF" data-id="all" aria-pressed="${alertF==='all'}">All <b>${all.length}</b></button>`:''}${kinds.map(([k,l])=>`<button class="fchip" data-a="alertF" data-id="${k}" aria-pressed="${alertF===k}">${l} <b>${count(k)}</b></button>`).join('')}</div></div>
    <div class="tbl-wrap"><table class="alert-tbl"><thead><tr><th>Problem</th><th>Course</th><th>Case</th><th>Owner</th><th>Assigned to</th><th>Late by</th></tr></thead><tbody>
    ${shown.map(r=>`<tr class="click" data-a="open" data-id="${r.c.id}" tabindex="0"><td class="nowrap"><span class="alert-kind k-${r.kind}">${label(r.kind)}</span></td><td><span class="mono">${esc(r.c.code)}</span><div class="muted small">${esc(r.c.name)}</div></td><td>${r.t?`<span class="mono nowrap">${r.t.id}</span><div class="muted small">${esc(r.t.category)}</div>`:'<span class="muted">—</span>'}</td><td class="nowrap">${esc(r.owner)}</td><td class="nowrap">${r.t&&assignable(r.t)?(r.t.assignedTo?esc(r.t.assignedTo):'<span class="muted">Not assigned</span>'):'<span class="muted">—</span>'}</td><td class="nowrap move-hi">${r.late}d</td></tr>`).join('')}</tbody></table></div>
    ${rows.length>LIST_MAX?`<div><button class="link" data-a="toggleAlerts">${listOpen.has('alerts')?'Show less':`+${rows.length-LIST_MAX} more`}</button></div>`:''}</div>`}
const moreBtn=(n,k)=>n>LIST_MAX?` <button class="link" data-a="toggleList" data-id="${k}">${listOpen.has(k)?'Show less':`+${n-LIST_MAX} more`}</button>`:'';
// the reason behind a case's latest fix date move: the note saved with it
function moveReason(t){const ls=S.logs.filter(l=>l.ticketId===t.id),i=ls.map(l=>l.action).lastIndexOf('Fix date changed');
  return i>-1?ls.slice(i+1).find(l=>['Note added','Stakeholder note','SELM note'].includes(l.action))?.detail||'':''}
// open cases whose fix date has moved, most moved first
function movesPanel(open){
  const rows=open.filter(t=>movesOf(t)).sort((a,b)=>movesOf(b)-movesOf(a)||a.fixDate-b.fixDate);
  return `<div class="panel"><h3>Fix date changes (${rows.length})</h3>${rows.length?`<div class="tbl-wrap"><table><thead><tr><th>Case</th><th>Course</th><th>Owner</th><th>Moved</th><th>First ETA</th><th>Current ETA</th><th>Latest reason</th></tr></thead><tbody>
    ${rows.slice(0,listOpen.has('moves')?rows.length:LIST_MAX).map(t=>{const c=course(t.courseId),n=movesOf(t);return `<tr><td class="nowrap"><button class="link mono" data-a="open" data-id="${t.courseId}">${t.id}</button></td><td>${c?esc(c.code):'—'}</td><td class="nowrap">${esc(t.escalatedBy||'—')}</td>
      <td class="mono${n>=2?' move-hi':''}">${n}×</td><td class="mono nowrap">${fmtD(t.firstFix)}</td>
      <td class="mono nowrap${etaMissed(t)?' move-hi':''}">${fmtD(t.fixDate)}</td><td class="move-why">${esc(moveReason(t))||'—'}</td></tr>`}).join('')}</tbody></table></div>${moreBtn(rows.length,'moves')}`
    :'<span class="muted">No open case has changed its fix date.</span>'}</div>`;
}
// active courses of each domain by status; courses without a domain are listed last, only if there are any
function domainRows(live){
  return [...DOMAINS,''].map(d=>{const cs=live.filter(c=>(c.domain||'')===d),n=k=>cs.filter(c=>stage(c)===k).length;
    return {key:d||'none',name:d||'No category',all:cs.length,healthy:n('healthy'),issues:n('issues'),verify:n('verify'),audit:n('audit')}}).filter(r=>r.key!=='none'||r.all)}
function domainPanel(){
  const rows=domainRows(S.courses.filter(c=>stage(c)!=='disc')),cell=(r,k,tone)=>`<td class="num">${r[k]?`<span style="color:var(${tone});font-weight:600">${r[k]}</span>`:'<span class="muted">0</span>'}</td>`;
  return `<div class="panel"><div class="panel-h"><h3>Courses by category</h3><span class="muted small">Active courses</span></div><div class="tbl-wrap"><table class="dom-tbl"><thead><tr><th>Category</th><th class="num">Compliant</th><th class="num">Non-compliant</th><th class="num">Ready to revalidate</th><th class="num">Pending audit</th><th class="num">Total</th></tr></thead><tbody>
    ${rows.map(r=>`<tr class="click" data-a="domGo" data-id="${esc(r.key)}" tabindex="0"><td><b>${esc(r.name)}</b></td>${cell(r,'healthy','--ok')}${cell(r,'issues','--bad')}${cell(r,'verify','--pv')}${cell(r,'audit','--warn')}<td class="num"><b>${r.all}</b></td></tr>`).join('')}</tbody></table></div></div>`}
function vDash(){
  const cs={};STAGES.forEach(([k])=>cs[k]=0);S.courses.forEach(c=>{if(stage(c)!=='disc')cs.all++;cs[stage(c)]++});
  const open=S.tickets.filter(t=>t.status!==CLOSED), overdue=S.tickets.filter(isOverdue), lateAud=S.courses.filter(auditLate), notEsc=overdue.filter(t=>t.status==='New'), noFix=overdue.filter(t=>t.status!=='New'), missed=open.filter(etaMissed);
  const catCounts=CATS.map(c=>[c,open.filter(t=>t.category===c).length]).filter(x=>x[1]);
  const maxC=Math.max(1,...catCounts.map(x=>x[1]));
  const etaT=S.tickets.filter(t=>WORKING.includes(t.status));
  const thisYear=new Date().getFullYear(),weekLabel=d=>d&&new Date(d).getFullYear()!==thisYear?`${week(d)} ${new Date(d).getFullYear()}`:week(d);
  const buckets={};etaT.forEach(t=>{const k=weekLabel(t.fixDate);(buckets[k]=buckets[k]||[]).push(t)});
  const bKeys=Object.keys(buckets).sort((a,b)=>a==='TBD'?1:b==='TBD'?-1:Math.min(...buckets[a].map(t=>t.fixDate))-Math.min(...buckets[b].map(t=>t.fixDate)));
  const maxB=Math.max(1,...bKeys.map(k=>buckets[k].length));
  // every card opens the Courses page: course cards filter by status, case cards bring those cases' courses to the top
  const m=(v,l,t,k)=>`<button class="metric" data-a="dashGo" data-id="c:${k}" style="--tone:var(${t})"><b>${v}</b><span>${l}</span></button>`;
  const tm=(v,l,t,k)=>`<button class="metric" data-a="dashGo" data-id="t:${k}" style="--tone:var(${t})"><b>${v}</b><span>${l}</span></button>`;
  const from=rptFrom??dayStart(Date.now()-6*DAY), to=rptTo??dayStart(Date.now());
  const inR=S.logs.filter(l=>l.ts>=from&&l.ts<to+DAY), cnt=a=>inR.filter(l=>l.action===a).length;
  return `<div class="head"><h2>Dashboard</h2>${isAud()?`<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-a="samples">${S.courses.some(c=>c.sample)?'Remove overdue testing':'Add overdue testing'}</button><button class="btn sm" data-a="reset">Clear all data</button></div>`:''}</div>
  <span class="sec-label">Courses</span>
  <div class="metric hero" style="--tone:var(--accent)"><button class="hero-link" data-a="dashGo" data-id="c:all"><b>${cs.all}</b><span>Active courses</span></button><small class="hero-sla${lateAud.length?' bad':''}">${lateAud.length} not audited in ${AUDIT_DAYS}d</small>${foldBtn('courses')}</div>
  <div class="fold-box${fold.courses?' shut':''}" id="fold-courses"><div class="metrics">${m(cs.healthy,'Compliant','--ok','healthy')}${m(cs.issues,'Non-compliant','--bad','issues')}${m(cs.verify,'Ready to revalidate','--pv','verify')}${m(cs.audit,'Pending audit','--warn','audit')}</div></div>
  ${domainPanel()}
  ${alertPanel()}
  <span class="sec-label">Cases</span>
  <div class="metric hero" style="--tone:var(--accent)"><button class="hero-link" data-a="dashGo" data-id="t:open"><b>${open.length}</b><span>Open cases</span></button><small class="hero-sla${overdue.length||missed.length?' bad':''}">${notEsc.length} not escalated in 7d · ${noFix.length} no fix date in 7d · ${missed.length} ETA missed</small>${foldBtn('cases')}</div>
  <div class="fold-box${fold.tickets?' shut':''}" id="fold-tickets"><div class="metrics">${tm(S.tickets.filter(t=>t.status==='New').length,'New','--warn','New')}${tm(S.tickets.filter(t=>t.status==='Retest Failed').length,'Retest Failed','--bad','Retest Failed')}${tm(S.tickets.filter(t=>t.status==='Escalated').length,'Escalated','--info','Escalated')}${tm(S.tickets.filter(t=>t.status==='In Progress').length,'In Progress','--accent','In Progress')}${tm(S.tickets.filter(t=>t.status===PV_RES||t.status===PV_DIS).length,'Waiting for verification','--pv','verify')}</div></div>
  <div class="grid2">
    <div class="panel"><h3>Open cases by issue category</h3><div class="bars">${catCounts.length?catCounts.map(([c,n])=>`<div class="bar"><span>${esc(c)}</span><div class="track"><div class="fill" style="width:${n/maxC*100}%"></div></div><span class="v">${n}</span></div>`).join(''):'<span class="muted">No open cases</span>'}</div></div>
    <div class="panel"><h3>Fix ETA by week</h3><div class="bars">${bKeys.length?bKeys.map(k=>`<div class="bar"><span class="mono">${k}</span><div class="track"><div class="fill" style="width:${buckets[k].length/maxB*100}%;${k==='TBD'?'background:var(--warn)':''}"></div></div><span class="v">${buckets[k].length}</span></div>`).join(''):'<span class="muted">Nothing scheduled</span>'}</div></div>
  </div>
  ${movesPanel(open)}
  ${critPanel()}
  <div class="panel"><div class="panel-h"><h3>Status report</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end"><label class="field"><span>From</span><input type="date" id="rFrom" value="${toInput(from)}"></label>
    <label class="field"><span>To</span><input type="date" id="rTo" value="${toInput(to)}"></label>
    <button class="btn sm" data-a="rToday">Today</button><button class="btn sm" data-a="rWeek">7 days</button>${isAud()?'<button class="btn sm primary" data-a="exportReport">Export</button>':''}</div></div>
    <div class="kv"><div><b>${cnt('Audit passed')}</b><span>Audits passed</span></div><div><b>${cnt('Audit failed')}</b><span>Audits failed</span></div>
    <div><b>${inR.reduce((n,l)=>n+(l.ticketIds?.length||0),0)+cnt('Added after audit')}</b><span>Cases opened</span></div><div><b>${cnt('Escalated')}</b><span>Escalated</span></div>
    <div><b>${cnt('Case closed')}</b><span>Cases closed</span></div><div><b>${inR.filter(l=>l.action==='Case closed'&&/self-approved/.test(l.detail)).length}</b><span>Self-approved</span></div><div><b>${cnt('Retest failed')+cnt('Cancellation rejected')+cnt('Discontinuation rejected')}</b><span>Sent back</span></div></div></div>`;
}

/* ---------- team ---------- */
// what each auditor has done: audits they submitted (re-verifications after fixes counted apart),
// issues they raised and fixes they approved; the period chips switch between this month and all time
let teamP='month';
const REVERIFY='Re-verification after fixes';
const inPeriod=t=>{if(teamP==='all')return true;const n=new Date();return t>=new Date(n.getFullYear(),n.getMonth(),1).getTime()};
function auditorStats(name){
  const all=S.audits.filter(a=>a.auditor===name), runs=all.filter(a=>a.note!==REVERIFY&&inPeriod(a.date));
  return {audits:runs.length,courses:new Set(runs.map(a=>a.courseId)).size,issues:S.tickets.filter(t=>t.createdBy===name&&inPeriod(t.createdAt)).length,
    verified:S.logs.filter(l=>l.actor===name&&l.action==='Case closed'&&ticket(l.ticketId)?.closedAs==='Resolved'&&!ticket(l.ticketId)?.selfApproved&&inPeriod(l.ts)).length,last:Math.max(0,...all.filter(a=>a.note!==REVERIFY).map(a=>a.date))||null};
}
const periodChips=()=>`<div class="chips-bar">${[['month','This month'],['all','All time']].map(([k,l])=>`<button class="fchip" data-a="teamP" data-id="${k}" aria-pressed="${teamP===k}">${l}</button>`).join('')}</div>`;
const avatar=(u,cls)=>`<span class="avatar${cls?' '+cls:''}" aria-hidden="true">${esc(u.name[0])}</span>`;
// Team: which cases each SELM holds, so someone can cover while they are away, and what each auditor did
const tkLabel=t=>t.status===PV_RES?'Waiting for verification':t.status===PV_DIS?'Waiting for verification (cancel)':t.status;
function ownerStats(name){
  const open=S.tickets.filter(t=>t.status!==CLOSED&&t.escalatedBy===name),by=st=>open.filter(t=>t.status===st).length;
  return {open,late:open.filter(t=>WORKING.includes(t.status)&&tkFlag(t)),esc:by('Escalated'),prog:by('In Progress'),failed:by('Retest Failed'),
    wait:open.filter(t=>t.status===PV_RES||t.status===PV_DIS).length,
    takenFrom:S.logs.filter(l=>l.action==='Taken over'&&l.detail===`from ${name}`&&Date.now()-l.ts<30*DAY),
    last:Math.max(0,...S.logs.filter(l=>l.actor===name&&l.ticketId).map(l=>l.ts))||null}}
// late cases first, then the nearest fix date
function ownedTable(list){
  const late=t=>WORKING.includes(t.status)&&tkFlag(t)?1:0,sorted=[...list].sort((a,b)=>late(b)-late(a)||(a.fixDate||9e15)-(b.fixDate||9e15));
  return `<div class="tbl-wrap"><table class="owned-tbl"><thead><tr><th>Case</th><th>Course</th><th>Status</th><th>Fix date</th><th></th></tr></thead><tbody>${sorted.map(t=>{
    const c=course(t.courseId),f=WORKING.includes(t.status)?tkFlag(t):'';
    return `<tr><td><span class="mono">${esc(t.id)}</span><div class="muted small">${esc(t.category)} · ${esc(t.detail)}</div></td>
      <td>${c?`<button class="link mono" data-a="open" data-id="${c.id}">${esc(c.code)}</button><div class="muted small">${esc(c.name)}</div>`:'—'}</td>
      <td class="nowrap">${esc(tkLabel(t))}${f?`<span class="aud-sla late">${esc(f)}</span>`:''}</td>
      <td class="mono nowrap">${t.fixDate?fmtD(t.fixDate):'—'}</td>
      <td class="nowrap">${canWork()&&WORKING.includes(t.status)&&t.escalatedBy!==user.name?`<button class="btn sm" data-a="takeOver" data-id="${t.id}"><span aria-hidden="true">⇄</span> Take over</button>`:''}</td></tr>`}).join('')}</tbody></table></div>`}
function ownedPanel(u){const s=ownerStats(u.name);
  const taken=s.takenFrom.length?`<div class="panel"><h3>Taken over from ${esc(u.name)} (last 30 days)</h3><div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Case</th><th>Course</th><th>Taken by</th></tr></thead><tbody>${
    [...s.takenFrom].sort((a,b)=>b.ts-a.ts).map(l=>{const c=course(l.courseId);return `<tr><td class="mono nowrap">${fmtD(l.ts)}</td><td class="mono">${esc(l.ticketId)}</td>
      <td>${c?`<button class="link mono" data-a="open" data-id="${c.id}">${esc(c.code)}</button>`:'—'}</td><td>${esc(l.actor)}</td></tr>`}).join('')}</tbody></table></div></div>`:'';
  return `<div class="panel"><h3>Open cases (${s.open.length})</h3>${s.open.length?ownedTable(s.open):'<span class="muted">No open cases.</span>'}</div>${taken}`}
function vSelm(u){const s=ownerStats(u.name),k=(v,l,cls)=>`<div${cls?` class="${cls}"`:''}><b>${v}</b><span>${l}</span></div>`;
  return `<button class="link back" data-a="go" data-id="team">← Team</button>
  <div class="panel"><div class="tm-top">${avatar(u,'lg')}<div><h2>${esc(u.name)}${u.id===user.id?'<span class="you">You</span>':''}</h2><span class="muted small">SELM · last active ${fmtD(s.last)}</span></div></div>
    <div class="kv">${k(s.open.length,'Open cases')}${k(s.esc,'Escalated')}${k(s.prog,'In Progress')}${k(s.failed,'Retest Failed')}${k(s.wait,'Waiting for verification')}${k(s.late.length,'Late',s.late.length?'late':'')}</div></div>
  ${ownedPanel(u)}`}
// open cases each stakeholder team is handling, by case status and by what the team reported
function teamStats(team){
  const open=S.tickets.filter(t=>t.status!==CLOSED&&assignable(t)&&(team?t.assignedTo===team:!t.assignedTo)),by=st=>open.filter(t=>t.status===st).length,sh=v=>open.filter(t=>(t.shStatus||'')===v).length;
  return {open,late:open.filter(t=>WORKING.includes(t.status)&&tkFlag(t)).length,esc:by('Escalated'),prog:by('In Progress'),failed:by('Retest Failed'),
    wait:open.filter(t=>t.status===PV_RES||t.status===PV_DIS).length,sh:[...listAll('shStatus').map(v=>[v,sh(v)]),['Not set',sh('')]]}}
function teamSection(){
  const cards=allTeams().map(x=>({name:x,key:x,s:teamStats(x)})).filter(c=>activeTeams().includes(c.name)||c.s.open.length),none=teamStats(null);
  if(none.open.length)cards.push({name:'Not assigned',key:'none',s:none});
  return `<section class="team-sec"><div class="team-sec-h"><h3>Stakeholders</h3><span class="muted small">Open cases each team is handling. Open a card to see its cases on the Courses page.</span>${isAdmin()?'<button class="btn sm" data-a="go" data-id="admin">Manage in Admin</button>':''}</div>
  <div class="team">${cards.map(({name,key,s})=>`<button class="tm-card" data-a="teamGo" data-id="${esc(key)}">
    <div class="tm-top"><span class="avatar sq" aria-hidden="true">${esc(teamInitial(name))}</span><div><b>${esc(name)}</b><span class="muted small">${key==='none'?'Escalated before teams were required':teamRecs().find(r=>r.name===key)?.hidden?'Hidden team':'Stakeholder team'}</span></div>${s.late?`<span class="tm-late">${s.late} late</span>`:''}</div>
    <div class="tm-big"><b>${s.open.length}</b><span>open case${s.open.length===1?'':'s'}</span></div>
    <div class="tm-kv"><span><b>${s.esc}</b> Escalated</span><span><b>${s.prog}</b> In Progress</span><span><b>${s.failed}</b> Retest Failed</span><span><b>${s.wait}</b> Waiting for verification</span></div>
    <div class="tm-kv tm-sh"><span class="muted small">Stakeholder status</span>${s.sh.filter(([,n])=>n).map(([v,n])=>`<span><b>${n}</b> ${esc(v)}</span>`).join('')||'<span class="muted small">—</span>'}</div>
  </button>`).join('')}</div></section>`}
/* ---------- admin ---------- */
// what each list holds, where its names are used, and how a rename or merge moves them
const reAud=(v,o,n)=>[...new Set(audList(v).map(a=>a===o?n:a))].join(', ');
const LIST_META={
  teams:{label:'Teams',one:'team',hint:'Who a case is escalated to. Each team gets its own notes column in Export for SELM.',
    uses:n=>S.tickets.filter(t=>t.assignedTo===n||(t.shNotes||[]).some(x=>x.team===n)).length,unit:'case',
    move:(o,n)=>{S.tickets.forEach(t=>{if(t.assignedTo===o)t.assignedTo=n;(t.shNotes||[]).forEach(x=>{if(x.team===o)x.team=n})});if(TEAM_NOTES[o]&&!TEAM_NOTES[n])TEAM_NOTES[n]=TEAM_NOTES[o];if(asgF===o)asgF=n}},
  domains:{label:'Categories',one:'category',hint:'Every course has one category.',
    uses:n=>S.courses.filter(c=>c.domain===n).length,unit:'course',
    move:(o,n)=>{S.courses.forEach(c=>{if(c.domain===o)c.domain=n});if(domainF===o)domainF=n}},
  categories:{label:'Issue categories',one:'category',hint:'Each case has one category.',
    uses:n=>S.tickets.filter(t=>t.category===n).length,unit:'case',extra:n=>S.audits.some(a=>(a.issues||[]).some(i=>i.cat===n)),
    move:(o,n)=>{S.tickets.forEach(t=>{if(t.category===o)t.category=n});S.audits.forEach(a=>(a.issues||[]).forEach(i=>{if(i.cat===o)i.cat=n}));if(catFilter===o)catFilter=n}},
  audiences:{label:'Catalog audiences',one:'audience',hint:'A course can have several audiences.',
    uses:n=>S.courses.filter(c=>audList(c.audience).includes(n)).length,unit:'course',extra:n=>S.audits.some(a=>audList(a.audience).includes(n)),
    move:(o,n)=>{S.courses.forEach(c=>{c.audience=reAud(c.audience,o,n)});S.audits.forEach(a=>{if(a.audience)a.audience=reAud(a.audience,o,n)})}},
  shStatus:{label:'Stakeholder status',one:'status',hint:'What the team reported about the fix.',
    uses:n=>S.tickets.filter(t=>t.shStatus===n).length,unit:'case',
    move:(o,n)=>{S.tickets.forEach(t=>{if(t.shStatus===o)t.shStatus=n})}}};
let admTab='teams',admEdit=null,admMerge=null;
function vAdmin(){const k=admTab,m=LIST_META[k],recs=listRecs(k),cnt=n=>m.uses(n),unit=n=>`${cnt(n)} ${m.unit}${cnt(n)===1?'':'s'}`;
  return `<div class="head"><h2>Admin</h2></div>
  <div class="chips-bar adm-tabs">${Object.entries(LIST_META).map(([key,x])=>`<button class="fchip" data-a="admTab" data-id="${key}" aria-pressed="${k===key}">${x.label} <b>${listActive(key).length}</b></button>`).join('')}</div>
  <div class="panel"><div class="panel-h"><h3>${m.label}</h3><span class="muted small">${m.hint}</span></div>
    <div class="adm-add"><input type="text" id="admNew" maxlength="40" placeholder="New ${m.one}" autocomplete="off" aria-label="New ${m.one}"><button class="btn primary sm" data-a="admAdd">Add</button><span class="err" id="admErr"></span></div>
    <div class="adm-list">${recs.map((r,i)=>admEdit===r.name?`<div class="adm-row editing"><input type="text" id="admName" maxlength="40" value="${esc(r.name)}" aria-label="Name"><button class="btn primary sm" data-a="admRenameSave">Save</button><button class="btn sm" data-a="admRenameBack">Cancel</button><span class="err" id="admRenErr"></span></div>`
      :`<div class="adm-row${r.hidden?' off':''}"><b>${esc(r.name)}</b><span class="muted small">${unit(r.name)}${r.hidden?' · hidden':''}</span>
        <span class="adm-act"><button class="btn sm" data-a="admRename" data-id="${i}">Rename</button><button class="btn sm" data-a="admHide" data-id="${i}">${r.hidden?'Show':'Hide'}</button>${cnt(r.name)||m.extra?.(r.name)?'':`<button class="btn danger sm" data-a="admDel" data-id="${i}">Delete</button>`}</span></div>`).join('')}</div>
    <p class="muted small" style="margin:0">A hidden ${m.one} can't be picked any more; what already uses it stays. Rename to a name that's already on the list to merge the two. Delete shows only when nothing uses it.</p></div>`}
// names: one space between words, at most 40 characters, and no repeats whatever the capitals
const admName=v=>String(v??'').replace(/\s+/g,' ').trim();
const admFind=(k,v)=>listAll(k).find(x=>impKey(x)===impKey(v));
function admDone(msg){save();syncLists();render();if(msg)toast(msg)}
function vTeam(){
  const you=u=>u.id===user.id?'<span class="you">You</span>':'';
  const selms=USERS.filter(u=>u.role==='SELM').map(u=>({u,s:ownerStats(u.name)}));
  const rows=USERS.filter(u=>u.role==='Auditor').map(u=>({u,s:auditorStats(u.name),o:ownerStats(u.name).open.length})).sort((a,b)=>b.s.audits-a.s.audits||b.s.verified-a.s.verified);
  const max=Math.max(1,...rows.map(r=>r.s.audits));
  return `<div class="head"><h2>Team</h2></div>
  ${teamSection()}
  <section class="team-sec"><div class="team-sec-h"><h3>SELMs</h3><span class="muted small">Open cases each SELM holds. Open a card to see them, and take over while someone is away.</span></div>
  <div class="team">${selms.map(({u,s})=>`<button class="tm-card" data-a="openAuditor" data-id="${u.id}">
    <div class="tm-top">${avatar(u)}<div><b>${esc(u.name)}${you(u)}</b><span class="muted small">Last active ${fmtD(s.last)}</span></div>${s.late.length?`<span class="tm-late">${s.late.length} late</span>`:''}</div>
    <div class="tm-big"><b>${s.open.length}</b><span>open case${s.open.length===1?'':'s'}</span></div>
    <div class="tm-kv"><span><b>${s.esc}</b> Escalated</span><span><b>${s.prog}</b> In Progress</span><span><b>${s.failed}</b> Retest Failed</span><span><b>${s.wait}</b> Waiting for verification</span></div>
    ${s.takenFrom.length?`<span class="muted small">${s.takenFrom.length} taken over by others in the last 30 days</span>`:''}
  </button>`).join('')}</div></section>
  <section class="team-sec"><div class="team-sec-h"><h3>Auditors</h3>${periodChips()}<span class="muted small">Audits each auditor submitted ${teamP==='month'?'this month':'so far'}.</span></div>
  <div class="team">${rows.map(({u,s,o},i)=>`<button class="tm-card" data-a="openAuditor" data-id="${u.id}">
    <div class="tm-top">${avatar(u)}<div><b>${esc(u.name)}${you(u)}</b><span class="muted small">Last audit ${fmtD(s.last)}</span></div>${s.audits?`<span class="tm-rank">#${i+1}</span>`:''}</div>
    <div class="tm-big"><b>${s.audits}</b><span>audit${s.audits===1?'':'s'}</span></div>
    <div class="track"><div class="fill" style="width:${s.audits/max*100}%"></div></div>
    <div class="tm-kv"><span><b>${s.courses}</b> course${s.courses===1?'':'s'}</span><span><b>${s.issues}</b> issue${s.issues===1?'':'s'} raised</span><span><b>${s.verified}</b> fix${s.verified===1?'':'es'} verified</span>${o?`<span><b>${o}</b> open case${o===1?'':'s'}</span>`:''}</div>
  </button>`).join('')}</div></section>`;
}
function vAuditor(){
  const u=USERS.find(x=>x.id===view.id)||USERS[0];if(u.role==='SELM')return vSelm(u);
  const s=auditorStats(u.name),own=ownerStats(u.name);
  const all=S.audits.filter(a=>a.auditor===u.name).sort((a,b)=>b.date-a.date),listed=all.filter(a=>a.note!==REVERIFY);
  // audits per month over the last six months, oldest first
  const n=new Date(), per=[...Array(6)].map((_,i)=>{const m=new Date(n.getFullYear(),n.getMonth()-5+i,1),end=new Date(m.getFullYear(),m.getMonth()+1,1).getTime();
    return [`${MONTHS[m.getMonth()]} ${m.getFullYear()}`,all.filter(a=>a.note!==REVERIFY&&a.date>=m.getTime()&&a.date<end).length]});
  const max=Math.max(1,...per.map(p=>p[1])), k=(v,l)=>`<div><b>${v}</b><span>${l}</span></div>`;
  return `<button class="link back" data-a="go" data-id="team">← Team</button>
  <div class="panel"><div class="tm-top">${avatar(u,'lg')}<div><h2>${esc(u.name)}${u.id===user.id?'<span class="you">You</span>':''}</h2><span class="muted small">${u.role} · last audit ${fmtD(s.last)}</span></div>${periodChips()}</div>
    <div class="kv">${k(s.audits,'Audits')}${k(s.courses,'Courses audited')}${k(s.issues,'Issues raised')}${k(s.verified,'Fixes verified')}</div></div>
  ${own.open.length||own.takenFrom.length?ownedPanel(u):''}
  <div class="panel"><h3>Audits per month</h3><div class="bars">${per.map(([l,v])=>`<div class="bar"><span class="mono">${l}</span><div class="track"><div class="fill" style="width:${v/max*100}%"></div></div><span class="v">${v}</span></div>`).join('')}</div></div>
  <div class="panel"><h3>All audits (${listed.length})</h3>${listed.length?`<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Course</th><th>Result</th><th>Issues</th></tr></thead><tbody>
    ${listed.map(a=>{const c=course(a.courseId);return `<tr><td class="mono nowrap">${fmtD(a.date)}</td><td>${c?`<button class="link mono" data-a="open" data-id="${c.id}">${esc(c.code)}</button> <span class="muted small">${esc(c.name)}</span>`:'<span class="muted">Deleted course</span>'}</td>
      <td class="nowrap">${pill(a.result)}</td><td class="mono">${a.issues?.length||'—'}</td></tr>`}).join('')}</tbody></table></div>`
    :'<span class="muted">No audits yet.</span>'}</div>`;
}

/* ---------- history ---------- */
function histRows(){
  const q=histQ.trim().toLowerCase();
  const rows=S.logs.filter(l=>{const c=course(l.courseId);return !q||[l.actor,l.action,l.detail,l.ticketId,(l.ticketIds||[]).join(' '),c?.code,c?.name].join(' ').toLowerCase().includes(q)}).sort((a,b)=>b.ts-a.ts);
  return `  ${rows.length?rows.map(l=>{const c=course(l.courseId);return `<tr><td class="mono nowrap">${fmtDT(l.ts)}</td><td class="nowrap">${esc(l.actor)}</td>
  <td class="mono nowrap">${c?`<button class="link" data-a="open" data-id="${c.id}">${esc(c.code)}</button>`:''}</td>
  <td class="nowrap">${esc(l.action)}${l.ticketId?` <span class="mono muted">${l.ticketId}</span>`:''}</td><td>${esc(l.detail)}</td></tr>`}).join('')
  :`<tr><td colspan="5" class="empty">${S.logs.length?'No matches.':'Nothing has happened yet.'}</td></tr>`}`;
}
function vHistory(){
  return `<div class="head"><h2>History</h2><input type="search" id="histQ" placeholder="Search code, person, case…" value="${esc(histQ)}" aria-label="Search history" style="width:min(300px,100%)"></div>
  <div class="tbl-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Course</th><th>Action</th><th>Detail</th></tr></thead><tbody id="histRows">${histRows()}</tbody></table></div>`;
}

/* ---------- modals ---------- */
function openModal(html){$('#overlay').innerHTML=`<div class="scrim"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`}
function closeOv(){$('#overlay').innerHTML='';
  // the list behind an import only changes once the result has been shown
  if(impPending){impFlash=impPending;impPending=null;go('courses')}}

/* ---------- actions ---------- */
function closeCycle(c){
  if(openOf(c.id).length)return null;
  const cyc=ticketsOf(c.id).filter(t=>t.auditId===c.cycleAuditId);
  // older data: a case closed as "Discontinued" took the whole course with it
  if(cyc.some(t=>t.closedAs==='Discontinued')){
    c.health='Discontinued';c.auditorStatus='Completed';
    log({courseId:c.id,action:'Course discontinued',detail:'Archived and removed from active queues'});
    return 'Course discontinued';
  }
  c.health='Healthy';c.auditorStatus='Completed';
  // a cancelled case was never fixed, so the answers stay as they were and no passed audit is recorded
  const dropped=cyc.filter(t=>t.closedAs==='Cancelled').length;
  if(dropped){log({courseId:c.id,action:'Closed with cancelled cases',detail:`Course Compliant · ${dropped} case(s) cancelled, answers kept`});
    return `Course is Compliant · ${dropped} case${dropped>1?'s':''} cancelled, answers kept`}
  // Last audited and the audit count stay on full audits: this only confirms the fixes, it doesn't check all 8 criteria again
  // every issue is fixed, so the failed criteria become Yes; N/A answers stay N/A
  const prev=S.audits.find(a=>a.id===c.cycleAuditId)?.checklist;
  addAudit(c,'Passed',prev?prev.map(v=>v==='N/A'?'N/A':'Yes'):null,{price:c.price,audience:c.audience},[],'Re-verification after fixes');
  log({courseId:c.id,action:'Re-verification approved',detail:'Course Compliant'});
  return 'Course is Compliant';
}
function log(e){S.logs.push({id:'L'+S.seq.l++,ts:Date.now(),actor:user.name,detail:'',...e})}
function addAudit(c,result,checklist,info,issues,note){
  const a={id:'A'+S.seq.a++,courseId:c.id,date:Date.now(),result,auditor:user.name,checklist,...info,issues:issues||[],note:note||''};
  S.audits.push(a);return a}
// testing courses spread over the domains by their number
const sampleDomain=code=>DOMAINS[+code.replace(/\D/g,'')%DOMAINS.length];
function addSamples(){const now=Date.now(),ago=d=>now-d*DAY,price=299;
  const addCourse=(code,name,raisedAgo,tickets)=>{
    const c={id:'C'+S.seq.c++,sample:true,code,name,type:'ILT',domain:sampleDomain(code),price,audience:'Partner',health:'Unhealthy',auditorStatus:'In Progress',auditCount:1,lastAudited:ago(raisedAgo),lastAuditor:'Rick',lockedBy:null,lockedAt:null,cycleAuditId:null,createdAt:ago(raisedAgo+5)};
    const a={id:'A'+S.seq.a++,courseId:c.id,date:ago(raisedAgo),result:'Failed',auditor:'Rick',checklist:CRITERIA.map((_,i)=>i?'Yes':'No'),price,audience:'Partner',issues:tickets.map(t=>({cat:t.cat,desc:t.desc})),note:''};
    c.cycleAuditId=a.id;S.courses.push(c);S.audits.push(a);
    log({ts:ago(raisedAgo),actor:'Rick',courseId:c.id,action:'Audit failed',detail:`${tickets.length} case(s) created`});
    tickets.forEach(x=>{const t={id:'CASE-'+S.seq.t++,courseId:c.id,auditId:a.id,category:x.cat,detail:x.desc,status:x.status,createdAt:ago(x.raised),createdBy:'Rick',escalatedAt:x.esc?ago(x.esc):null,escalatedBy:x.by||null,fixDate:x.fix?ago(x.fix):null,firstFix:x.first?ago(x.first):null,assignedTo:x.asg||null,notes:[],justification:null,rejection:null,closedAt:null,closedAs:null};
      S.tickets.push(t);
      const at=(d,actor,action,detail)=>log({ts:ago(d),actor,courseId:c.id,ticketId:t.id,action,detail});
      if(x.esc)at(x.esc,x.by,'Escalated','');
      if(x.asg)at(x.esc,'Rick','Assigned',`Not assigned → ${x.asg}`);
      (x.moves||[]).forEach(m=>{at(m.d,x.by,'Fix date changed',`${week(ago(m.from))} → ${week(ago(m.to))} (${fmtD(ago(m.to))})`);at(m.d,x.by,'Note added',m.note);t.notes.push({ts:ago(m.d),by:x.by,text:m.note})})})};
  // waiting for their first audit: one past the deadline, one still inside it
  [['TEST-104','Test: not audited yet',190],['TEST-105','Test: added recently',2]].forEach(([code,name,d])=>{
    const c={id:'C'+S.seq.c++,sample:true,code,name,type:'ILT',domain:sampleDomain(code),price:null,audience:'',health:'Pending Audit',auditorStatus:'Pending',auditCount:0,lastAudited:null,lastAuditor:null,lockedBy:null,lockedAt:null,cycleAuditId:null,createdAt:ago(d)};
    S.courses.push(c);log({ts:ago(d),actor:'Rick',courseId:c.id,action:'Course registered',detail:'Manual entry'})});
  // Healthy courses for the Over 180 days ago filter: two past it, one still inside it
  [['TEST-106','Test: audited 200 days ago',200],['TEST-107','Test: audited 300 days ago',300],['TEST-108','Test: audited 170 days ago',170]].forEach(([code,name,d])=>{
    const c={id:'C'+S.seq.c++,sample:true,code,name,type:'ILT',domain:sampleDomain(code),price,audience:'Partner',health:'Healthy',auditorStatus:'Completed',auditCount:1,lastAudited:ago(d),lastAuditor:'Rick',lockedBy:null,lockedAt:null,cycleAuditId:null,createdAt:ago(d+5)};
    S.courses.push(c);S.audits.push({id:'A'+S.seq.a++,courseId:c.id,date:ago(d),result:'Passed',auditor:'Rick',checklist:CRITERIA.map(()=>'Yes'),price,audience:'Partner',issues:[],note:''});
    log({ts:ago(d),actor:'Rick',courseId:c.id,action:'Audit passed',detail:'Iteration 1'})});
  addCourse('TEST-101','Test: not escalated yet',12,[
    {cat:'Pricing',desc:'Price in the catalog is out of date',status:'New',raised:12},
    {cat:'Content',desc:'Lab guide link is broken',status:'New',raised:9},
    {cat:'Course Setup',desc:'Wrong audience on the course page',status:'New',raised:3}]);
  addCourse('TEST-102','Test: escalated, no fix date',15,[
    {cat:'Edutube',desc:'Video 3 does not play',status:'Escalated',raised:15,esc:10,by:'Gary',asg:'Team A'},
    {cat:'CD PDF',desc:'PDF is missing chapter 4',status:'Escalated',raised:11,esc:8,by:'Jocelyn'},
    {cat:'IT issue',desc:'Login page times out',status:'Escalated',raised:4,esc:2,by:'Gary'}]);
  addCourse('TEST-103','Test: fix date moved and missed',20,[
    {cat:'Learning Plan Setup',desc:'Modules are in the wrong order',status:'In Progress',raised:20,esc:18,by:'Gary',asg:'Team B',first:12,fix:4,
      moves:[{d:11,from:12,to:7,note:'Vendor needs more time'},{d:5,from:7,to:4,note:'Waiting for the new content'}]}]);
}
function removeSamples(){const ids=new Set(S.courses.filter(c=>c.sample).map(c=>c.id));
  S.courses=S.courses.filter(c=>!ids.has(c.id));S.audits=S.audits.filter(a=>!ids.has(a.courseId));S.tickets=S.tickets.filter(t=>!ids.has(t.courseId));S.logs=S.logs.filter(l=>!ids.has(l.courseId));
  if(draft&&ids.has(draft.courseId))draft=null}
function toast(msg){const h=$('#toastHost'),el=document.createElement('div');el.className='toast';el.setAttribute('role','status');el.textContent=msg;
  h.innerHTML='';h.appendChild(el);setTimeout(()=>{el.classList.add('out');setTimeout(()=>el.remove(),300)},2400)}
function tlog(t,action,detail){log({courseId:t.courseId,ticketId:t.id,action,detail:detail||''})}

/* ---------- import ---------- */
// new courses start at Pending audit; existing courses bring their last audit result and open issues with them
const COURSE_TYPES=['Learning Plan','ILT','On-Demand'];
const IMP_NEW=['Course Code','Course Name','Type','Domain'];
const IMP_OLD=[...IMP_NEW,'Course Status','Docebo Price','Audience',...CRITERIA,'Audit Owner','Audit Date','Audit Note','Issue','Category'];
const IMP_COLS={new:IMP_NEW,old:IMP_OLD};
// optional, one value per issue row: where the case already is with SELM and the stakeholder team
// optional course column: Yes or No, blank counts as No
const impLab=v=>{const k=impKey(v);return !k?false:['yes','y','true'].includes(k)?true:['no','n','false'].includes(k)?false:null};
const IMP_ESC=['Escalated To','Escalated By','Escalated Date','Tentative Fix Date','Stakeholder Status'];
const IMP_DATED=['Audit Date','Escalated Date','Tentative Fix Date'];
// "team a" or "Team  A" both mean Team A
const impTeam=v=>{const k=impKey(v);return k?allTeams().find(x=>impKey(x)===k||impKey(x)===k+'team')||'':''};
const impShStatus=v=>SH_STATUS.find(x=>impKey(x)===impKey(v))||'';
const IMP_SHOW=100, IMP_PROBLEMS=500;
let imp=null, xlsxLoad=null, lastImp=null;
const IMP_REPEAT=IMP_OLD.filter(h=>!['Course Code','Issue','Category'].includes(h));
function impSame(h,v){
  if(h==='Type')return impType(v)||impKey(v);
  if(h==='Domain')return impDomain(v)||impKey(v);
  if(h==='Docebo Price')return String(toPrice(v));
  if(h==='Audience')return audList(v).map(impKey).sort().join();
  if(h==='Audit Date')return String(impDate(v));
  return impKey(v)}
// the names people see for the import columns
const IMP_LABEL={'Domain':'Category','Category':'Issue Category'},impLabel=h=>IMP_LABEL[h]||h;
const impKey=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const impText=v=>String(v??'').replace(INVISIBLE,'').trim();
function impType(v){const k=impKey(v);
  if(k==='learningplan'||k==='elearning')return 'Learning Plan'; // the old sheet's E-Learning is Learning Plan here
  if(k==='ilt')return 'ILT';
  if(k==='ondemand'||k==='ondemandclass')return 'On-Demand';
  return ''}
// any capitals and spacing, e.g. "data protection" or "DataProtection"
const impDomain=v=>DOMAINS.find(d=>impKey(d)===impKey(v))||'';
function impAnswer(v,i){const k=impText(v).toLowerCase(),a=k==='yes'?'Yes':k==='no'?'No':k==='n/a'||k==='na'?'N/A':'';return answers(i).includes(a)?a:null}
function impDate(v){
  if(typeof v==='number'&&window.XLSX){const d=XLSX.SSF.parse_date_code(v);return d?new Date(d.y,d.m-1,d.d).getTime():NaN}
  const s=impText(v);let m;
  if(!(m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)))return NaN;
  const y=+m[1],mo=+m[2],d=+m[3];
  const t=new Date(y,mo-1,d);return t.getMonth()===mo-1&&t.getDate()===d?t.getTime():NaN}
function parseCsv(text){const rows=[];let row=[],cell='',q=false;text=text.replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'&&text[i+1]==='"'){cell+='"';i++}else if(c==='"')q=false;else cell+=c}
    else if(c==='"')q=true;
    else if(c===','){row.push(cell);cell=''}
    else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell=''}
    else if(c!=='\r')cell+=c}
  if(cell||row.length){row.push(cell);rows.push(row)}
  return rows}
function loadXlsx(){if(window.XLSX)return Promise.resolve();
  return xlsxLoad=xlsxLoad||new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';s.onload=ok;s.onerror=()=>{xlsxLoad=null;no(new Error('load'))};document.head.appendChild(s)})}
async function readRows(file){
  if(/\.csv$/i.test(file.name))return parseCsv(await file.text());
  await loadXlsx();
  const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:'',blankrows:true})}
// turns the file's rows into courses that are ready and rows that are skipped, and never touches the data
function checkImport(kind,rows){
  const headAt=rows.findIndex(r=>r.some(v=>impText(v)));
  if(headAt<0)return {fatal:'This file is empty.'};
  // a header may carry its format, e.g. Audit Date (YYYY-MM-DD); it still counts as that column
  const col={};rows[headAt].forEach((h,i)=>{const k=impKey(String(h??'').replace(/\(\s*yyyy-mm-dd\s*\)/i,''));if(k&&!(k in col))col[k]=i});
  // the course's Category used to be called Domain, and Issue Category used to be Category; a file with Issue Category is the new layout
  if('issuecategory' in col){if('category' in col&&!('domain' in col))col.domain=col.category;col.category=col.issuecategory}
  else if(kind==='new'&&'category' in col&&!('domain' in col))col.domain=col.category; // new courses have no issues, so Category is the course's
  const missing=IMP_COLS[kind].filter(h=>!(impKey(h) in col)).map(impLabel);
  if(kind==='new'&&CRITERIA.some(h=>impKey(h) in col))return {fatal:'This file has audit columns. Use Import existing courses for it.'};
  if(kind==='old'&&!CRITERIA.some(h=>impKey(h) in col)&&'coursecode' in col&&'coursename' in col)return {fatal:'This file has no audit columns. Use Import new courses for it.'};
  if(missing.length)return {fatal:`This file doesn't match the template. Missing: ${missing.join(', ')}.`};
  const get=(r,h)=>r[col[impKey(h)]];
  const groups=new Map(),order=[],ready=[],skipped=[],names=new Map();
  rows.slice(headAt+1).forEach((r,i)=>{if(!r.some(v=>impText(v)))return;
    const row=headAt+i+2,code=cleanCode(get(r,'Course Code'));
    if(!code)return skipped.push({row,code:'',name:impText(get(r,'Course Name')),col:'Course Code',val:'',why:'Course code is missing.'});
    const k=code.toLowerCase();
    if(!groups.has(k)){groups.set(k,[]);order.push(k)}
    groups.get(k).push({row,r})});
  for(const k of order){const g=groups.get(k),first=g[0].r,row=g[0].row;let failedCheck=false;
    const code=cleanCode(get(first,'Course Code')),name=impText(get(first,'Course Name')),type=impType(get(first,'Type')),domain=impDomain(get(first,'Domain'));
    // one entry per problem: where it is, what the file says there, and why that stops the import
    const bad=(c,val,why,at=row)=>{failedCheck=true;skipped.push({row:at,code,name:impText(get(g.find(o=>o.row===at).r,'Course Name'))||name,col:impLabel(c),val:impText(val),why})};
    if(code.length>MAX_CODE)bad('Course Code',code,`Course code is too long (max ${MAX_CODE} characters).`);
    if(!name)bad('Course Name','','Course name is missing.');
    else if(name.length>MAX_NAME)bad('Course Name',name,`Course name is too long (max ${MAX_NAME} characters).`);
    if(!type)bad('Type',get(first,'Type'),`Type must be ${COURSE_TYPES.join(', ').replace(/, ([^,]*)$/,' or $1')}.`);
    if(!impText(get(first,'Domain')))bad('Domain','','Category is missing.');
    else if(!domain)bad('Domain',get(first,'Domain'),`Category must be one of: ${DOMAINS.join(', ')}.`);
    const taken=S.courses.find(c=>codeKey(c.code)===k);
    if(taken)bad('Course Code',code,'The course is already in the system.');
    const x={code,name,type,domain,row,warn:S.courses.find(c=>normName(c.name)===normName(name))?.code||''};
    if(kind==='new')g.slice(1).forEach(o=>bad('Course Code',code,`The course appears twice in this file (row ${row}).`,o.row));
    else{
      const disc=impKey(get(first,'Course Status'));
      if(disc!=='active'&&disc!=='discontinued')bad('Course Status',get(first,'Course Status'),'Course status must be Active or Discontinued.');
      const isDisc=disc==='discontinued';
      const price=toPrice(get(first,'Docebo Price'));if(Number.isNaN(price))bad('Docebo Price',get(first,'Docebo Price'),`Docebo price must be a number from 0 to ${MAX_PRICE_TEXT}.`);
      // every price is in USD; an older file with another currency must not slip in as USD
      if('currency' in col)g.forEach(o=>{const cur=impText(get(o.r,'Currency'));if(cur&&cur.toUpperCase()!=='USD')bad('Currency',cur,'Price must be in USD.',o.row)});
      const lab=impLab(get(first,'Lab'));if(lab===null)bad('Lab',get(first,'Lab'),'Lab must be Yes or No.');
      const aud=audList(get(first,'Audience')).map(a=>({a,hit:AUDIENCES.find(o=>o.toLowerCase()===a.toLowerCase())}));
      aud.filter(a=>!a.hit).forEach(a=>bad('Audience',a.a,`Audience must be one of: ${AUDIENCES.join(', ')}.`));
      const crit=CRITERIA.map((h,i)=>{const v=get(first,h);return impText(v)?impAnswer(v,i):''});
      // a discontinued course keeps what was recorded, and its answers no longer decide anything
      if(!isDisc)crit.forEach((v,i)=>{if(v===null)bad(CRITERIA[i],get(first,CRITERIA[i]),`Answer must be ${answers(i).join(', ').replace(/, ([^,]*)$/,' or $1')}.`)});
      const anyNo=crit.includes('No');
      if(!isDisc&&!anyNo)crit.forEach((v,i)=>{if(v==='')bad(CRITERIA[i],'','Answer is missing.')});
      const auditor=impText(get(first,'Audit Owner'));if(!auditor)bad('Audit Owner','','Audit owner is missing.');
      const raw=get(first,'Audit Date'),date=impDate(raw);
      if(!impText(raw))bad('Audit Date','','Audit date is missing.');
      else if(Number.isNaN(date))bad('Audit Date',raw,'Audit date must be YYYY-MM-DD.');
      else if(date>dayStart(Date.now()))bad('Audit Date',typeof raw==='number'?toInput(date):raw,'Audit date can’t be in the future.');
      const note=impText(get(first,'Audit Note'));
      if(isDisc&&!note)bad('Audit Note','','Reason is missing: the course is Discontinued.');
      const issues=[],seenIssues=new Set();let dupes=0;
      g.forEach((o,n)=>{const desc=impText(get(o.r,'Issue')),rawCat=impText(get(o.r,'Category')),cat=CATS.find(c=>c.toLowerCase()===rawCat.toLowerCase());
        if(n&&impText(get(o.r,'Lab'))&&impLab(get(o.r,'Lab'))!==lab)bad('Lab',get(o.r,'Lab'),`Doesn’t match row ${row} (same course).`,o.row);
        if(n)IMP_REPEAT.forEach(h=>{if(impText(get(o.r,h))&&impSame(h,get(o.r,h))!==impSame(h,get(first,h)))bad(h,get(o.r,h),`Doesn’t match row ${row} (same course).`,o.row)});
        if(!desc&&!rawCat){if(n)bad('Issue','','Issue is empty.',o.row);return}
        if(isDisc)return bad('Issue',desc||rawCat,'Remove the issue: the course is Discontinued.',o.row);
        if(!desc)bad('Issue','','Issue is empty.',o.row);
        else if(!rawCat)bad('Category','','Issue category is missing.',o.row);
        else if(!cat)bad('Category',rawCat,`Issue category must be one of: ${CATS.join(', ')}.`,o.row);
        const issueKey=`${impKey(rawCat)}|${normName(desc)}`;
        if(seenIssues.has(issueKey)){dupes++;return}
        seenIssues.add(issueKey);
        const e={to:impText(get(o.r,'Escalated To')),by:impText(get(o.r,'Escalated By')),rawDate:get(o.r,'Escalated Date'),rawFix:get(o.r,'Tentative Fix Date'),sh:impText(get(o.r,'Stakeholder Status'))};
        const team=impTeam(e.to),edate=impText(e.rawDate)?impDate(e.rawDate):null,fix=impText(e.rawFix)?impDate(e.rawFix):null,sh=impShStatus(e.sh),shown=v=>typeof v==='number'&&!Number.isNaN(impDate(v))?toInput(impDate(v)):v;
        if(!e.to&&(e.by||edate!=null||fix!=null||e.sh))bad('Escalated To','','Escalated To is empty.',o.row);
        else if(e.to&&!team)bad('Escalated To',e.to,`Escalated To must be one of: ${activeTeams().join(', ')}.`,o.row);
        if(edate!=null){if(Number.isNaN(edate))bad('Escalated Date',e.rawDate,'Escalated date must be YYYY-MM-DD.',o.row);
          else if(edate>dayStart(Date.now()))bad('Escalated Date',shown(e.rawDate),'Escalated date can’t be in the future.',o.row);
          else if(!Number.isNaN(date)&&edate<date)bad('Escalated Date',shown(e.rawDate),'Escalated date can’t be before the audit date.',o.row)}
        if(fix!=null&&Number.isNaN(fix))bad('Tentative Fix Date',e.rawFix,'Tentative fix date must be YYYY-MM-DD.',o.row);
        if(e.sh&&!sh)bad('Stakeholder Status',e.sh,`Stakeholder status must be one of: ${SH_STATUS.join(', ')}.`,o.row);
        issues.push({cat:cat||rawCat,desc,...(team?{esc:{team,by:e.by,date:edate,fix,sh}}:{})})});
      if(!isDisc&&anyNo&&!issues.length)bad('Issue','','Issue is empty.');
      if(!isDisc&&!anyNo&&issues.length)bad('Issue',issues[0].desc,'Remove the issue: no criterion is No.');
      Object.assign(x,{lab:!!lab,disc:isDisc,price:Number.isNaN(price)?null:price,audience:[...new Set(aud.map(a=>a.hit).filter(Boolean))].join(', '),crit:crit.map(v=>v||(isDisc?'N/A':'Yes')),auditor,date,note,issues,dupes,failed:anyNo&&!isDisc,anyNo})}
    if(failedCheck)continue;
    const nameKey=normName(name);if(!x.warn)x.warn=names.get(nameKey)||'';if(!names.has(nameKey))names.set(nameKey,code);
    ready.push(x)}
  skipped.sort((a,b)=>a.row-b.row);
  return {ready,skipped}}
function impChooser(){impModal(`<div class="ov-h"><h3>Import courses</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
  <div class="ov-b"><p class="muted" style="margin:0">Which courses are in your file?</p>
    <button class="imp-kind" data-a="impKind" data-id="new"><b>New courses</b><span>Not audited yet. They go to Pending audit and the ${AUDIT_DAYS}-day audit clock starts.</span></button>
    <button class="imp-kind" data-a="impKind" data-id="old"><b>Existing courses</b><span>Already audited. Their last result and open issues come with them.</span></button>${impHistLink()}</div>
  <div class="ov-f"><button class="btn" data-a="close">Cancel</button></div>`)}
function impUpload(kind,msg){imp={kind};const isNew=kind==='new';
  impModal(`<div class="ov-h"><h3>Import ${isNew?'new':'existing'} courses</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
  <div class="ov-b"><div class="imp-steps"><b>1.</b> Fill in the template. Keep its column names.<br><b>2.</b> Upload it. If any row has a problem, nothing is imported until the file is fixed.</div>
    <div class="imp-dl"><button class="btn sm" data-a="impFile" data-id="${kind}:template">Download template</button><button class="btn sm" data-a="impFile" data-id="${kind}:sample">Download sample file</button></div>
    <p class="muted small" style="margin:0">${isNew?`Columns: Course Code, Course Name, Type, Category (${DOMAINS.join(', ')}).`:'One row per course. A course with several issues gets one more row per issue, with the same Course Code. Columns: course details and status, the 8 criteria, Audit Owner, Audit Date, Audit Note, Issue, Issue Category. Optional: Lab (Yes or No). Optional per issue: Escalated To, Escalated By, Escalated Date, Tentative Fix Date, Stakeholder Status.'}</p>
    <label class="imp-drop"><input type="file" id="impFile" accept=".xlsx,.csv" aria-label="Choose an Excel or CSV file"><b>Choose a file</b><span>or drop it here · .xlsx or .csv</span></label>
    <span class="err" id="impErr">${esc(msg||'')}</span>${impHistLink()}</div>
  <div class="ov-f">${isAud()?`<button class="btn" data-a="importOpen">Back</button>`:`<button class="btn" data-a="close">Cancel</button>`}</div>`)}
function impPreview(){const {kind,file,ready,skipped}=imp,n=ready.length,isNew=kind==='new',blocked=skipped.length>0;
  const more=(len)=>len>IMP_SHOW?`<p class="muted small" style="margin:0">Showing the first ${IMP_SHOW} of ${len}.</p>`:'';
  // one wrong row stops the whole file, so nothing is half imported
  if(blocked){
    const courses=new Set(skipped.map(s=>s.code||`row${s.row}`)).size,byCol=new Map();
    skipped.forEach(s=>byCol.set(s.col,(byCol.get(s.col)||0)+1));
    const cut=skipped.length>IMP_PROBLEMS;
    impModal(`<div class="ov-h"><h3>Can't import ${esc(file)}</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><div class="imp-stop"><b>${skipped.length} problem${skipped.length>1?'s':''} in ${courses} course${courses>1?'s':''}.</b> Nothing was imported.</div>
      ${byCol.size>1?`<div class="imp-cols"><span class="muted small">Columns with problems</span>${[...byCol].sort((a,b)=>b[1]-a[1]).map(([c,n])=>`<span class="imp-col">${esc(c)} <b>${n}</b></span>`).join('')}</div>`:''}
      <div class="tbl-wrap imp-probs"><table class="imp-tbl"><thead><tr><th>Row</th><th>Course</th><th>Column</th><th>In the file</th><th>Problem</th></tr></thead><tbody>${skipped.slice(0,IMP_PROBLEMS).map(s=>`<tr><td class="imp-row">${s.row}</td><td>${s.code?`<span class="mono">${esc(s.code)}</span>`:'<span class="muted">No code</span>'}${s.name?`<div class="muted small">${esc(s.name)}</div>`:''}</td><td><b>${esc(s.col)}</b></td><td>${s.val?`<span class="imp-val">${esc(s.val.length>80?s.val.slice(0,80)+'…':s.val)}</span>`:'<span class="imp-val blank">Blank</span>'}</td><td>${esc(s.why)}</td></tr>`).join('')}</tbody></table></div>
      ${cut?`<p class="muted small" style="margin:0">Showing the first ${IMP_PROBLEMS} of ${skipped.length}. </p>`:''}</div>
    <div class="ov-f"><button class="btn" data-a="close">Close</button><button class="btn primary" data-a="impAgain">Choose another file</button></div>`);
    $('.modal').classList.add('imp-wide','imp-errors');return}
  const result=x=>isNew?pill('Pending Audit'):pill(x.disc?'Discontinued':x.failed?'Unhealthy':'Healthy')+(x.failed?` <span class="muted small">${x.issues.length} issue${x.issues.length>1?'s':''}</span>`:'');
  // what deserves a look comes first, so it isn't lost past the first rows of a long file
  const warnsOf=x=>[x.warn&&`Same name as ${x.warn}`,x.dupes&&`Same issue listed more than once. One case opens.`].filter(Boolean);
  const warned=ready.filter(x=>warnsOf(x).length),shown=[...warned,...ready.filter(x=>!warnsOf(x).length)];
  impModal(`<div class="ov-h"><h3>Check ${esc(file)}</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
  <div class="ov-b"><div class="imp-facts">${impFacts(kind,ready)}</div>
    ${n?`<div class="imp-sec"><h4>Ready to import</h4>${warned.length?`<p class="warn-line" style="margin:0">${warned.length} course${warned.length>1?'s have':' has'} a warning, listed first. ${warned.length>1?'They':'It'} can still be imported.</p>`:''}<div class="tbl-wrap"><table class="imp-tbl"><thead><tr><th>Course</th><th>Name</th><th>Type</th><th>Category</th><th>Result</th></tr></thead><tbody>${shown.slice(0,IMP_SHOW).map(x=>`<tr><td>${esc(x.code)}${x.lab?'<span class="lab-tag">Lab</span>':''}</td><td>${esc(x.name)}${warnsOf(x).map(w=>`<div class="warn-line">${esc(w)}</div>`).join('')}</td><td>${esc(x.type)}</td><td>${esc(x.domain)}</td><td>${result(x)}</td></tr>`).join('')}</tbody></table></div>${more(n)}</div>`:'<p style="margin:0">This file has no courses.</p>'}
    <span class="err" id="impErr"></span></div>
  <div class="ov-f"><button class="btn" data-a="impAgain">Choose another file</button><button class="btn primary" data-a="impSave"${n?'':' disabled'}>Import ${n} course${n===1?'':'s'}</button></div>`);
  $('.modal').classList.add('imp-wide')}
function importCourse(x,kind,file,bid){
  const c={id:'C'+S.seq.c++,code:x.code,name:x.name,type:x.type,domain:x.domain,price:null,audience:'',health:'Pending Audit',auditorStatus:'Pending',auditCount:0,lastAudited:null,lastAuditor:null,lockedBy:null,lockedAt:null,cycleAuditId:null,createdAt:Date.now()};
  c.importId=bid;S.courses.push(c);log({importId:bid,courseId:c.id,action:'Course registered',detail:`Imported from ${file}`});
  if(kind==='new')return;
  c.price=x.price;c.audience=x.audience;c.lab=x.lab;c.lastAudited=x.date;c.lastAuditor=x.auditor;
  const a={id:'A'+S.seq.a++,courseId:c.id,date:x.date,result:x.anyNo?'Failed':'Passed',auditor:x.auditor,checklist:x.crit,price:x.price,audience:x.audience,lab:x.lab,issues:x.issues.map(i=>({...i})),note:`Imported from file${x.note?` · ${x.note}`:''}`};
  S.audits.push(a);
  if(x.disc){
    c.health='Discontinued';c.auditorStatus='Completed';
    log({importId:bid,ts:x.date,actor:x.auditor,courseId:c.id,action:'Course discontinued',detail:x.note});
  }else if(x.failed){
    // Raised keeps the audit date; the 7 days to escalate start today, when the SELMs first see the case
    const made=x.issues.map(i=>{const t={id:'CASE-'+S.seq.t++,courseId:c.id,auditId:a.id,category:i.cat,detail:i.desc,status:'New',createdAt:x.date,slaStart:Date.now(),createdBy:x.auditor,escalatedAt:null,escalatedBy:null,fixDate:null,notes:[],justification:null,rejection:null,closedAt:null,closedAs:null};S.tickets.push(t);
      // a case already escalated in the file comes in Escalated, or In Progress when it has a fix date; with no date its 7 days start today
      const e=i.esc;if(e){const at=e.date??Date.now(),by=e.by||x.auditor,tl=(action,detail,ts=at)=>log({importId:bid,ts,actor:by,courseId:c.id,ticketId:t.id,action,detail});
        Object.assign(t,{status:e.fix?'In Progress':'Escalated',escalatedAt:at,escalatedBy:by,assignedTo:e.team,fixDate:e.fix||null,firstFix:e.fix||null,shStatus:e.sh||null});
        tl('Assigned',`Not assigned → ${e.team} · imported`);tl('Escalated','imported');
        if(e.fix){tl('Fix date set',`TBD → ${week(e.fix)} (${fmtD(e.fix)}) · imported`);tl('Status → In Progress','Fix date saved')}
        if(e.sh)tl('Stakeholder status',`Not set → ${e.sh} · imported`)}
      delete i.esc;return t});
    c.health='Unhealthy';c.auditorStatus='In Progress';c.cycleAuditId=a.id;
    log({importId:bid,ts:x.date,actor:x.auditor,courseId:c.id,ticketIds:made.map(t=>t.id),action:'Audit failed',detail:`${made.length} case(s) created: ${made.map(t=>`${t.id} ${t.category}`).join(', ')} · imported`});
  }else{
    c.health='Healthy';c.auditorStatus='Completed';c.auditCount=1;
    log({importId:bid,ts:x.date,actor:x.auditor,courseId:c.id,action:'Audit passed',detail:'Iteration 1 · imported'})}}
function impSampleRows(kind){
  const ymd=d=>toInput(Date.now()-d*DAY);
  if(kind==='new')return [['DEMO-N101','Storage Fundamentals','Learning Plan','Storage'],['DEMO-N102','Networking Essentials','On-Demand','Networking'],['DEMO-N103','Server Administration Workshop','ILT','Servers'],['DEMO-N104','Cloud Basics','On-Demand','Cloud'],['DEMO-N105','Data Protection Overview','Learning Plan','Data Protection'],['DEMO-N106','Big Data Analytics Basics','On-Demand','Big Data']];
  const y=(...no)=>CRITERIA.map((_,i)=>no.includes(i)?'No':'Yes'),esc=e=>e?[e[0],e[1],ymd(e[2]),e[3]!=null?toInput(Date.now()+e[3]*DAY):'',e[4]||'']:['','','','',''],labs=new Set(['DEMO-E201','DEMO-E204']),row=(code,name,type,dom,status,price,aud,crit,who,d,note='',issue='',cat='',e)=>[code,name,type,dom,status,price,aud,labs.has(code)?'Yes':'No',...crit,who,ymd(d),note,issue,cat,...esc(e)];
  const more=(code,issue,cat,e)=>[code,'','','','','','','',...CRITERIA.map(()=>''),'','','',issue,cat,...esc(e)];
  return [row('DEMO-E201','Hyperconverged Infrastructure Overview','Learning Plan','Converged Infrastructure','Active',0,'Partner',y(),'Rick',5),
    row('DEMO-E202','Backup and Recovery Workshop','ILT','Data Protection','Active',320,'Customer, Partner',y(),'Calvin',4,'Fixed: added the Partner audience'),
    row('DEMO-E203','Client Devices Sales Basics','On-Demand','Servers','Active',160,'DSP, Partner',['N/A',...y().slice(1)],'Rick',3),
    row('DEMO-E204','Virtualization Administration','ILT','Servers','Active',480,'Partner',y(1),'Calvin',12,'','Course description PDF will not open','CD PDF',['Team A','Gary',10,7,'In Progress']),
    row('DEMO-E205','Modern Data Center Foundations','Learning Plan','Big Data','Active',100,'Customer',y(3,7),'Rick',3,'','Launch link goes to a retired page','Course Setup',['Team D','Jocelyn',2]),
    more('DEMO-E205','Completion is not recorded after the final module','IT issue'),
    row('DEMO-E207','Legacy Storage Administration','ILT','Storage','Discontinued',480,'Partner',y(0,1,2,3,4,5,6,7),'Rick',20,'Replaced by DEMO-E201')]}
async function impDownload(kind,what){
  const name=`${what==='sample'?'sample':'template'}-${kind==='new'?'new':'existing'}-courses.xlsx`,heads=[...IMP_COLS[kind],...(kind==='old'?IMP_ESC:[])].flatMap(h=>kind==='old'&&h==='Audience'?[h,'Lab']:[h]).map(h=>IMP_DATED.includes(h)?`${h} (YYYY-MM-DD)`:impLabel(h)),aoa=[heads,...(what==='sample'?impSampleRows(kind):[])];
  try{await loadXlsx()}catch(e){return toast("Couldn't load the Excel library. Check your connection.")}
  const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!cols']=heads.map(h=>({wch:Math.max(14,Math.min(34,h.length+2))}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Courses');
  const data=XLSX.write(wb,{type:'array',bookType:'xlsx'});
  const dl=window.claude?.use?await window.claude.use('downloads'):null;
  if(dl){try{await dl.save({filename:name,data:new Blob([data])})}catch(e){if(e?.code!=='declined')toast("That file couldn't be saved here.")}return}
  if(window.claude?.use)return toast("Downloads aren't available in this view.");
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
// Status report export: the numbers for the chosen dates, what got fixed, and what is still open
async function saveBook(name,wb){return saveData(name,XLSX.write(wb,{type:'array',bookType:'xlsx'}))}
async function saveData(name,data){
  // inside a Claude artifact the file goes through its download prompt, like the import templates
  const dl=window.claude?.use?await window.claude.use('downloads'):null;
  if(dl){try{await dl.save({filename:name,data:new Blob([data])});return true}catch(e){if(e?.code!=='declined')toast("That file couldn't be saved here.");return false}}
  if(window.claude?.use){toast("Downloads aren't available in this view.");return false}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);return true}
function sheetOf(aoa,widths){const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!cols']=widths.map(w=>({wch:w}));return ws}
async function exportReport(){
  if(!isAud())return;
  try{await loadXlsx()}catch(e){return toast("Couldn't load the Excel library. Check your connection.")}
  const from=rptFrom??dayStart(Date.now()-6*DAY), to=rptTo??dayStart(Date.now());
  if(from>to)return toast('The From date is after the To date. Change the dates first.');
  const inR=S.logs.filter(l=>l.ts>=from&&l.ts<to+DAY), cnt=a=>inR.filter(l=>l.action===a).length;
  const closedL=inR.filter(l=>l.action==='Case closed'), asOf=l=>ticket(l.ticketId)?.closedAs||(/Cancelled/.test(l.detail)?'Cancelled':'Resolved');
  const fixed=closedL.filter(l=>asOf(l)==='Resolved').length, opened=inR.reduce((n,l)=>n+(l.ticketIds?.length||0),0)+cnt('Added after audit');
  const open=S.tickets.filter(t=>t.status!==CLOSED), st=s=>open.filter(t=>t.status===s).length, live=S.courses.filter(c=>stage(c)!=='disc');
  const summary=[['Course Audit Central status report'],[],['From',fmtD(from)],['To',fmtD(to)],['Exported',`${fmtDT(Date.now())} by ${user.name}`],[],
    ['In this period','Count'],['Audits passed',cnt('Audit passed')],['Audits failed',cnt('Audit failed')],['Cases opened',opened],['Cases escalated',cnt('Escalated')],
    ['Cases fixed (closed as resolved)',fixed],['Cases cancelled',closedL.length-fixed],['Self-approved',closedL.filter(l=>/self-approved/.test(l.detail)).length],
    ['Sent back',cnt('Retest failed')+cnt('Cancellation rejected')+cnt('Discontinuation rejected')],[],
    ['Open cases now','Count'],['New',st('New')],['Escalated',st('Escalated')],['In Progress',st('In Progress')],['Retest Failed',st('Retest Failed')],
    ['Waiting for verification',open.filter(t=>t.status===PV_RES||t.status===PV_DIS).length],['Total open',open.length],['Late',open.filter(t=>tkFlag(t)).length],[],
    ['Courses now','Count'],['Compliant',live.filter(c=>stage(c)==='healthy').length],['Non-compliant',live.filter(c=>stage(c)==='issues').length],
    ['Ready to revalidate',live.filter(c=>stage(c)==='verify').length],['Pending audit',live.filter(c=>stage(c)==='audit').length],['Re-audit due (part of Pending audit)',live.filter(dueReaudit).length],['Total',live.length],[],
    ['Courses by category','Compliant','Non-compliant','Ready to revalidate','Pending audit','Total'],...domainRows(live).map(r=>[r.name,r.healthy,r.issues,r.verify,r.audit,r.all])];
  const row=t=>{const c=course(t.courseId);return [t.id,c?.code||'',c?.name||'',c?.domain||'',t.category,t.detail]};
  const closed=[['Case','Course code','Course name','Category','Issue category','Issue','Raised','Handled by','Assigned to','Closed','Closed as','Approved by','Self-approved','Days open'],
    ...[...closedL].sort((a,b)=>a.ts-b.ts).map(l=>{const t=ticket(l.ticketId);if(!t)return [l.ticketId,'','','','','','','','',fmtD(l.ts),asOf(l),l.actor,'',''];
      return [...row(t),fmtD(t.createdAt),t.escalatedBy||'',t.assignedTo||'',fmtD(l.ts),asOf(l),l.actor,/self-approved/.test(l.detail)?'Yes':'No',Math.max(0,Math.round((l.ts-t.createdAt)/DAY))]})];
  const openRows=[['Case','Course code','Course name','Category','Issue category','Issue','Status','Owner','Assigned to','Raised','Fix date','Late'],
    ...[...open].sort((a,b)=>a.createdAt-b.createdAt).map(t=>[...row(t),tkLabel(t),t.escalatedBy||'Not assigned',assignable(t)?t.assignedTo||'Not assigned':'',fmtD(t.createdAt),t.fixDate?fmtD(t.fixDate):'',tkFlag(t)||''])];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,sheetOf(summary,[36,22]),'Summary');
  XLSX.utils.book_append_sheet(wb,sheetOf(closed,[11,16,30,24,18,36,12,14,16,12,11,14,13,10]),'Cases closed');
  XLSX.utils.book_append_sheet(wb,sheetOf(openRows,[11,16,30,24,18,36,24,14,16,12,12,22]),'Open cases');
  if(!await saveBook(`status-report-${toInput(from)}-to-${toInput(to)}.xlsx`,wb))return;
  toast(`Status report exported · ${fixed} fixed, ${open.length} still open`)}
// SELM export: one row per open case, in the columns of the SELM sheet plus Case ID and Category
// the teams that get a notes column: every active team, and any other team a case in the file has notes or work with
const exTeams=rows=>allTeams().filter(x=>activeTeams().includes(x)||rows.some(r=>r.teamsUsed.includes(x)));
const selmCols=teams=>['Audit Status','Course code','Case ID','Product Domain','Course title','Type','Issue Category','Issues','Tentative Fix Date','Stakeholder','Assigned By','Content or KT or Sales or Other Domain/Org Action',
  ...teams.map(x=>TEAM_NOTES[x]||`${x} Notes`),'SELM Action','SELM Notes','Docebo Catalogue/Audience','Learning Plan Name'];
const SELM_WIDTH={'Audit Status':24,'Course code':18,'Case ID':12,'Product Domain':28,'Course title':40,'Type':12,'Issue Category':18,'Issues':50,'Tentative Fix Date':16,'Stakeholder':20,'Assigned By':14,
  'Content or KT or Sales or Other Domain/Org Action':30,'SELM Action':16,'SELM Notes':45,'Docebo Catalogue/Audience':26,'Learning Plan Name':30};
// the same for every case of a course
const SELM_COURSE_COLS=['Course code','Product Domain','Course title','Type','Docebo Catalogue/Audience','Learning Plan Name'];
const SELM_TYPE={'Learning Plan':'E-Learning'};
// SELM Action is the case's own status, in SELM's words; a New case hasn't reached SELM yet
const SELM_ACTION={'New':'',[PV_RES]:'Resolved',[PV_DIS]:'Discontinued'};
// ExcelJS stores dates in UTC, so the local calendar day goes in as that day at UTC midnight
const excelDay=t=>{const d=new Date(t);return new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()))};
// the export can be narrowed to some teams; a case not escalated yet, or escalated before teams were required, has its own group
const exGroup=t=>!assignable(t)?'new':t.assignedTo||'none';
const EX_GROUPS=()=>[...allTeams().map(x=>[x,x]),['new','Not escalated yet'],['none','Escalated, no team']];
const exCases=()=>S.courses.filter(c=>stage(c)!=='disc').flatMap(c=>openOf(c.id));
// the person who last put the case with its current team
const assignedBy=t=>{if(!t.assignedTo)return '';const l=S.logs.filter(l=>l.ticketId===t.id&&(l.action==='Assigned'||l.action==='Reassigned')&&l.detail.replace(/ · imported$/,'').endsWith(`→ ${t.assignedTo}`)).pop();return l?.actor||t.escalatedBy||''};
function selmRows(groups){
  return S.courses.filter(c=>stage(c)!=='disc'&&openOf(c.id).length).sort((a,b)=>textCmp(a.code,b.code)).flatMap(c=>{
    const first=fullAudits(c).sort((a,b)=>a.date-b.date)[0];
    return openOf(c.id).filter(t=>!groups||groups.includes(exGroup(t))).sort((a,b)=>textCmp(a.id,b.id)).map(t=>{
      // a re-audit result: sent back after revalidation, or raised by a later audit than the first
      const status=t.status==='Retest Failed'?'ReAudited- Issue Remain':first&&t.auditId&&t.auditId!==first.id?'ReAudited- New Issue':'';
      // each note on its own line, newest first, with its date
      const notes=list=>[...list].sort((a,b)=>b.ts-a.ts).map(n=>`${fmtD(n.ts)}: ${n.text}`).join('\n');
      // a stakeholder note goes in the notes column of the team the case was assigned to when it was written
      const team=x=>notes((t.shNotes||[]).filter(n=>(n.team||t.assignedTo)===x));
      // the teams' notes are filled in once the columns are known
      const row=[status,c.code,t.id,c.domain||'',c.name,SELM_TYPE[c.type]||c.type||'',t.category,t.detail,t.fixDate?excelDay(t.fixDate):'',assignable(t)?t.assignedTo||'':'',assignable(t)?assignedBy(t):'',t.shStatus||'',
        SELM_ACTION[t.status]??t.status,notes(t.selmNotes||[]),c.audience||'',c.learningPlanName||''];
      row.teamNotes=team;row.teamsUsed=[...new Set([...(t.shNotes||[]).map(n=>n.team||t.assignedTo),assignable(t)?t.assignedTo:null].filter(Boolean))];return row})})}
// ExcelJS writes cell formats (wrapped text, dates), which the SheetJS build used for import can't; it loads only for this export
let excelLoad=null;
function loadExcelJs(){if(window.ExcelJS)return Promise.resolve();
  return excelLoad=excelLoad||new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';s.onload=ok;s.onerror=()=>{excelLoad=null;no(new Error('load'))};document.head.appendChild(s)})}
// Export for SELM first asks which teams' cases to include; all are ticked to start
function exportPick(){if(!canWork())return;
  const all=exCases();if(!all.length)return toast('No course has open cases, so there is nothing to export.');
  const n=k=>all.filter(t=>exGroup(t)===k).length,opts=EX_GROUPS().filter(([k])=>n(k)||activeTeams().includes(k));
  openModal(`<div class="ov-h"><h3>Export for SELM</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p class="muted" style="margin:0">Which cases do you want to export?</p>
      <div class="ex-head"><button type="button" class="link small" data-a="exAll" data-id="1">Select all</button><button type="button" class="link small" data-a="exAll" data-id="">Clear</button></div>
      <div class="ex-opts">${opts.map(([k,l])=>`<label class="aud-opt ex-opt"><input type="checkbox" name="exGrp" value="${esc(k)}"${n(k)?' checked':' disabled'}> <span>${esc(l)}</span><b>${n(k)}</b></label>`).join('')}</div>
      <span class="err" id="exErr"></span></div>
    <div class="ov-f"><button class="btn" data-a="close">Cancel</button><button class="btn primary" data-a="exGo">Export <span id="exN">${all.length}</span> case${all.length===1?'':'s'}</button></div>`)}
const exPicked=()=>[...document.querySelectorAll('input[name=exGrp]:checked')].map(x=>x.value);
function exCount(){const g=exPicked(),n=exCases().filter(t=>g.includes(exGroup(t))).length,b=$('[data-a=exGo]');if(!b)return;
  b.innerHTML=`Export <span id="exN">${n}</span> case${n===1?'':'s'}`;b.disabled=!n;$('#exErr').textContent=''}
async function exportSelm(groups){
  if(!canWork())return;
  const base=selmRows(groups);if(!base.length)return toast('No open cases for the teams you picked.');
  const teams=exTeams(base),cols=selmCols(teams),rows=base.map(r=>[...r.slice(0,12),...teams.map(r.teamNotes),...r.slice(12)]);
  try{await loadExcelJs()}catch(e){return toast("Couldn't load the Excel library. Check your connection.")}
  const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('SELM',{views:[{state:'frozen',ySplit:1}]});
  ws.columns=cols.map(h=>({header:h,width:SELM_WIDTH[h]||36}));
  rows.forEach(r=>ws.addRow(r));
  // every cell wraps, so cases and notes on several lines show in full; the header stands out
  ws.eachRow((row,n)=>row.eachCell({includeEmpty:true},cell=>{cell.alignment={wrapText:true,vertical:'top'};
    if(n===1){cell.font={bold:true,color:{argb:'FFFFFFFF'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF0076CE'}}}}));
  ws.getColumn(cols.indexOf('Tentative Fix Date')+1).numFmt='mm-dd-yyyy';
  // a course with several cases shows its details once: those cells are merged down its rows (rows are already grouped by course)
  const courseCols=SELM_COURSE_COLS.map(h=>cols.indexOf(h)+1);
  for(let i=0;i<rows.length;){let j=i;while(j+1<rows.length&&rows[j+1][1]===rows[i][1])j++;
    if(j>i)courseCols.forEach(col=>ws.mergeCells(i+2,col,j+2,col));
    i=j+1}
  ws.autoFilter={from:{row:1,column:1},to:{row:1,column:cols.length}};
  if(!await saveData(`selm-export-${toInput(Date.now())}.xlsx`,await wb.xlsx.writeBuffer()))return;
  const n=new Set(rows.map(r=>r[1])).size;
  toast(`Exported ${rows.length} open case${rows.length>1?'s':''} · ${n} course${n>1?'s':''}`)}
// the import box changes its contents in place, so moving between steps doesn't flash the whole box
function impModal(html){const m=$('.modal');if(!m)return openModal(html);m.className='modal swap';m.innerHTML=html}
const impCalm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const impWait=ms=>impCalm()?Promise.resolve():new Promise(r=>setTimeout(r,ms));
const impStep=(state,text,sub='')=>`<div class="imp-step ${state}"><i aria-hidden="true"></i><span>${esc(text)}</span>${sub?`<small>${esc(sub)}</small>`:''}</div>`;
function impFacts(kind,ready){const n=ready.length;if(kind==='new')return `<div class="imp-fact"><b>${n}</b><span>Pending audit</span></div>`;
  const failed=ready.filter(x=>x.failed),gone=ready.filter(x=>x.disc).length,tix=failed.reduce((s,x)=>s+x.issues.length,0);
  const due=ready.filter(x=>!x.failed&&!x.disc&&x.date&&daysSince(x.date)>REAUDIT_DAYS).length,pass=n-failed.length-gone-due,escN=failed.reduce((s,x)=>s+x.issues.filter(i=>i.esc).length,0);
  return `<div class="imp-fact"><b>${pass}</b><span>Compliant</span></div>${due?`<div class="imp-fact"><b>${due}</b><span>Re-audit due</span></div>`:''}<div class="imp-fact"><b>${failed.length}</b><span>Non-compliant</span></div>${gone?`<div class="imp-fact"><b>${gone}</b><span>Discontinued</span></div>`:''}<div class="imp-fact"><b>${tix}</b><span>Cases to open</span></div>${escN?`<div class="imp-fact"><b>${escN}</b><span>Already escalated</span></div>`:''}`}
async function impRead(input){const file=input.files[0],kind=imp?.kind;if(!file||!kind)return;
  const fail=m=>impUpload(kind,m);
  if(!/\.(xlsx|csv)$/i.test(file.name))return fail('Choose an .xlsx or .csv file.');
  impModal(`<div class="ov-h"><h3>Checking ${esc(file.name)}</h3></div><div class="ov-b"><div class="imp-live" id="impLive" role="status">${impStep('active','Reading file')}${impStep('wait','Checking each row')}</div></div><div class="ov-f"><button class="btn" data-a="close">Cancel</button></div>`);
  // closing the box cancels the rest
  const live=()=>$('#impLive');
  let rows;
  try{[rows]=await Promise.all([readRows(file),impWait(550)])}catch(e){if(live())fail(e?.message==='load'?"Couldn't load the Excel reader. Check your connection, or save the file as .csv.":"This file couldn't be read. Save it again as .xlsx or .csv.");return}
  if(!live())return;
  const count=rows.filter(r=>r.some(v=>impText(v))).length-1,label=`${Math.max(count,0)} row${count===1?'':'s'}`;
  live().innerHTML=impStep('done','Reading file',label)+impStep('active','Checking each row');
  await impWait(550);
  if(!live())return;
  const res=checkImport(kind,rows);
  if(res.fatal)return fail(res.fatal);
  live().innerHTML=impStep('done','Reading file',label)+impStep(res.skipped.length?'bad':'done','Checking each row',res.skipped.length?`${res.skipped.length} problem${res.skipped.length>1?'s':''}`:'No problems');
  await impWait(320);
  if(!live())return;
  imp={kind,file:file.name,...res};impPreview()}
// the data is already saved when this starts; it shows the import happening, and closing the box only skips to the result
function impRun(bid,kind,file,ready){const n=ready.length,plural=`course${n===1?'':'s'}`;
  const tix=ready.reduce((s,x)=>s+(x.failed?x.issues.length:0),0);
  const done=()=>{if(!$('#impRun'))return;
    impModal(`<div class="ov-b imp-done" role="status"><svg class="imp-tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l8 8 15-16"/></svg><h3>${n} ${plural} imported</h3><p class="muted small">${esc(file)}</p><div class="imp-facts">${impFacts(kind,ready).replace('Cases to open','Cases opened')}</div></div>
    <div class="ov-f"><button class="btn primary" data-a="impDone" data-id="${bid}">View courses</button></div>`);$('[data-a=impDone]')?.focus()};
  impModal(`<div class="ov-b imp-run" id="impRun" role="status"><h3>Importing ${n} ${plural}</h3><p class="muted small">${esc(file)}</p><div class="imp-bar"><i id="impBar"></i></div><div class="imp-run-row"><span id="impPhase">Adding courses</span><span><b id="impN">0</b> of ${n}</span></div></div>`);
  if(impCalm())return done();
  const phases=kind==='new'?['Adding courses','Starting the audit clock']:['Adding courses','Saving audit results',tix?'Opening cases':'Finishing up'];
  const t0=Date.now(),dur=Math.min(1700,900+n*20);
  // a timer, not an animation frame, so it still finishes if the tab is in the background
  const tick=setInterval(()=>{if(!$('#impRun'))return clearInterval(tick);
    const p=Math.min(1,(Date.now()-t0)/dur),e=1-(1-p)*(1-p);
    $('#impBar').style.transform=`scaleX(${e})`;$('#impN').textContent=Math.round(e*n);
    $('#impPhase').textContent=phases[Math.min(phases.length-1,Math.floor(p*phases.length))];
    if(p>=1){clearInterval(tick);setTimeout(done,180)}},40)}

// a whole import can be taken back until someone has worked on one of its courses, so nobody's work is removed by accident
function refreshMine(){const b=$('.fchip.mine b');if(!b)return;
  const mineNow=S.tickets.filter(t=>t.status!==CLOSED&&t.escalatedBy===user.name&&(view.name!=='course'||t.courseId===view.id));b.textContent=mineNow.length;
  if(myF)document.querySelectorAll('#tree .tree-kid').forEach(k=>k.classList.toggle('faded',ticket(k.dataset.slot)?.escalatedBy!==user.name))}
const canUndoImp=b=>isAud()||b.by===user.name;
function impWorked(id){const worked=new Set(S.logs.filter(l=>!l.importId).map(l=>l.courseId));
  return S.courses.filter(c=>c.importId===id&&(c.lockedBy||worked.has(c.id)))}
const impHistLink=()=>S.imports.length?`<button class="link small imp-hist" data-a="impHistory">Import history (${S.imports.length})</button>`:'';
const impLeft=id=>S.courses.filter(c=>c.importId===id).length;
function impBanner(){const b=S.imports.find(x=>x.id===lastImp);if(!b||b.undoneAt||!canUndoImp(b)||!impLeft(b.id))return '';
  return `<div class="imp-banner" id="impBanner"><span>${b.count} course${b.count===1?'':'s'} imported from <b>${esc(b.file)}</b>.</span><button class="link" data-a="impUndo" data-id="${b.id}">Undo import</button><button class="x" data-a="dismissImp" aria-label="Dismiss">×</button></div>`}
function impHistoryRows(){return [...S.imports].reverse().slice(0,20).map(b=>`<tr><td>${esc(b.file)}</td><td>${b.kind==='new'?'New':'Existing'}</td><td>${b.count}</td><td>${esc(b.by)}<div class="muted small">${fmtDT(b.ts)}</div></td><td>${b.undoneAt?`<span class="muted small">Undone by ${esc(b.undoneBy)}<br>${fmtDT(b.undoneAt)}</span>`:!impLeft(b.id)?'<span class="muted small">No courses left</span>':canUndoImp(b)?`<button class="btn sm" data-a="impUndo" data-id="${b.id}">Undo</button>`:'<span class="muted small">—</span>'}</td></tr>`).join('')}

const A={
  go(id){go(id)},
  open(id){go('course',id)},
  openAuditor(id){go('auditor',id)},
  teamP(id){teamP=id;render()},
  filter(id){filter=id===filter?'all':id;refreshRows()}, // clicking the chosen status again goes back to All
  leaveAudit(){const next=leaveNext;leaveNext=null;closeOv();draftStart=JSON.stringify(draft);next?.()},
  goFilter(id){if(leaveGuard(()=>A.goFilter(id)))return;filter=id;go('courses')},
  signIn(){const id=document.querySelector('input[name=loginUser]:checked')?.value;
    if(!id){$('#loginErr').textContent='Choose an account to sign in.';return}
    user=USERS.find(u=>u.id===id);try{sessionStorage.setItem(LOGIN_KEY,id)}catch(e){}
    view={name:'dashboard'};enterAnim=true;render();window.scrollTo(0,0)},
  signOut(){if(leaveGuard(()=>A.signOut()))return;
    go('dashboard');closeOv();user=null;lastImp=null;sortK='';sortD=1;try{sessionStorage.removeItem(LOGIN_KEY)}catch(e){}
    filter='all';myF=false;catFilter='';csF='';domainF='';asgF='';labF=false;tkF='';auditedF='';search='';page=1;render();window.scrollTo(0,0)},
  impHistBack(){imp?.kind?impUpload(imp.kind):impChooser()},
  impHistory(){impModal(`<div class="ov-h"><h3>Import history</h3><button class="x" data-a="impHistBack" aria-label="Close">×</button></div>
    <div class="ov-b"><div class="tbl-wrap"><table class="imp-tbl"><thead><tr><th>File</th><th>Type</th><th>Courses</th><th>Imported by</th><th></th></tr></thead><tbody>${impHistoryRows()}</tbody></table></div></div>
    <div class="ov-f"><button class="btn" data-a="impHistBack">Close</button></div>`);$('.modal').classList.add('imp-wide')},
  dismissImp(){lastImp=null;$('#impBanner')?.remove()},
  impUndo(id){const b=S.imports.find(x=>x.id===id);if(!b||b.undoneAt||!canUndoImp(b)||!impLeft(id))return;const busy=impWorked(id),back=$('[data-a=impHistBack]')?'impHistory':'close';
    if(busy.length){const codes=busy.slice(0,10).map(c=>esc(c.code)).join(', ');
      return openModal(`<div class="ov-h"><h3>Can't undo this import</h3><button class="x" data-a="${back}" aria-label="Close">×</button></div>
      <div class="ov-b"><p style="margin:0">${busy.length} course${busy.length>1?'s have':' has'} been worked on since it was imported, so undoing would lose that work. Nothing was changed.</p><p class="muted small" style="margin:0">${codes}${busy.length>10?` and ${busy.length-10} more`:''}</p></div>
      <div class="ov-f"><button class="btn" data-a="${back}">Close</button></div>`)}
    const ids=new Set(S.courses.filter(c=>c.importId===id).map(c=>c.id)),tix=S.tickets.filter(t=>ids.has(t.courseId)).length;
    openModal(`<div class="ov-h"><h3>Undo this import?</h3><button class="x" data-a="${back}" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">${esc(b.file)}</p><p style="margin:0">This removes ${ids.size} course${ids.size===1?'':'s'}${tix?`, ${tix} case${tix===1?'':'s'}`:''} and their audit records. It can't be reversed, but you can import the file again.</p></div>
    <div class="ov-f"><button class="btn" data-a="${back}">Keep courses</button><button class="btn danger" data-a="doImpUndo" data-id="${id}">Undo import</button></div>`)},
  doImpUndo(id){const b=S.imports.find(x=>x.id===id);if(!b||b.undoneAt||impWorked(id).length)return closeOv();
    const ids=new Set(S.courses.filter(c=>c.importId===id).map(c=>c.id));
    S.courses=S.courses.filter(c=>!ids.has(c.id));S.audits=S.audits.filter(a=>!ids.has(a.courseId));S.tickets=S.tickets.filter(t=>!ids.has(t.courseId));S.logs=S.logs.filter(l=>!ids.has(l.courseId));
    b.undoneAt=Date.now();b.undoneBy=user.name;if(lastImp===id)lastImp=null;save();closeOv();page=1;go('courses');toast(`Import undone · ${ids.size} course${ids.size===1?'':'s'} removed`)},
  importOpen(){if(!isAud()&&!isOwner())return;imp=null;if(isAud())impChooser();else impUpload('new')},
  impKind(k){if(k==='old'&&!isAud())return;impUpload(k)},
  impFile(id){const [k,w]=id.split(':');impDownload(k,w)},
  impAgain(){impUpload(imp.kind)},
  impSave(){const {kind,file,ready,skipped}=imp,snap=JSON.stringify(S);if(skipped.length||!ready.length)return;
    const bid='I'+Date.now();ready.forEach(x=>importCourse(x,kind,file,bid));
    S.imports.push({id:bid,file,kind,by:user.name,ts:Date.now(),count:ready.length,undoneAt:null,undoneBy:null});
    try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){if(/quota/i.test(e?.name||'')){S=JSON.parse(snap);$('#impErr').textContent="There isn't enough browser storage for this many courses. Nothing was imported.";return}}
    lastImp=bid;impPending=bid;imp=null;filter='all';search='';catFilter='';csF='';domainF='';asgF='';labF=false;tkF='';auditedF='';myF=false;page=1;
    impRun(bid,kind,file,ready)},
  impDone(){closeOv()},
  addCourse(){openModal(`<form id="addForm" novalidate style="display:contents"><div class="ov-h"><h3>Add a course</h3><button type="button" class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><label class="field"><span class="req">Course code</span><input type="text" id="nCode" placeholder="e.g. ESSTGD04406" maxlength="${MAX_CODE}"></label>
    <label class="field"><span class="req">Course name</span><input type="text" id="nName" maxlength="${MAX_NAME}"></label>
    <label class="field"><span>Type</span><select id="nType"><option>Learning Plan</option><option>ILT</option><option>On-Demand</option></select></label>
    <label class="field"><span class="req">Category</span>${domSel('nDomain','')}</label>
    <span class="err" id="nErr"></span></div>
    <div class="ov-f"><button type="button" class="btn" data-a="close">Cancel</button><button type="submit" class="btn primary">Add</button></div></form>`);$('#nCode').focus()},
  saveCourse(){
    const code=cleanCode($('#nCode').value),name=$('#nName').value.trim(),domain=$('#nDomain').value;
    if(!code||!name||!domain){$('#nErr').textContent='Course code, course name and category are required.';return}
    if(S.courses.some(c=>codeKey(c.code)===codeKey(code))){$('#nErr').textContent='The course is already in the system.';return}
    const c={id:'C'+S.seq.c++,code,name,type:$('#nType').value,domain,price:null,audience:'',health:'Pending Audit',auditorStatus:'Pending',auditCount:0,lastAudited:null,lastAuditor:null,lockedBy:null,lockedAt:null,cycleAuditId:null,createdAt:Date.now()};
    S.courses.push(c);log({courseId:c.id,action:'Course registered',detail:'Manual entry'});save();closeOv();render();toast(`${code} added`)},
  // the course owner keeps the code, name and type right; every change goes in the history
  editCourse(id){const c=course(id);openModal(`<form id="editForm" data-id="${id}" novalidate style="display:contents"><div class="ov-h"><h3>Edit ${esc(c.code)}</h3><button type="button" class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><label class="field"><span class="req">Course code</span><input type="text" id="eCode" maxlength="${MAX_CODE}" value="${esc(c.code)}"></label>
    <label class="field"><span class="req">Course name</span><input type="text" id="eName" maxlength="${MAX_NAME}" value="${esc(c.name)}"></label>
    <label class="field"><span>Type</span><select id="eType">${['Learning Plan','ILT','On-Demand'].map(t=>`<option${t===c.type?' selected':''}>${t}</option>`).join('')}</select></label>
    <label class="field"><span class="req">Category</span>${domSel('eDomain',c.domain||'')}</label>
    <span class="err" id="eErr"></span></div>
    <div class="ov-f"><button type="button" class="btn" data-a="close">Cancel</button><button type="submit" class="btn primary">Save</button></div></form>`);$('#eCode').focus()},
  saveEditCourse(id){const c=course(id),code=cleanCode($('#eCode').value),name=$('#eName').value.trim(),type=$('#eType').value,domain=$('#eDomain').value;
    if(!code||!name||!domain){$('#eErr').textContent='Course code, course name and category are required.';return}
    if(S.courses.some(x=>x.id!==id&&codeKey(x.code)===codeKey(code))){$('#eErr').textContent='The course is already in the system.';return}
    const changes=[['Code',c.code,code],['Name',c.name,name],['Type',c.type,type],['Category',c.domain||'—',domain]].filter(x=>x[1]!==x[2]);
    closeOv();if(!changes.length)return toast('No changes to save');
    c.code=code;c.name=name;c.type=type;c.domain=domain;log({courseId:id,action:'Course info updated',detail:changes.map(([k,a,b])=>`${k}: ${a} → ${b}`).join(' · ')});save();render();toast(`${code} updated`)},
  close:closeOv,
  toggleLab(){labF=!labF;$('.fchip.lab')?.setAttribute('aria-pressed',labF);refreshRows()},
  toggleMine(){myF=!myF;if(view.name!=='course')return refreshRows();
    // on a course page only the fading changes, so nothing is redrawn and open forms keep what was typed
    $('.fchip.mine')?.setAttribute('aria-pressed',myF);
    document.querySelectorAll('#tree .tree-kid').forEach(k=>k.classList.toggle('faded',myF&&ticket(k.dataset.slot)?.escalatedBy!==user.name))},
  pg(n){page=+n;refreshRows(true);$('.tbl-wrap')?.scrollIntoView({behavior:'smooth',block:'nearest'})},
  // a number past the end goes to the last page; an empty box or 0 stays where it is
  pgGo(){const box=$('#pgGo'),n=parseInt(box.value,10);if(!n){box.value='';return box.focus()}
    A.pg(Math.min(n,Math.ceil(rowTotal/PAGE)));$('#pgGo')?.focus({preventScroll:true})},
  editTk(id){if(Date.now()-(justSaved[id]||0)<500)return;swapAud(id,audEdit(ticket(id)));$('#ekDesc-'+id)?.focus()},
  cancelTk(id){swapAud(id,audAct(ticket(id)))},
  saveTk(id){const t=ticket(id),cat=$('#ekCat-'+id).value,desc=$('#ekDesc-'+id).value.trim();
    if(!desc){$('#ekErr-'+id).textContent='Describe what is wrong.';return $('#ekDesc-'+id).focus()}
    const ch=[cat!==t.category?`Category: ${t.category} → ${cat}`:'',desc!==t.detail?'Description updated':''].filter(Boolean);
    if(!ch.length)return A.cancelTk(id);
    t.category=cat;t.detail=desc;tlog(t,'Edited by auditor',ch.join('; '));save();
    justSaved[id]=Date.now();const nu=swapCard(id,true);nu?.querySelector('.recs li')?.classList.add('new');
    nu?.querySelector('.tk-btns')?.insertAdjacentHTML('beforeend','<span class="tk-saved ok">✓ Saved</span>');toast(`${id} updated`)},
  rmTk(id){const t=ticket(id);
    if(openOf(t.courseId).length<=1)return toast(`${id} is the only open case, so it can't be removed. Edit it instead, or escalate and cancel it.`);
    openModal(`<div class="ov-h"><h3>Remove ${id}?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
      <div class="ov-b"><p style="margin:0">${esc(t.category)} · ${esc(t.detail)}</p><p class="muted small" style="margin:0">It hasn't been escalated yet, so it's deleted. The removal is kept in the audit history.</p></div>
      <div class="ov-f"><button class="btn" data-a="close">Keep case</button><button class="btn danger" data-a="doRmTk" data-id="${id}">Remove case</button></div>`)},
  doRmTk(id){const t=ticket(id);if(!t)return closeOv();
    S.tickets=S.tickets.filter(x=>x.id!==id);S.logs=S.logs.filter(l=>l.ticketId!==id);
    log({courseId:t.courseId,auditId:t.auditId,action:'Case removed',detail:`Removed ${t.id} (${t.category}): ${t.detail}`});
    save();closeOv();render();toast(`${id} removed`)},
  // an issue the auditor missed can still join the current round as a new case
  addTk(id){if($('#tkAdd'))return $('#tkCat').focus();
    document.querySelector(`[data-a=addTk][data-id="${id}"]`).closest('.panel-h').insertAdjacentHTML('afterend',`<div class="tk-add" id="tkAdd">
      <label class="field"><span class="req">Issue category</span><select id="tkCat"><option value="">Choose…</option>${CATS.map(x=>`<option>${x}</option>`).join('')}</select></label>
      <label class="field grow"><span class="req">What is wrong</span><input type="text" id="tkDesc" placeholder="Page, module or link, and what happens"></label>
      <div class="tk-btns"><button class="btn primary sm" data-a="doAddTk" data-id="${id}">Add case</button><button type="button" class="btn sm tk-back" data-a="cancelAddTk" aria-label="Back without adding" title="Back without adding"><span aria-hidden="true">←</span> Back</button></div>
      <span class="err" id="tkErr"></span></div>`);$('#tkCat').focus()},
  cancelAddTk(){$('#tkAdd')?.remove()},
  doAddTk(id){const c=course(id),cat=$('#tkCat').value,desc=$('#tkDesc').value.trim();
    if(!cat||!desc){$('#tkErr').textContent=!cat?'Choose an issue category.':'Describe what is wrong.';return (!cat?$('#tkCat'):$('#tkDesc')).focus()}
    const t={id:'CASE-'+S.seq.t++,courseId:id,auditId:c.cycleAuditId,category:cat,detail:desc,status:'New',createdAt:Date.now(),createdBy:user.name,
      escalatedAt:null,escalatedBy:null,fixDate:null,notes:[],justification:null,rejection:null,closedAt:null,closedAs:null};
    S.tickets.push(t);c.health='Unhealthy';tlog(t,'Added after audit',cat);flashId=t.id;save();render();toast(`${t.id} added`)},
  toggleEdits(id){const box=$('#ae-'+id),open=!openEdits.has(id);open?openEdits.add(id):openEdits.delete(id);
    box.classList.toggle('open',open);box.querySelector('[data-a=toggleEdits]').textContent=open?'Hide changes':'Show changes'},
  toggleHist(id){const h=$('#hist-'+id),b=document.querySelector(`[data-a=toggleHist][data-id="${id}"]`),open=!openHist.has(id),n=+b.dataset.n;
    open?openHist.add(id):openHist.delete(id);h.classList.add('reveal');h.classList.toggle('open',open);b.textContent=open?'Show less':`Show ${n} earlier audit${n>1?'s':''}`},
  dashGo(id){if(leaveGuard(()=>A.dashGo(id)))return;const [kind,k]=[id.slice(0,1),id.slice(2)];sortK='';sortD=1;search='';catFilter='';csF='';domainF='';asgF='';labF=false;auditedF='';myF=false;page=1;
    filter=kind==='c'?k:'all';tkF=kind==='t'?k:'';go('courses')},
  teamGo(id){if(leaveGuard(()=>A.teamGo(id)))return;sortK='';sortD=1;search='';catFilter='';csF='';domainF='';labF=false;auditedF='';tkF='';myF=false;page=1;filter='all';asgF=id;go('courses')},
  domGo(id){if(leaveGuard(()=>A.domGo(id)))return;sortK='';sortD=1;search='';catFilter='';csF='';asgF='';labF=false;auditedF='';tkF='';myF=false;page=1;filter='all';domainF=id;go('courses')},
  tkHl(id){tkF=tkF===id?'':id;refreshRows()},
  sortBy(k){if(sortK!==k){sortK=k;sortD=1}else if(sortD>0)sortD=-1;else{sortK='';sortD=1}
    document.querySelectorAll('th[data-sort]').forEach(th=>{const on=th.dataset.sort===sortK;on?th.setAttribute('aria-sort',sortD>0?'ascending':'descending'):th.removeAttribute('aria-sort');
      th.querySelector('i').textContent=sortMark(th.dataset.sort)});
    refreshRows()},
  clearF(){search='';catFilter='';csF='';domainF='';asgF='';labF=false;tkF='';auditedF='';filter='all';myF=false;
    $('#search').value='';['statusF','domainF','catFilter','csF','asgF','auditedF'].forEach(id=>{$('#'+id).value='';$('#'+id).classList.remove('on')});refreshRows()},
  reset(){if(!isAud())return;openModal(`<div class="ov-h"><h3>Clear all data?</h3><button class="x" data-a="close" aria-label="Close">×</button></div><div class="ov-b">All courses, audits, cases and history in this browser will be removed.</div><div class="ov-f"><button class="btn" data-a="close">Cancel</button><button class="btn danger" data-a="doReset">Clear</button></div>`)},
  // overdue testing courses show every SLA state; they sit beside real data and come out again on their own
  alertF(k){alertF=k;$('#alertPanel').outerHTML=alertPanel()},
  toggleAlerts(){listOpen.has('alerts')?listOpen.delete('alerts'):listOpen.add('alerts');$('#alertPanel').outerHTML=alertPanel()},
  toggleList(k){listOpen.has(k)?listOpen.delete(k):listOpen.add(k);render()},
  samples(){if(!isAud())return;const had=S.courses.some(c=>c.sample);had?removeSamples():addSamples();save();render();
    toast(had?'Overdue testing removed':'Overdue testing added · 8 courses, 7 cases')},
  // the lists an admin set up stay
  doReset(){if(!isAud())return closeOv();const teams=S.teams,lists=S.lists;fresh();if(teams||lists){S.teams=teams;S.lists=lists;syncLists();save()}draft=null;lastImp=null;closeOv();go('courses');toast('All data cleared')},
  startAudit(id,re){const c=course(id);c.lockedBy=user.name;c.lockedAt=Date.now();if(!re)c.auditorStatus='In Progress';
    const last=re?S.audits.filter(a=>a.courseId===id&&a.checklist?.length===8).sort((a,b)=>b.date-a.date)[0]?.checklist:null;
    const base=last?last.map(v=>v==='N/A'?'N/A':'Yes'):null;
    draft={courseId:id,crit:base?[...base]:Array(8).fill(null),base,price:c.price??'',aud:audList(c.audience),lab:!!c.lab,lpOn:!!c.learningPlan,lp:c.learningPlan||'',lpName:c.learningPlanName||'',issues:[],re:!!re};draftStart=JSON.stringify(draft);save();
    // open the form in place instead of re-rendering the page
    refreshInfo(c);
    const b=document.querySelector('[data-a=startAudit],[data-a=reaudit]'),p=b?.closest('.panel');if(!p){render();return}
    b.remove();p.insertAdjacentHTML('afterend',`<div class="expander">${auditForm(c)}</div>`);renderIssues();
    const x=p.nextElementSibling;void x.offsetWidth;x.classList.add('open');
    setTimeout(()=>{x.classList.add('done');x.scrollIntoView({behavior:'smooth',block:'nearest'})},460)},
  cancelAudit(id){const c=course(id),re=draft?.re;c.lockedBy=null;c.lockedAt=null;if(!re)c.auditorStatus='Pending';draft=null;save();refreshInfo(c);
    // fold the form away and put the Start audit button back, without redrawing the page
    const x=$('#auditForm')?.parentElement,p=x?.previousElementSibling;
    if(!x?.classList.contains('expander')||!p?.querySelector('.chead'))return render();
    p.scrollIntoView({behavior:'smooth',block:'start'});
    x.classList.remove('done','open');
    setTimeout(()=>{x.remove();p.querySelector('.chead-act').insertAdjacentHTML('afterbegin',re?`<button class="btn" data-a="reaudit" data-id="${c.id}">Re-audit</button>`
      :`<button class="btn primary" data-a="startAudit" data-id="${c.id}">Start audit</button>`)},460)},
  markAllYes(){draft.crit=draft.crit.map(v=>v||'Yes');$('#formErr').textContent='';document.querySelectorAll('#auditForm input[type=radio]').forEach(r=>r.checked=draft.crit[+r.name.slice(1)]===r.value);renderIssues()},
  addIssue(){draft.issues.push({desc:'',cat:''});renderIssues();$(`#iDesc${draft.issues.length-1}`)?.focus()},
  rmIssue(i){draft.issues.splice(+i,1);renderIssues()},
  // a discontinued course no longer exists: it leaves the active queues and its open cases are cancelled
  discCourse(id){const c=course(id),auditing=c.lockedBy;openModal(`<div class="ov-h"><h3>Discontinue ${esc(c.code)}?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">The course is marked as no longer available. It leaves the active queues${openOf(id).length?` and its ${openOf(id).length} open case${openOf(id).length>1?'s are':' is'} cancelled`:''}.</p>
      ${auditing?`<p class="warn-line" style="margin:0">${auditing===user.name?'You are':`${esc(auditing)} is`} auditing this course right now. Discontinuing ends that audit and its answers are lost.</p>`:''}
      <label class="field"><span class="req">Reason</span><input type="text" id="discWhy" placeholder="Reason the course is being retired"></label><span class="err" id="discErr"></span></div>
    <div class="ov-f"><button class="btn" data-a="close">Keep course</button><button class="btn danger" data-a="doDiscCourse" data-id="${id}">${auditing?'Discontinue anyway':'Discontinue course'}</button></div>`);$('#discWhy')?.focus()},
  doDiscCourse(id){const why=$('#discWhy').value.trim();if(!why){$('#discErr').textContent='Add a reason.';return $('#discWhy').focus()}
    const c=course(id),now=Date.now();
    openOf(id).forEach(t=>{t.status=CLOSED;t.closedAs='Cancelled';t.closedAt=now;tlog(t,'Case closed','Course discontinued')});
    c.health='Discontinued';c.auditorStatus='Completed';c.lockedBy=null;c.lockedAt=null;if(draft?.courseId===id)draft=null;editingT=null;
    log({courseId:id,action:'Course discontinued',detail:why});save();closeOv();render();toast(`${c.code} discontinued`)},
  delCourse(id){const c=course(id);openModal(`<div class="ov-h"><h3>Delete ${esc(c.code)}?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">This course has never been audited, so it is removed completely. This can't be undone.</p></div>
    <div class="ov-f"><button class="btn" data-a="close">Keep course</button><button class="btn danger" data-a="doDelCourse" data-id="${id}">Delete course</button></div>`)},
  doDelCourse(id){const c=course(id);if(!c)return closeOv();
    S.courses=S.courses.filter(x=>x.id!==id);S.logs=S.logs.filter(l=>l.courseId!==id);if(draft?.courseId===id)draft=null;
    save();closeOv();go('courses');toast(`${c.code} deleted`)},
  restoreCourse(id){const c=course(id),same=sameCourses(c);
    if(same.length)return openModal(`<div class="ov-h"><h3>${esc(c.code)} may already exist</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">An active course has the same code or name as <b>${esc(c.name)}</b>:</p>
      <ul class="same-list">${same.map(x=>`<li><button class="link mono" data-a="open" data-id="${x.id}">${esc(x.code)}</button> ${esc(x.name)} <span class="muted small">${esc(healthLabel(x))}</span></li>`).join('')}</ul>
      <p class="muted small" style="margin:0">Restoring anyway puts ${esc(c.code)} back in Pending audit next to it, and the record notes this.</p></div>
    <div class="ov-f"><button class="btn" data-a="close">Keep discontinued</button><button class="btn danger" data-a="doRestoreCourse" data-id="${id}">Restore anyway</button></div>`);
    openModal(`<div class="ov-h"><h3>Restore ${esc(c.code)}?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">The course goes straight to Pending audit and waits for a fresh audit. Its cancelled cases stay closed.</p></div>
    <div class="ov-f"><button class="btn" data-a="close">Keep discontinued</button><button class="btn primary" data-a="doRestoreCourse" data-id="${id}">Restore course</button></div>`)},
  doRestoreCourse(id){const c=course(id),same=sameCourses(c);c.health='Pending Audit';c.auditorStatus='Pending';c.cycleAuditId=null;
    log({courseId:id,action:'Course restored',detail:`Back in Pending audit${same.length?`; restored anyway, same as ${same.map(x=>x.code).join(', ')}`:''}`});save();closeOv();render();toast(`${c.code} restored · Pending audit`)},
  reaudit(id){if(isAud())A.startAudit(id,true)},
  // a re-audit that finds a No asks once before the healthy course turns Unhealthy
  confirmSame(){if(!draft)return closeOv();draft.same=true;closeOv();submitAudit()},
  confirmFail(){if(!draft)return closeOv();draft.ok=true;closeOv();submitAudit()},
  selmExport(){exportPick()},
  exAll(on){document.querySelectorAll('input[name=exGrp]:not(:disabled)').forEach(x=>x.checked=!!on);exCount()},
  exGo(){const g=exPicked();if(!g.length){$('#exErr').textContent='Pick at least one.';return}closeOv();exportSelm(g)},
  assignOpen(id){if(!isAud()||editingT===id)return;const prev=assigning;assigning=id;if(prev&&prev!==id&&ticket(prev))swapCard(prev);swapCard(id);$(`#asg-${id}`)?.focus()},
  assignBack(id){assigning=null;swapCard(id)},
  assignSave(id){const t=ticket(id),{team,bad}=teamFrom(`asg-${id}`,t.assignedTo),v=team,old=t.assignedTo||null,sv=$(`#shs-${id}`).value||null,sold=t.shStatus||null;
    if(bad||!v&&old){$(`#asgErr-${id}`).textContent=bad?'Pick a team from the list.':'Choose a team.';$(`#asg-${id}`).focus();return}
    assigning=null;
    if(v===old&&sv===sold)return swapCard(id),toast('No changes to save');
    setAssign(t,v,sv);
    save();swapCard(id,true);
    toast(v!==old?(v?`${id} assigned to ${v}`:`${id} is no longer assigned`):`${id} stakeholder status: ${sv||'Not set'}`)},
  escalate(id){const t=ticket(id);if(t.status!=='New')return;const prev=escPick;escPick=id;if(prev&&prev!==id&&ticket(prev))swapCard(prev);swapCard(id);$(`#esc-${id}`)?.focus()},
  escBack(id){escPick=null;swapCard(id)},
  admTab(k){admTab=k;admEdit=null;render()},
  admAdd(){if(!isAdmin())return;const k=admTab,m=LIST_META[k],name=admName($('#admNew').value),err=t=>{$('#admErr').textContent=t;$('#admNew').focus()};
    if(!name)return err(`Enter a ${m.one} name.`);if(name.length>40)return err('Too long (max 40 characters).');
    const same=admFind(k,name);if(same){const r=listRecs(k).find(x=>x.name===same);if(!r.hidden)return err(`${same} is already on the list.`);r.hidden=false;return admDone(`${same} is shown again`)}
    listRecs(k).push({name,hidden:false});admDone(`${name} added`);$('#admNew')?.focus()},
  admRename(i){admEdit=listRecs(admTab)[+i].name;render();$('#admName')?.select()},
  admRenameBack(){admEdit=null;render()},
  admRenameSave(){const k=admTab,m=LIST_META[k],old=admEdit,name=admName($('#admName').value),err=t=>{$('#admRenErr').textContent=t;$('#admName').focus()};
    if(!name)return err(`Enter a ${m.one} name.`);if(name.length>40)return err('Too long (max 40 characters).');
    const same=admFind(k,name);
    if(!same||same===old){const r=listRecs(k).find(x=>x.name===old);if(name===old){admEdit=null;return render()}m.move(old,name);r.name=name;admEdit=null;return admDone(`Renamed to ${name}`)}
    // another name on the list: merging moves everything over and removes this one
    admMerge={k,from:old,to:same};const n=m.uses(old);
    openModal(`<div class="ov-h"><h3>Merge ${esc(old)} into ${esc(same)}?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
      <div class="ov-b"><p style="margin:0">${n} ${m.unit}${n===1?'':'s'} move to <b>${esc(same)}</b>, and <b>${esc(old)}</b> is removed from the list. This can't be undone.</p></div>
      <div class="ov-f"><button class="btn" data-a="close">Cancel</button><button class="btn danger" data-a="admMergeGo">Merge</button></div>`)},
  admMergeGo(){const {k,from,to}=admMerge||{};closeOv();if(!k)return;LIST_META[k].move(from,to);const l=listRecs(k);l.splice(l.findIndex(x=>x.name===from),1);admMerge=null;admEdit=null;admDone(`${from} merged into ${to}`)},
  admHide(i){const r=listRecs(admTab)[+i];r.hidden=!r.hidden;admDone(r.hidden?`${r.name} hidden`:`${r.name} shown again`)},
  admDel(i){const r=listRecs(admTab)[+i],m=LIST_META[admTab];if(m.uses(r.name)||m.extra?.(r.name))return toast(`${r.name} is in use, so it can only be hidden`);
    listRecs(admTab).splice(+i,1);admDone(`${r.name} deleted`)},
  // an open case form on the same card keeps what was typed
  cmtOpen(id){const prev=commenting;commenting=id;if(prev&&prev!==id&&ticket(prev))swapCard(prev);if(editingT===id)stashForm(id);swapCard(id);$(`#cmt-${id}`)?.focus()},
  cmtBack(id){commenting=null;if(editingT===id)stashForm(id);swapCard(id)},
  cmtSave(id){const t=ticket(id),box=$(`#cmt-${id}`),v=box?.value.trim();
    if(!v){$(`#cmtErr-${id}`).textContent='Write a comment first.';box?.focus();return}
    tlog(t,'Comment',v);save();commenting=null;if(editingT===id)stashForm(id);const nu=swapCard(id,true);nu?.querySelector('.recs li')?.classList.add('new');toast('Comment posted')},
  escalateGo(id){const t=ticket(id),{team:v,bad}=teamFrom(`esc-${id}`,t.assignedTo);
    if(!v){$(`#escErr-${id}`).textContent=bad?'Pick a team from the list.':'Choose a team to escalate to.';$(`#esc-${id}`).focus();return}
    escPick=null;if(v!==t.assignedTo){tlog(t,t.assignedTo?'Reassigned':'Assigned',`${t.assignedTo||'Not assigned'} → ${v}`);t.assignedTo=v}
    // the stakeholder status is optional here
    const sv=$(`#escs-${id}`)?.value||null;if(sv!==(t.shStatus||null)){tlog(t,'Stakeholder status',`${t.shStatus||'Not set'} → ${sv||'Not set'}`);t.shStatus=sv}
    A.doEscalate(id)},
  doEscalate(id){const t=ticket(id);t.status='Escalated';t.escalatedAt=t.escalatedAt||Date.now();t.escalatedBy=user.name;tlog(t,'Escalated');save();refreshMine();
    // go straight on to the fix date: the card opens its form in place
    const prev=editingT;editingT=id;if(prev&&prev!==id)swapSelm(prev,false);
    swapCard(id,true)?.querySelector('.tk-form')?.classList.add('enter');toast(isOverdue(t)?`${id} escalated to ${t.assignedTo} · the fix date is overdue`:`${id} escalated to ${t.assignedTo} · ${slaLeft(t)}`)},
  saveT(id,quiet){if(!mine(ticket(id)))return toast(`Only ${ticket(id).escalatedBy} can update ${id}`);const t=ticket(id),fix=fromInput($(`#fix-${id}`).value),before=S.logs.length;
    if(!fixFormOk(t))return false;
    delete formDrafts[draftKey(id)];
    const moved=t.fixDate&&(fix?toInput(fix):'')!==toInput(t.fixDate);
    if(moved||!t.fixDate&&fix){if(!t.fixDate)t.firstFix=fix;tlog(t,t.fixDate?'Fix date changed':'Fix date set',`${week(t.fixDate)} → ${week(fix)} (${fmtD(fix)})`);t.fixDate=fix}
    formAssign(t);saveXNotes(t);
    if(t.fixDate&&t.status!=='In Progress'){t.status='In Progress';tlog(t,'Status → In Progress','Fix date saved')}
    if(quiet)return;
    const added=S.logs.length-before, card=document.querySelector(`.tk[data-tid="${id}"]`);
    const say=(el,txt,cls)=>{el.querySelector('.tk-saved')?.remove();el.querySelector('.tk-btns')?.insertAdjacentHTML('beforeend',`<span class="tk-saved ${cls}">${txt}</span>`)};
    if(!added){if(card)say(card,'No changes to save','none');return}
    // close the form; the card comes back with its new record rows lit up and a saved note by Update
    justSaved[id]=Date.now();save();editingT=null;const nu=swapCard(id,true);if(!nu)return toast('Saved');
    [...nu.querySelectorAll('.recs li')].slice(0,added).forEach(li=>li.classList.add('new'));say(nu,'✓ Saved','ok')},
  openT(id){if(Date.now()-(justSaved[id]||0)<500)return;const prev=editingT;editingT=id;if(prev&&prev!==id)swapSelm(prev,false);
    if(assigning===id){assigning=null;swapCard(id)?.querySelector('.tk-form')?.classList.add('enter');return}
    swapSelm(id,true)},
  cancelT(){const id=editingT;if(!id)return;['shn','smn'].forEach(k=>$(`#${k}-${id}`)&&($(`#${k}-${id}`).value=''));$(`#fix-${id}`)&&($(`#fix-${id}`).value=ticket(id).fixDate?toInput(ticket(id).fixDate):'');$(`#fasg-${id}`)&&($(`#fasg-${id}`).value=ticket(id).assignedTo||'');$(`#fshs-${id}`)&&($(`#fshs-${id}`).value=ticket(id).shStatus||'');editingT=null;swapSelm(id,false)},
  undoEsc(id){const t=ticket(id);if(!canUndoEsc(t))return toast(`${id} can't be undone now`);
    t.status='New';t.escalatedBy=null;tlog(t,'Escalation undone','Back to New');editingT=null;save();refreshMine();
    swapCard(id,true);toast(`${id} is back to New`)},
  takeOver(id){const t=ticket(id);
    openModal(`<div class="ov-h"><h3>Take over ${id}?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
      <div class="ov-b"><p style="margin:0">${esc(t.category)} · ${esc(t.detail)}</p><p class="muted small" style="margin:0">It moves from ${esc(t.escalatedBy)} to you. The fix date and the SLA clock stay as they are.</p></div>
      <div class="ov-f"><button class="btn" data-a="close">Back</button><button class="btn primary" data-a="doTakeOver" data-id="${id}">Take over</button></div>`)},
  doTakeOver(id){const t=ticket(id);closeOv();
    if(!WORKING.includes(t.status)||mine(t))return toast(`${id} has changed; nothing to take over`);
    const from=t.escalatedBy;t.escalatedBy=user.name;tlog(t,'Taken over',`from ${from}`);save();refreshMine();
    if(view.name!=='course'){render();return toast(`${id} is now yours`)}
    // the new owner goes straight to the form, like after escalating
    const prev=editingT;editingT=id;if(prev&&prev!==id)swapSelm(prev,false);
    swapCard(id,true)?.querySelector('.tk-form')?.classList.add('enter');toast(`${id} is now yours`)},
  takeBack(id){const t=ticket(id);if(!mine(t))return toast(`Only ${t.escalatedBy} can update ${id}`);
    if(t.status!==PV_RES&&t.status!==PV_DIS)return toast(`${id} was already checked by the auditor`);
    const was=shortStatus(t.status);t.status=t.fixDate?'In Progress':'Escalated';t.justification=null;tlog(t,'Taken back',`${was} withdrawn by ${user.name}`);
    editingT=id;flashId=id;save();flipRender();$(`#shn-${id}`)?.focus();toast(`${id} taken back · edit and send again`)},
  // Resolved asks once more, since it hands the case to the auditor; the form stays open behind the dialog
  resolveT(id){const t=ticket(id);if(!mine(t))return toast(`Only ${t.escalatedBy} can update ${id}`);if(!fixFormOk(t,true))return;
    openModal(`<div class="ov-h"><h3>Mark ${id} as resolved?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">${esc(t.category)} · ${esc(t.detail)}</p><p class="muted small" style="margin:0">${isAud()?'It moves to verification. If you approve it yourself, it is marked Self-approved.':'It goes to the auditor to verify the fix. You can take it back until they check it.'}</p></div>
    <div class="ov-f"><button class="btn" data-a="close">Back</button><button class="btn okb" data-a="doResolveT" data-id="${id}">Yes, resolved</button></div>`)},
  doResolveT(id){closeOv();if(!$(`#fix-${id}`)||!mine(ticket(id)))return toast(`${id} has changed; nothing was sent`);if(A.saveT(id,true)===false)return;const t=ticket(id);t.status=PV_RES;tlog(t,'Marked resolved','Sent for auditor verification');editingT=null;flashId=id;save();render();toast(`${id} sent for verification`)},
  discT(id){if(!mine(ticket(id)))return toast(`Only ${ticket(id).escalatedBy} can update ${id}`);const note=xNote(id);if(!note){$(`#shn-${id}`).focus();toast('Add a stakeholder or SELM note with the reason');return}
    if(shNoteBlocked(ticket(id))){$(`#shn-${id}`).focus();toast(SH_NEED_TEAM);return}
    const t=ticket(id);openModal(`<div class="ov-h"><h3>Ask to cancel ${id}?</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">${esc(t.category)} · ${esc(t.detail)}</p><p style="margin:0"><b>Reason:</b> ${esc(note)}</p><p class="muted small" style="margin:0">${isAud()?'It moves to verification. If you approve it yourself, it is marked Self-approved.':'It goes to the auditor, who decides whether to close it. You can take it back until they check it.'}</p></div>
    <div class="ov-f"><button class="btn" data-a="close">Back</button><button class="btn danger" data-a="doDiscT" data-id="${id}">Yes, cancel case</button></div>`)},
  doDiscT(id){closeOv();const t=ticket(id),box=$(`#shn-${id}`);if(!box||!mine(t))return toast(`${id} has changed; nothing was sent`);const note=xNote(id);if(!note)return toast('Add a stakeholder or SELM note with the reason');delete formDrafts[draftKey(id)];formAssign(t);saveXNotes(t);t.status=PV_DIS;t.justification=note;tlog(t,'Proposed cancellation',note);editingT=null;flashId=id;save();render();toast(`${id} sent for verification`)},
  startReject(id){if(rejecting)A.cancelReject();
    const el=document.querySelector(`[data-a=startReject][data-id="${id}"]`)?.closest('.tk-approve');
    rejecting=id;if(!el)return render();el.outerHTML=rejectBox(ticket(id));relayout();$('#rej-'+id)?.focus()},
  cancelReject(){const id=rejecting,el=$('#rej-'+id)?.closest('.tk-form');rejecting=null;
    if(!el)return render();el.outerHTML=approveBox(ticket(id));relayout()},
  approve(id){const t=ticket(id),last=openOf(t.courseId).length===1;
    openModal(`<div class="ov-h"><h3>${t.status===PV_DIS?`Approve cancelling ${id}?`:`Approve ${id}?`}</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
    <div class="ov-b"><p style="margin:0">${esc(t.category)} · ${esc(t.detail)}</p><p class="muted small" style="margin:0">The case closes and can't be reopened.${last?' It is the last open case, so the course becomes Compliant.':''}</p>${t.escalatedBy===user.name?'<p class="warn-line" style="margin:0">You handled this case, so it will be marked Self-approved.</p>':''}</div>
    <div class="ov-f"><button class="btn" data-a="close">Back</button><button class="btn okb" data-a="confirmApprove" data-id="${id}">Yes, approve</button></div>`)},
  confirmApprove(id){closeOv();const b=document.querySelector(`.approve-big[data-id="${id}"]`);
    if(!b||matchMedia('(prefers-reduced-motion: reduce)').matches)return A.doApprove(id);
    if(b.classList.contains('filling'))return;
    b.classList.add('filling');b.disabled=true;
    setTimeout(()=>{b.querySelector('span').textContent='✓ Approved';b.classList.add('done')},650);
    setTimeout(()=>A.doApprove(id),1150)},
  doApprove(id){const t=ticket(id),c=course(t.courseId);
    t.closedAs=t.status===PV_DIS?'Cancelled':'Resolved';t.status=CLOSED;t.closedAt=Date.now();t.selfApproved=t.escalatedBy===user.name;tlog(t,'Case closed',`Approved (${t.closedAs})${t.selfApproved?' · self-approved':''}`);
    const r=closeCycle(c);save();
    // the approved card fades out, then the other cards slide into its place and Closed cases lights up
    const kid=document.querySelector(`.tree-kid .tk[data-tid="${id}"]`)?.parentElement,done=()=>{flipRender(true);toast(`${id} closed`+(r?` · ${r}`:''))};
    if(!kid||matchMedia('(prefers-reduced-motion: reduce)').matches)return done();
    kid.animate([{opacity:1,transform:'none'},{opacity:0,transform:'scale(.95)'}],{duration:260,easing:'ease-in',fill:'forwards'}).onfinish=done},
  reject(id){const t=ticket(id),n=$(`#rej-${id}`).value.trim();if(!n){$(`#rej-${id}`).focus();toast('Add rejection notes first');return}
    const dis=t.status===PV_DIS;rejecting=null;t.status='Retest Failed';t.rejection=n;tlog(t,dis?'Cancellation rejected':'Retest failed',n);flashId=id;save();render();toast(`${id} sent back`)},
  editCrit(id){const a=S.audits.find(x=>x.id===id),box=$('#ck-'+id);if(!a||!box)return;
    document.querySelector(`[data-a=editCrit][data-id="${id}"]`)?.setAttribute('hidden','');box.innerHTML=critEditor(a)},
  cancelCrit(id){const a=S.audits.find(x=>x.id===id);$('#ck-'+id).innerHTML=critChips(a);
    document.querySelector(`[data-a=editCrit][data-id="${id}"]`)?.removeAttribute('hidden')},
  saveCrit(id){const a=S.audits.find(x=>x.id===id);
    const next=CRITERIA.map((_,i)=>document.querySelector(`#ck-${id} input[name=e${i}]:checked`)?.value||a.checklist[i]);
    // open cases mean the course still has a failing criterion
    if(!next.includes('No')&&openOf(a.courseId).length){$('#ckErr-'+id).textContent='Keep at least one No while cases are open.';return}
    const diff=next.map((v,i)=>v!==a.checklist[i]?`${CRITERIA[i]}: ${a.checklist[i]} → ${v}`:'').filter(Boolean);
    if(diff.length){a.checklist=next;log({courseId:a.courseId,auditId:a.id,action:'Criteria updated',detail:diff.join('; ')});save();
      // refresh the edit trail under this audit in place
      const ae=$('#ae-'+id),html=editTrail(a);if(ae)ae.outerHTML=html;else $('#ck-'+id).closest('.iter').insertAdjacentHTML('beforeend',html);
      $('#ae-'+id)?.classList.add('fresh')}
    A.cancelCrit(id);toast(diff.length?`Criteria updated (${diff.length} change${diff.length>1?'s':''})`:'No changes')},
  focusT(id){closeFocus();focusT=id;paintFocus()},
  unfocusT(){closeFocus()},
  toggleRecs(id){const b=document.querySelector(`[data-a=toggleRecs][data-id="${id}"]`),open=!openRecs.has(id);
    open?openRecs.add(id):openRecs.delete(id);b.closest('.recs').classList.toggle('open',open);b.closest('.recs').classList.add('reveal');b.textContent=open?b.dataset.on:b.dataset.off;relayout()},
  editPrice(id){const c=course(id);$('#priceBox').innerHTML=`<span class="price-edit">Pricing <input type="text" id="priceIn" inputmode="decimal" autocomplete="off" value="${c.price??''}" aria-label="Docebo pricing">
      <button class="btn primary sm" data-a="savePrice" data-id="${id}">Save</button><button class="btn sm" data-a="cancelPrice" data-id="${id}">Cancel</button><span class="err" id="priceErr"></span></span>`;
    const i=$('#priceIn');i.focus();i.select()},
  cancelPrice(id){$('#priceBox').innerHTML=priceView(course(id))},
  savePrice(id){const c=course(id),v=toPrice($('#priceIn').value),old=c.price??null;
    if(Number.isNaN(v)){$('#priceErr').textContent=`Enter a number from 0 to ${MAX_PRICE_TEXT}.`;return}
    if(v!==old){c.price=v;log({courseId:id,auditId:c.cycleAuditId,action:'Pricing updated',detail:`${fmtPrice(old)} → ${fmtPrice(v)}`});save();refreshTrail(c);toast('Pricing updated')}
    A.cancelPrice(id)},
  editAud(id){const c=course(id),cur=audList(c.audience);
    $('#audBox').innerHTML=`<span class="price-edit aud-edit">Audience ${withCur(AUDIENCES,cur).map(a=>`<label class="aud-opt"><input type="checkbox" name="eAud" value="${a}"${cur.includes(a)?' checked':''}> ${a}</label>`).join('')}
      <button class="btn primary sm" data-a="saveAud" data-id="${id}">Save</button><button class="btn sm" data-a="cancelAud" data-id="${id}">Cancel</button><span class="err" id="audErr"></span></span>`},
  cancelAud(id){$('#audBox').innerHTML=audView(course(id))},
  saveAud(id){const c=course(id),v=[...document.querySelectorAll('input[name=eAud]:checked')].map(x=>x.value).join(', '),old=c.audience||'';
    if(v!==old){c.audience=v;log({courseId:id,auditId:c.cycleAuditId,action:'Audience updated',detail:`${old||'—'} → ${v||'—'}`});save();refreshTrail(c);toast('Audience updated')}
    A.cancelAud(id)},
  fold(k){fold[k]=!fold[k];try{localStorage.setItem(FOLD_KEY,JSON.stringify(fold))}catch(e){}
    $('#fold-'+k).classList.toggle('shut',!!fold[k]);$(`.fold-btn[data-id=${k}]`).setAttribute('aria-expanded',!fold[k])},
  rToday(){rptFrom=rptTo=dayStart(Date.now());render()},
  exportReport(){exportReport()},
  rWeek(){rptFrom=dayStart(Date.now()-6*DAY);rptTo=dayStart(Date.now());render()},
};

document.addEventListener('click',e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  const a=el.dataset.a;
  if(A[a]){e.preventDefault();A[a](el.dataset.id)}
});
document.addEventListener('keydown',e=>{
  if(e.target.classList?.contains('combo-in')&&comboKey(e))return;
  // Admin: Enter adds or saves a name, Esc leaves the rename
  if(e.key==='Enter'&&e.target.id==='admNew'){e.preventDefault();A.admAdd();return}
  if(e.key==='Enter'&&e.target.id==='admName'){e.preventDefault();A.admRenameSave();return}
  if(e.key==='Escape'&&$('#admName')&&!$('#overlay').innerHTML){A.admRenameBack();return}
  if(e.key==='Escape'&&$('#overlay').innerHTML){const x=$('.modal .x[data-a=impHistBack],.modal .x[data-a=impHistory]');if(x)x.click();else closeOv()}
  // Escape also folds an open case form back to its Update button, without saving
  else if(e.key==='Escape'&&commenting)A.cmtBack(commenting);
  else if(e.key==='Escape'&&escPick)A.escBack(escPick);
  else if(e.key==='Escape'&&assigning)A.assignBack(assigning);
  else if(e.key==='Escape'&&editingT)A.cancelT();
  else if(e.key==='Escape'&&focusT)closeFocus();
  if(e.target.id==='priceIn'&&(e.key==='Enter'||e.key==='Escape')){e.preventDefault();A[e.key==='Enter'?'savePrice':'cancelPrice'](e.target.closest('.price-edit').querySelector('[data-a=savePrice]').dataset.id)}
  if(e.key==='Enter'&&e.target.matches('tr.click'))A.open(e.target.dataset.id);
  if(e.key==='Enter'&&(e.target.id==='fLp'||e.target.id==='fLpName'))e.preventDefault();
  if(e.key==='Enter'&&e.target.id==='pgGo'){e.preventDefault();A.pgGo()}
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.name&&/^c\d$/.test(t.name)){draft.crit[+t.name.slice(1)]=t.value;$('#formErr').textContent='';renderIssues()}
  else if(t.name&&/^e\d$/.test(t.name))t.closest('.crit-row').classList.toggle('no',t.value==='No');
  else if(t.id?.startsWith('fasg-')){const id=t.id.slice(5),team=teamFrom(t.id,ticket(id)?.assignedTo).team||'';$(`#shnL-${id}`).innerHTML=shLabel(team);$(`#shn-${id}`).placeholder=shHint(team).replace(/&amp;/g,'&')}
  else if(t.name==='exGrp')exCount();
  else if(t.id==='fLab')draft.lab=t.checked;
  else if(t.id==='fLpOn'){draft.lpOn=t.checked;const box=$('#fLp');box.hidden=!t.checked;$('#fLpName').hidden=!t.checked;$('#formErr').textContent='';if(t.checked)box.focus()}
  else if(t.name==='fAud'){draft.aud=[...document.querySelectorAll('input[name=fAud]:checked')].map(x=>x.value);$('#formErr').textContent=''}
  else if(t.name==='loginUser')$('#loginErr').textContent='';
  else if(t.id==='statusF'){filter=t.value||'all';refreshRows()}
  else if(['domainF','catFilter','csF','asgF','auditedF'].includes(t.id)){
    ({domainF:v=>domainF=v,catFilter:v=>catFilter=v,csF:v=>csF=v,asgF:v=>asgF=v,auditedF:v=>auditedF=v})[t.id](t.value);
    t.classList.toggle('on',!!t.value);refreshRows()}
  else if(t.id==='impFile')impRead(t);
  else if(t.id==='rFrom'){rptFrom=fromInput(t.value);render()}
  else if(t.id==='rTo'){rptTo=fromInput(t.value);render()}
  else if(t.id?.startsWith('iCat'))draft.issues[+t.dataset.i].cat=t.value;
});
// team picker: open on focus, narrow while typing, pick with the mouse, tidy the name when leaving
document.addEventListener('focusin',e=>{if(e.target.classList?.contains('combo-in')){comboOpen(e.target,true);e.target.select()}});
document.addEventListener('focusout',e=>{const inp=e.target;if(!inp.classList?.contains('combo-in'))return;
  const t=findTeam(inp.value),before=inp.value;if(t)inp.value=t;comboClose(inp);if(inp.value!==before)inp.dispatchEvent(new Event('change',{bubbles:true}))});
document.addEventListener('mousedown',e=>{const o=e.target.closest('.combo-opt');if(!o)return;e.preventDefault();comboPick(o.closest('.combo').querySelector('.combo-in'),o.dataset.v)});
document.addEventListener('input',e=>{
  if(e.target.classList?.contains('combo-in')){comboOpen(e.target,false);return}
  const t=e.target;
  if(t.id==='pgGo'){t.value=t.value.replace(/\D/g,'');return}
  // pricing boxes are plain text boxes that keep only digits and one decimal point (2 places)
  if(t.id==='fPrice'||t.id==='priceIn'){const v=t.value.replace(/[^\d.-]|(?!^)-/g,'').replace(/(\..*)\./g,'$1').replace(/(\.\d{2})\d+/,'$1');if(v!==t.value)t.value=v}
  if(t.id?.startsWith('iDesc'))draft.issues[+t.dataset.i].desc=t.value;
  else if(t.id==='fPrice'){draft.price=t.value;$('#formErr').textContent=''}
  else if(t.id==='fLp'){draft.lp=t.value;$('#formErr').textContent=''}
  else if(t.id==='fLpName'){draft.lpName=t.value}
  // only refresh the table body so the search box keeps focus, scroll and IME composition
  else if(t.id==='search'){search=t.value;page=1;$('#courseRows').innerHTML=courseRows();$('#pager').innerHTML=pagerHtml()}
  else if(t.id==='histQ'){histQ=t.value;$('#histRows').innerHTML=histRows()}
});
document.addEventListener('submit',e=>{
  if(e.target.id==='auditForm'){e.preventDefault();submitAudit()}
  else if(e.target.id==='loginForm'){e.preventDefault();A.signIn()}
  else if(e.target.id==='addForm'){e.preventDefault();A.saveCourse()}
  else if(e.target.id==='editForm'){e.preventDefault();A.saveEditCourse(e.target.dataset.id)}
});

/* ---------- boot ---------- */
$('#overlay').insertAdjacentHTML('beforebegin','<div id="focusHost"></div>');
S=load(); if(!S||!S.seq)fresh();
syncLists();
S.imports=S.imports||[];
// older data stored pricing as free text; keep it only if it reads as a number
[...S.courses,...S.audits].forEach(x=>{if(typeof x.price==='string'){const p=toPrice(x.price);x.price=Number.isNaN(p)?null:p}});
// the E-Learning course type is now called Learning Plan
S.courses.forEach(c=>{if(c.type==='E-Learning')c.type='Learning Plan'});
// older cases don't say who opened them: the auditor who added it later, otherwise the auditor of its audit
S.tickets.forEach(t=>{if(!t.createdBy)t.createdBy=S.logs.find(l=>l.ticketId===t.id&&l.action==='Added after audit')?.actor||S.audits.find(a=>a.id===t.auditId)?.auditor||''});
S.courses.forEach(c=>{if(c.domain==='Cloud Converged Infrastructure')c.domain=splitCloudCI(c.name)});
S.tickets.forEach(t=>{if(OLD_STAKEHOLDERS[t.assignedTo])t.assignedTo=OLD_STAKEHOLDERS[t.assignedTo];(t.shNotes||[]).forEach(n=>{if(OLD_STAKEHOLDERS[n.team])n.team=OLD_STAKEHOLDERS[n.team]})});
// fix date moves no longer wait for approval; drop any request saved by the earlier version
S.tickets.forEach(t=>{delete t.fixReq});
// last audited is the latest full audit of any result; approving fixes doesn't count, which also corrects older data
S.courses.forEach(c=>{const full=fullAudits(c),a=[...full].sort((x,y)=>y.date-x.date)[0];c.auditCount=full.length;
  if(a){c.lastAudited=a.date;c.lastAuditor=a.auditor}});
// an unfinished audit form does not survive a reload, so release its lock
S.courses.forEach(c=>{if(c.lockedBy){c.lockedBy=null;c.lockedAt=null;if(!openOf(c.id).length&&c.auditorStatus==='In Progress')c.auditorStatus='Pending'}});
// a reload in the same tab stays signed in; a new tab starts at the sign-in page
try{user=USERS.find(u=>u.id===sessionStorage.getItem(LOGIN_KEY))||null}catch(e){user=null}
// another tab saved: take its data and redraw, so tabs don't overwrite each other's work
window.addEventListener('storage',e=>{if(e.key!==KEY)return;
  let next=null;try{next=e.newValue?JSON.parse(e.newValue):null}catch(err){return}
  S=next&&next.seq?next:{courses:[],audits:[],tickets:[],logs:[],imports:[],seq:{t:1001,a:1,c:1,l:1}};S.imports=S.imports||[];syncLists();
  if(draft&&!course(draft.courseId))draft=null;
  if(editingT&&!ticket(editingT))editingT=null;
  if(focusT&&!ticket(focusT))closeFocus();
  if(rejecting&&!ticket(rejecting))rejecting=null;
  if(assigning&&!ticket(assigning))assigning=null;
  if(escPick&&!ticket(escPick))escPick=null;
  if(commenting&&!ticket(commenting))commenting=null;
  if(view.name==='course'&&!course(view.id))view={name:'courses'};
  const el=document.activeElement,id=el?.id,from=el?.selectionStart,to=el?.selectionEnd;
  render();
  const again=id&&document.getElementById(id);if(again&&again!==document.activeElement){again.focus({preventScroll:true});try{if(from!=null)again.setSelectionRange(from,to)}catch(err){}}});
render();
})();
