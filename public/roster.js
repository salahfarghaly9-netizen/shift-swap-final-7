/* Schedule studio. All uploaded text is escaped before display. */
let IMPORT_ID='', IMPORT_READY=0, ROSTER_PEOPLE={}, ROSTER_MODES={};
function typeLabel(t){return ({AnnualLeave:'Annual leave',SickLeave:'Sick leave',Training:'Training'}[t]||null);}
function isLeaveType(t){return ['AnnualLeave','SickLeave'].includes(t);}
function cairoWallNow(){return Date.parse(new Date().toLocaleString('sv-SE',{timeZone:'Africa/Cairo'}).replace(' ','T')+'Z');}
function swappableShift(s){return s.st==='Confirmed'&&!isLeaveType(s.t);}

function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function weekStart(d=new Date()) {const v=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));v.setUTCDate(v.getUTCDate()-v.getUTCDay());return v.toISOString().slice(0,10);}
async function changeWeek(delta){if(delta===0)WEEK=weekStart();else{const d=new Date((WEEK||weekStart())+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);WEEK=d.toISOString().slice(0,10);}if(REAL)await realReload();else renderWeek();}
async function offerShift(id){if(!REAL){go('post');return;}go('swaps');await marketForm();const select=document.getElementById('market-shift');if(select&&MARKET_SHIFTS.some(s=>s._id===id)){select.value=id;fillMarketShift();}document.getElementById('market-form')?.scrollIntoView({behavior:'smooth',block:'start'});}
function renderWeek(){
 const root=document.getElementById('week-cards');if(!root||!ME)return;
 const start=WEEK||weekStart(),d=new Date(start+'T12:00:00Z'),end=new Date(d);end.setUTCDate(end.getUTCDate()+6);
 document.getElementById('schedule-week').textContent=fd(d)+' → '+fd(end);
 const cards=[];
 for(let i=0;i<7;i++){const day=new Date(d);day.setUTCDate(day.getUTCDate()+i);const key=day.toISOString().slice(0,10);const shifts=MY_SH.filter(s=>new Date(s.date).toISOString().slice(0,10)===key);
 cards.push(`<article class="day-card ${shifts.length?'has-shift':''}"><div class="day-head"><span>${day.toLocaleDateString('en-GB',{weekday:'long'})}</span><strong>${day.getUTCDate()}</strong><small>${day.toLocaleDateString('en-GB',{month:'short'})}</small></div>${shifts.length?shifts.map(s=>`<div class="shift-slot"><span class="shift-dot ${esc(s.t)}"></span><b>${typeLabel(s.t)||esc(s.s)+' – '+esc(s.e)}</b><small>${esc(s.t)}${s.e<s.s?' · +1 day':''}</small><small>${typeLabel(s.t)?typeLabel(s.t)+(isLeaveType(s.t)?' · not swappable':''):esc(s.workMode==='Office'?'🏢 In the office':s.workMode==='Home'?'⌂ At home':'Work location unspecified')}</small><small>${esc(s.st)}</small>${swappableShift(s)?`<button class="btn btn-sm bp" onclick="offerShift('${esc(s.id)}')">⇄ Swap shift / hours</button>`:''}</div>`).join(''):'<p class="day-off">Day off<br><small>Available for a swap</small></p>'}</article>`);
 }
 root.innerHTML=cards.join('');
 const hours=MY_SH.reduce((n,s)=>{const a=s.s.split(':').map(Number),b=s.e.split(':').map(Number);if(isLeaveType(s.t))return n;return n+((b[0]*60+b[1]-a[0]*60-a[1]+1440)%1440)/60;},0);
 document.getElementById('actual-shifts').textContent=MY_SH.length;document.getElementById('actual-hours').textContent=hours.toFixed(1)+'h total';document.getElementById('actual-open').textContent=SWAPS.filter(s=>s.status==='Open'&&s.req.id!==ME.id).length;
 const studio=document.getElementById('import-studio');if(studio&&!studio.children.length)buildImportStudio();
}
/* Personal, scheduled estimate only. Never changes the swap-hours rule. */
const SCHEDULED_OVERTIME_BASE_MINUTES = 43 * 60;
function scheduledOvertimeMinutes(shifts) {
  const minute = function(time) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const total = shifts.reduce((sum, shift) => {
    if (!['Morning','Afternoon','Night','Half'].includes(shift.type) || !['Confirmed','NeedsCoverage'].includes(shift.status)) return sum;
    const start = minute(shift.startTime), end = minute(shift.endTime);
    return start === null || end === null ? sum : sum + ((end - start + 1440) % 1440);
  }, 0);
  return Math.max(0, total - SCHEDULED_OVERTIME_BASE_MINUTES);
}
function overtimeWeekLabel(first,last) {
  const fmt = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  return fmt.format(new Date(first)) + ' to ' + fmt.format(new Date(last));
}
let overtimeLoad = 0;
async function showScheduledOvertime(pageId) {
  if (!REAL || !ME) return;
  const page = document.getElementById(pageId);
  if (!page) return;
  let card = page.querySelector('.scheduled-overtime');
  if (!card) {
    card = document.createElement('section');
    card.className = 'card scheduled-overtime';
    card.style.cssText = 'padding:14px 16px;margin:0 0 12px;border-left:4px solid #0f766e;';
    card.innerHTML = '<h3 style="font-size:16px;margin:0 0 5px">My weekly overtime</h3><strong data-ot-value style="display:block;font-size:20px;color:#0f766e;margin-bottom:4px"></strong><small data-ot-week></small><p style="font-size:12px;margin:5px 0 0">Scheduled estimate above 43 h. Work shifts only, not payroll.</p>';
    const heading = page.querySelector('.ph');
    if (heading) heading.after(card); else page.prepend(card);
  }
  const load = ++overtimeLoad;
  const val = card.querySelector('[data-ot-value]'), range = card.querySelector('[data-ot-week]');
  val.textContent = 'Loading…'; range.textContent = '';
  try {
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts();
    const part = type => today.find(p=>p.type===type)?.value;
    const result = await api('/shifts/my?week='+part('year')+'-'+part('month')+'-'+part('day'));
    if (load !== overtimeLoad) return;
    const shifts = result.shifts || [];
    const m = scheduledOvertimeMinutes(shifts);
    val.textContent = shifts.length ? Math.floor(m/60) + ' h' + (m%60 ? ' '+m%60+' min' : '') : 'No shifts scheduled';
    range.textContent = overtimeWeekLabel(result.weekStart,result.weekEnd);
  } catch (_) { if (load === overtimeLoad) val.textContent = 'Estimate unavailable'; }
}
{
  const previousGo = window.go;
  window.go = function(page) {
    const result = previousGo.apply(this,arguments);
    if (page === 'dash' || page === 'mgrdash') showScheduledOvertime('pg-'+page);
    return result;
  };
  const previousReload = window.realReload;
  window.realReload = async function() {
    const result = await previousReload.apply(this,arguments);
    const page = document.querySelector('.pg.on')?.id;
    if (page === 'pg-dash' || page === 'pg-mgrdash') showScheduledOvertime(page);
    return result;
  };
  const current = document.querySelector('.pg.on')?.id;
  if (current === 'pg-dash' || current === 'pg-mgrdash') showScheduledOvertime(current);
}

function buildImportStudio(){document.getElementById('import-studio').innerHTML=`
 <section class="roster-hero"><div><span class="eyebrow">SCHEDULE STUDIO · For the whole team</span><h2>One file. A schedule for everyone.</h2><p>Upload Excel, review the preview, then confirm to add shifts to each employee schedule.</p></div><div class="hero-icon">▦</div></section>
 <div class="import-steps"><span><b>1</b> Upload schedule</span><span><b>2</b> Review times</span><span><b>3</b> Confirm import</span></div>
 <div class="studio-layout"><section class="card upload-card"><h3>Import team schedule</h3><p class="muted">Excel .xlsx · Maximum 2 MB</p>
 <label class="upload-zone" for="roster-file"><strong>＋ Choose an Excel file</strong><small>Email or Officer. Match names to registered accounts in the preview</small><input id="roster-file" type="file" accept=".xlsx" onchange="invalidateImport()"></label>
 <div class="field-pair"><label>Worksheet name (optional)<input class="fin" id="roster-sheet" placeholder="First worksheet by default" oninput="invalidateImport()"></label></div>
 <label>Default work location when colour is unclear<select class="fsl" id="roster-mode" onchange="invalidateImport()"><option value="Auto">Auto: orange = office, white = home</option><option value="Office">Office</option><option value="Home">Home</option><option value="Unspecified">Unspecified, review in preview</option></select></label><label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="roster-skip-unknown" onchange="invalidateImport()"> <span>Skip cells with a code the system cannot read, and import the rest</span></label><div id="people-map"></div><details class="code-map"><summary>Codes such as M or N? Define their times</summary><p class="muted">One line per code: CODE=START-END. For leave or non-working days use AN=SKIP only after checking the meaning. Example: M=08:00-16:00. Codes have no assumed times.</p><textarea class="fin" id="roster-codes" rows="3" placeholder="M=08:00-16:00\nN=20:00-08:00" oninput="invalidateImport()"></textarea></details>
 <label>Optional: Sunday start date for Team schedule only<input class="fin" type="date" id="roster-existing-team-week" onchange="invalidateImport()"></label><p class="muted">With a date, append only to existing unlinked roster identities (exact Officer name and HR Code). No accounts, personal schedules or staff messages. Leave this blank for a normal import.</p>
 <button id="preview-roster" class="btn bp" onclick="previewRoster()">Preview file</button> <button class="btn" onclick="downloadRosterTemplate()">↓ Excel template</button>
 <p id="import-status" role="status" aria-live="polite"></p></section>
 <aside class="card import-help"><span class="eyebrow">Before you start</span><h3>Your schedule, your way</h3><p><b>One row per shift</b><br>Email · Date · Start · End<br>Type and Department are optional.</p><p><b>or one row per employee</b><br>Email or Officer followed by full dates as column headers. Cells can contain 08:00-16:00, split shifts, OFF or a defined code. AN = annual leave. Orange = office, white = home. Review locations before importing.</p><p>Full dates: DD-MM-YYYY or YYYY-MM-DD. Overnight shifts belong to the day they start.</p><div class="safe-note">✓ Existing shifts are not deleted or replaced. Duplicates are skipped and conflicts are held for review.</div></aside></div><section id="roster-preview" aria-live="polite"></section>`;}
function invalidateImport(){IMPORT_ID='';IMPORT_READY=0;ROSTER_MODES={};const b=document.getElementById('commit-roster');if(b)b.disabled=true;}
async function previewRoster(){
 if(!REAL)return toast('info','Import is available after real sign in. Demo data is not saved.');
 invalidateImport();const file=document.getElementById('roster-file').files[0],status=document.getElementById('import-status'),btn=document.getElementById('preview-roster');
 if(!file)return status.textContent='Choose an Excel file first.';if(file.size>2097152)return status.textContent='File is larger than 2 MB.';
 btn.disabled=true;status.textContent='Reading the file and checking shifts…';
 try{
 const mappings={};for(const line of document.getElementById('roster-codes').value.split('\n').filter(x=>x.trim())){if(/^[^=]+=SKIP$/i.test(line.trim())){mappings[line.trim().split('=')[0].trim()]={skip:true};continue;}const m=line.trim().match(/^([^=]+)=\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);if(!m)throw new Error('Define codes using this format M=08:00-16:00');mappings[m[1].trim()]={start:m[2],end:m[3]};}
 const teamWeek=document.getElementById('roster-existing-team-week').value;
 const form=new FormData();if(teamWeek)form.append('existingTeamWeek',teamWeek);form.append('file',file);form.append('sheet',document.getElementById('roster-sheet').value.trim());form.append('mappings',JSON.stringify(mappings));form.append('people',JSON.stringify(teamWeek?{}:ROSTER_PEOPLE));form.append('workMode',document.getElementById('roster-mode').value);form.append('skipUnknown',document.getElementById('roster-skip-unknown').checked?'1':'0');
 const r=await fetch('/api/imports/preview',{method:'POST',headers:{Authorization:'Bearer '+tok()},body:form});const d=await r.json();if(!r.ok)throw new Error(d.message||'Upload failed');
 IMPORT_ID=d.importId;IMPORT_READY=d.existingTeamWeek?d.entries:d.ready;if(!d.existingTeamWeek)renderPeopleMap(d.people||[]);
 document.getElementById('roster-preview').innerHTML=`<div class="card preview-card"><h3>Schedule preview <span class="muted">/ ${esc(d.sheet)}</span></h3><p>Available worksheets: ${d.sheets.map(esc).join(' · ')}</p><div class="import-counts"><span><b>${d.ready}</b> New shift</span><span><b>${d.duplicates}</b> Duplicate, will be skipped</span><span><b>${d.off}</b> OFF or blank cell</span><span><b>${d.errors.length}</b> Error</span></div>${d.errors.length?`<div class="import-errors"><strong>Fix all errors and upload again. No data has been added.</strong><ul>${d.errors.map(e=>`<li>row ${e.row}: ${esc(e.message)}</li>`).join('')}</ul></div>`:''}${(d.warnings&&d.warnings.length)?`<div class="import-warnings" style="border-left:4px solid #d97706;background:#fffbeb;padding:10px 12px;margin:10px 0;border-radius:8px"><strong>Before you import</strong><ul style="margin:6px 0 0 18px">${d.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></div>`:''}<div class="preview-scroll"><table class="tbl"><thead><tr><th>Row</th><th>Employee</th><th>Date</th><th>from</th><th>To</th><th>Department</th><th>Work location, editable</th></tr></thead><tbody>${d.preview.map(s=>`<tr><td>${s.row}</td><td>${esc(s.email)}</td><td>${esc(s.date)}</td><td>${esc(s.startTime)}</td><td>${esc(s.endTime)}${s.endTime<s.startTime?' (+1 day)':''}</td><td>${esc(s.department)}</td><td>${['AnnualLeave','SickLeave','Training'].includes(s.type)?({AnnualLeave:'Annual leave',SickLeave:'Sick leave',Training:'Training'}[s.type]):`<select class="fsl" onchange="ROSTER_MODES[${s.sourceIndex}]=this.value">${['Office','Home','Unspecified'].map(m=>`<option value="${m}" ${m===s.workMode?'selected':''}>${m==='Office'?'Office':m==='Home'?'Home':'Unspecified'}</option>`).join('')}</select>`}</td></tr>`).join('')}</tbody></table></div><div class="commit-bar"><p>After confirmation, shifts will appear in employee schedules.</p><button class="btn bp" id="commit-roster" onclick="commitRoster()" ${d.errors.length||(!d.ready&&!(d.identities>0))?'disabled':''}>Confirm import: ${d.ready} shift${d.ready===1?'':'s'}${d.identities?` and ${d.identities} staff identities`:''}</button></div></div>`;
 if(d.existingTeamWeek){const box=document.getElementById('roster-preview');box.innerHTML=`<div class="card preview-card"><h3>Team schedule only: ${esc(d.existingTeamWeek)}</h3><p>${d.identities} existing unlinked identities · ${d.entries} entries, including explicit OFF days.</p><p>No account shifts or staff messages. Undo removes only unchanged entries from this batch.</p>${d.errors.length?`<ul>${d.errors.map(e=>`<li>Row ${e.row}: ${esc(e.message)}</li>`).join('')}</ul>`:''}<button class="btn bp" id="commit-roster" onclick="commitRoster()" ${d.errors.length||!d.entries?'disabled':''}>Confirm Team schedule import</button></div>`;}
 status.textContent='Preview ready. No shifts have been added yet.';
 const codesBox=document.getElementById('roster-codes');if(codesBox&&!codesBox.value.trim()&&d.codes&&d.codes.length)codesBox.placeholder=d.codes.map(c=>c.code+'=08:00-16:00').join('\n');
 }catch(e){status.textContent=e.message;document.getElementById('roster-preview').innerHTML='';}finally{btn.disabled=false;}
}
async function commitRoster(){if(!IMPORT_ID||!IMPORT_READY)return;const b=document.getElementById('commit-roster');b.disabled=true;try{const d=await api('/imports/'+IMPORT_ID+'/commit',{method:'POST',body:JSON.stringify({modes:ROSTER_MODES})});invalidateImport();const told=typeof d.changed==='number'?(d.changed?` ${d.changed} ${d.changed===1?'person was':'people were'} told what changed in their own schedule.`:' Nobody\'s own schedule changed, so no notice was sent.'):'';document.getElementById('import-status').textContent=(d.identityEntries&&!d.created?`Added ${d.identityEntries} Team schedule entries across ${d.identities} roster identities.`:`Added ${d.created} Shift. ${d.duplicates} Duplicate skipped.`)+told;document.getElementById('roster-preview').innerHTML='';await realReload();toast('success','Schedule imported successfully');}catch(e){document.getElementById('import-status').textContent=e.message;invalidateImport();}}
async function downloadRosterTemplate(){if(!REAL)return toast('info','Sign in first to download the template.');try{const r=await fetch('/api/imports/template',{headers:{Authorization:'Bearer '+tok()}});if(!r.ok)throw new Error('Template download failed');const u=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=u;a.download='team-roster-template.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}catch(e){toast('error',e.message);}}

function renderPeopleMap(names){if(!names.length)return;const el=document.getElementById('people-map');el.innerHTML='<h4>Match names to employee accounts</h4><p class="muted">Choose the correct registered account for each name, then preview again. Names are never matched automatically.</p>';names.forEach(name=>{const label=document.createElement('label');label.className='person-map-row';const span=document.createElement('span');span.textContent=name;const sel=document.createElement('select');sel.className='fsl';const empty=new Option('Choose employee account','');sel.add(empty);TEAM.forEach(u=>sel.add(new Option(u.name+' · '+u.email,u.email)));sel.value=ROSTER_PEOPLE[name]||'';sel.onchange=()=>{ROSTER_PEOPLE[name]=sel.value;invalidateImport();};label.append(span,sel);el.append(label);});}

// Team workflow upgrades.
const baseBuildStudio=buildImportStudio;
buildImportStudio=function(){baseBuildStudio();document.getElementById('import-studio').insertAdjacentHTML('beforeend',`<section class="card preview-card"><h3>Schedule import history</h3><p class="muted">Undo is available only for future imported shifts with no later edits or swap activity.</p><button class="btn" onclick="loadImportHistory()">View history and undo</button><button class="btn" onclick="loadAudit()">Audit log</button><button class="btn" onclick="loadSavedMappings()">Saved name mappings</button><div id="import-history"></div><div id="saved-mappings"></div></section>`);};
const basePeopleMap=renderPeopleMap;
renderPeopleMap=function(names){basePeopleMap(names);document.querySelectorAll('.person-map-row').forEach(label=>{const select=label.querySelector('select');const name=label.querySelector('span').textContent;if(select.value)ROSTER_PEOPLE[name]=select.value;});};
async function loadSavedMappings(){try{const d=await api('/imports/mappings');const root=document.getElementById('saved-mappings');root.innerHTML='<h4>Names matched to accounts</h4>';for(const m of d.mappings){const row=document.createElement('div');row.className='mapping-line';const text=document.createElement('span');text.textContent=m.officer+' → '+m.email;const b=document.createElement('button');b.className='btn btn-sm';b.textContent='Remove mapping';b.onclick=async()=>{await api('/imports/mappings/'+m._id,{method:'DELETE'});delete ROSTER_PEOPLE[m.officer];await loadSavedMappings();};row.append(text,b);root.append(row);}}catch(e){toast('error',e.message);}}
async function loadImportHistory(){try{const d=await api('/imports/history');document.getElementById('import-history').innerHTML=d.batches.length?d.batches.map(b=>`<article class="batch-row"><div><b>${esc(b.sheet)}</b><p>${esc(b.manager?.name||'Manager')} · ${esc(new Date(b.committedAt).toLocaleString('en-GB'))} · ${b.existingTeamWeek?`${b.teamEntryCount} Team schedule entries`:`${b.snapshot.length} Appointment`}</p><small>${b.undoneAt?'Undone by '+esc(b.undoneBy?.name||'Manager')+' · '+esc(new Date(b.undoneAt).toLocaleString('en-GB')):'Added to schedule'}</small></div>${!b.undoneAt?`<button class="btn bd2" onclick="undoBatch('${b._id}',this)">Undo import</button>`:''}<details><summary>Schedule as imported</summary>${b.snapshot.map(s=>`<p>${esc(String(s.date).slice(0,10))} · ${esc(s.startTime)}-${esc(s.endTime)} · ${esc(s.type)} · ${esc(s.workMode)}</p>`).join('')}</details></article>`).join(''):'<p>No confirmed imports yet.</p>';}catch(e){toast('error',e.message);}}
async function undoBatch(id,button){if(!confirm('Remove all shifts added in this import? Any later edit or swap activity blocks undo.'))return;button.disabled=true;try{const d=await api('/imports/'+id+'/undo',{method:'POST'});toast('success','Withdrawn '+d.removed+' Appointment');await realReload();await loadImportHistory();}catch(e){toast('error',e.message);button.disabled=false;}}
const basePreviewRoster=previewRoster;
previewRoster=async function(){if(REAL&&!document.getElementById('roster-existing-team-week')?.value){try{const d=await api('/imports/mappings');for(const m of d.mappings)if(!(m.officer in ROSTER_PEOPLE))ROSTER_PEOPLE[m.officer]=m.email;}catch(e){return toast('error',e.message);}}return basePreviewRoster();};
const baseRenderWeek=renderWeek;
renderWeek=function(){baseRenderWeek();if(!ME)return;try{renderNotificationControls();}catch(e){}const post=document.getElementById('pg-post');if(post&&!document.getElementById('swap-kind'))post.querySelector('.fb')?.insertAdjacentHTML('afterbegin',`<label class="fl">Request type<select class="fsl" id="swap-kind"><option value="Exchange">Exchange one shift for another, with consent from both employees and the manager</option><option value="Coverage">Cover a shift without a return shift</option></select></label>`);const list=document.getElementById('pg-swaps');if(list&&!document.getElementById('exchange-proposals'))list.insertAdjacentHTML('afterbegin','<section id="exchange-proposals"></section>');renderExchangeProposals();renderNotificationControls();};
const baseSwapList=rSwList;
rSwList=function(){baseSwapList();if(!REAL)return;const list=document.getElementById('sw-list');const open=SWAPS.filter(s=>s.status==='Open'&&(SWF==='all'||s.urg===SWF));list.querySelectorAll('.ri').forEach((row,i)=>{const sw=open[i];if(!sw)return;const badge=document.createElement('div');badge.className='mode-badge';badge.textContent=sw.raw?.mode==='Exchange'?'⇄ Two-way shift exchange':'Shift coverage';row.querySelector('.rii')?.prepend(badge);});};
const baseAcceptSw=acceptSw;
acceptSw=async function(id,name){const sw=SWAPS.find(x=>x.id===id);if(!REAL||sw?.raw?.mode!=='Exchange')return baseAcceptSw(id,name);const d=await api('/shifts?userId='+ME.id);const choices=d.shifts.filter(s=>s.status==='Confirmed'&&s.type!=='AnnualLeave'&&new Date(s.date)>=new Date(new Date().toISOString().slice(0,10)));const root=document.getElementById('exchange-proposals');root.innerHTML=`<div class="card preview-card"><h3>Choose a return shift</h3><p>You receive ${esc(name)}: ${esc(fd(sw.date))} ${esc(sw.s)}-${esc(sw.e)}. The other employee must accept your return shift before manager review.</p><select class="fsl" id="counter-shift">${choices.map(s=>`<option value="${s._id}">${esc(fd(s.date))} ${esc(s.startTime)}-${esc(s.endTime)} · ${esc(s.workMode)}</option>`).join('')}</select><button class="btn bp" onclick="submitExchange('${id}')" ${!choices.length?'disabled':''}>Send exchange offer</button><p>${choices.length?'':'No confirmed shift available in your schedule.'}</p></div>`;root.scrollIntoView({behavior:'smooth'});};
async function submitExchange(id){try{const shiftId=document.getElementById('counter-shift').value;if(!shiftId)return;await api('/swaps/'+id+'/accept',{method:'POST',body:JSON.stringify({shiftId})});toast('success','Offer sent to requester for consent');await realReload();}catch(e){toast('error',e.message);}}
function renderExchangeProposals(){const root=document.getElementById('exchange-proposals');if(!root||!REAL)return;root.innerHTML=SWAPS.filter(s=>s.status==='Proposed'&&s.req.id===ME.id).map(s=>`<article class="card preview-card"><h3>An offer needs your consent</h3><p>You give: ${esc(fd(s.date))} ${esc(s.s)}-${esc(s.e)}</p><p>and receive from ${esc(s.acc?.name)}: ${esc(fd(s.raw.acceptorShift?.date))} ${esc(s.raw.acceptorShift?.startTime)}-${esc(s.raw.acceptorShift?.endTime)}</p><button class="btn bp" onclick="consentExchange('${s.id}')">Accept and send to manager</button><button class="btn" onclick="withdrawSw('${s.id}')">Cancel request</button></article>`).join('');}
async function consentExchange(id){try{await api('/swaps/'+id+'/consent',{method:'POST'});toast('success','Waiting for manager approval');await realReload();}catch(e){toast('error',e.message);}}
const baseApprovals=rAppr;
rAppr=function(){baseApprovals();if(!REAL)return;const swaps=SWAPS.filter(s=>s.status===ATAB);document.querySelectorAll('#ap-list>.ri').forEach((row,i)=>{const s=swaps[i];if(s?.raw?.mode==='Exchange'){const b=document.createElement('p');b.textContent='⇄ In return: '+fd(s.raw.acceptorShift?.date)+' '+s.raw.acceptorShift?.startTime+' - '+s.raw.acceptorShift?.endTime+' · Both employees have consented';row.querySelector('.rii')?.prepend(b);}});};
function renderNotificationControls(){if(!REAL||document.getElementById('notification-controls'))return;document.getElementById('pg-shifts').insertAdjacentHTML('beforeend',`<section class="x-card" id="notification-controls"><h3>Schedule and swap notifications</h3><p>In-app notifications for schedule imports, undo actions and swap offers and approvals.</p><label>Reminder before shift, Cairo time<select class="fsl" id="reminder-minutes"><option value="0">Off. Choose a reminder time</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">hour</option><option value="120">two hours</option></select></label><button class="btn bp" onclick="saveReminder()">Save reminder</button><button class="btn" onclick="enablePush()">Enable device notifications</button><button class="btn" onclick="disablePush()">Disable device notifications</button><p id="push-status" role="status"></p><small>Device notifications are optional and may be late if hosting sleeps or the device is offline. On iPhone, install the app on the home screen first.</small></section>`);api('/notifications/settings').then(d=>{document.getElementById('reminder-minutes').value=d.reminderMinutes;document.getElementById('push-status').textContent=d.pushEnabled?'Device notifications enabled':'Device notifications disabled';}).catch(()=>{});}
async function saveReminder(){try{await api('/notifications/settings',{method:'PUT',body:JSON.stringify({reminderMinutes:+document.getElementById('reminder-minutes').value})});toast('success','Reminder time saved');}catch(e){toast('error',e.message);}}
async function enablePush(){const status=document.getElementById('push-status');try{if(!('serviceWorker'in navigator)||!('PushManager'in window))throw new Error('This browser does not support web notifications. Use in-app notifications.');const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('Notification permission is unavailable. You can change it in browser settings.');const {publicKey}=await api('/notifications/push-key');const reg=await navigator.serviceWorker.ready;const raw=atob(publicKey.replace(/-/g,'+').replace(/_/g,'/'));const key=Uint8Array.from(raw,c=>c.charCodeAt(0));const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});await api('/notifications/push',{method:'POST',body:JSON.stringify({subscription:sub.toJSON()})});status.textContent='Device notifications enabled. Choose a reminder time and save.';}catch(e){status.textContent=e.message;}}
async function disablePush(){try{const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();if(sub){await api('/notifications/push',{method:'DELETE',body:JSON.stringify({endpoint:sub.endpoint})});await sub.unsubscribe();}document.getElementById('push-status').textContent='Device notifications disabled';}catch(e){toast('error',e.message);}}

async function loadAudit(){try{const d=await api('/imports/audit');const r=document.getElementById('import-history');r.innerHTML='<h4>Audit log</h4>'+d.events.map(e=>`<article class="batch-row"><div><b>${esc(e.action)}</b><p>${esc(e.actor?.name||'Manager')} · ${esc(new Date(e.createdAt).toLocaleString('en-GB'))}</p><details><summary>Before / after</summary><pre style="white-space:pre-wrap;direction:ltr">${esc(JSON.stringify({before:e.before,after:e.after},null,2))}</pre></details></div></article>`).join('');}catch(e){toast('error',e.message);}}

setInterval(async()=>{if(!REAL||document.hidden)return;try{const d=await api('/notifications');NOTIFS=(d.notifications||[]).map(n=>({id:n._id,title:n.title,msg:n.message,date:new Date(n.createdAt),col:'var(--brand)',rd:!!n.isRead}));rNotifs();}catch(e){}},60000);
const basePostSwap=postSwap;
postSwap=async function(){if(!REAL)return basePostSwap();const index=document.getElementById('p-sh').value;if(index==='')return toast('error','Choose a shift');const shift=MY_SH[+index];try{await api('/swaps',{method:'POST',body:JSON.stringify({shiftId:shift.id,mode:document.getElementById('swap-kind')?.value||'Coverage',reason:document.getElementById('p-re').value.trim(),availableTimes:document.getElementById('p-av').value.trim(),urgency:document.getElementById('p-ur').value})});document.getElementById('p-re').value='';document.getElementById('p-av').value='';await realReload();go('swaps');toast('success','Swap request published');}catch(e){toast('error',e.message);}};

async function enableCalendarFeed(){if(!confirm('Create a private read-only schedule link? Any previous link will stop working.'))return;try{const d=await api('/calendar-feed/enable',{method:'POST'});const root=document.getElementById('calendar-feed-result');root.innerHTML='<label>Copy and save the link now. It will not be shown again<input id="personal-calendar-url" class="fi" readonly dir="ltr" style="width:100%"></label>';document.getElementById('personal-calendar-url').value=location.origin+d.path;document.getElementById('calendar-feed-status').textContent='Your link is ready. Follow the steps below to add it in Google.';}catch(e){toast('error',e.message);}}
async function disableCalendarFeed(){if(!confirm('Revoke this link? Google will no longer receive updates. Remove the calendar in Google too if you no longer need it.'))return;try{await api('/calendar-feed/enable',{method:'DELETE'});document.getElementById('calendar-feed-result').innerHTML='';document.getElementById('calendar-feed-status').textContent='Link revoked';}catch(e){toast('error',e.message);}}
const baseMarketWeek=renderWeek;
renderWeek=function(){baseMarketWeek();if(!REAL)return;const root=document.getElementById('pg-swaps');if(!document.getElementById('shift-market'))root.insertAdjacentHTML('beforeend',`<section class="card preview-card" id="shift-market"><h3>Propose a swap</h3><p>Offer a whole shift or part of it, and choose the times you can work in return. The system matches equal hours with a colleague in your department: your hours move to them, their hours move to you, and both schedules update once the exchange is confirmed. Matches require equal hours, the same department and no overlaps.</p><button class="btn" onclick="loadMarket()">Refresh market</button><button class="btn bp" onclick="marketForm()">Offer shift or hours for exchange</button><div id="market-form"></div><div id="market-list"></div></section>`);const mgr=document.getElementById('pg-approvals');if(mgr&&!document.getElementById('market-review'))mgr.insertAdjacentHTML('beforeend','<section class="card preview-card" id="market-review"><h3>Market matches</h3><div id="market-weekly"></div><button class="btn" onclick="loadMarket()">View matches and settings</button><div id="market-policy"></div><div id="market-manager-list"></div></section>');if(ME&&ME.role==='manager')loadWeekly();};
function marketDate(n){return new Date(n).toISOString().slice(0,16).replace('T',' ');}
async function marketForm(){try{const d=await api('/shifts?userId='+ME.id);window.MARKET_ALL_SHIFTS=d.shifts;window.MARKET_SHIFTS=d.shifts.filter(s=>s.status==='Confirmed'&&!isLeaveType(s.type)&&Date.parse(s.date.slice(0,10)+'T'+s.startTime+'Z')>cairoWallNow());const cfg=(await api('/market/policy')).policy;window.MARKET_AUTO_CONSENT=!cfg.managerApproval;document.getElementById('market-form').innerHTML=`<div class="preview-card"><h4 style="display:flex;align-items:center;gap:8px">Swap hours <button type="button" class="btn" aria-label="What this does" onclick="const h=this.parentNode.nextElementSibling;h.hidden=!h.hidden" style="width:26px;height:26px;padding:0;border-radius:50%;font-weight:700">?</button></h4><div hidden style="font-size:12px;line-height:1.5;margin:6px 0 10px;color:#475569"><p>Choose a shift, then offer only the hours you want to exchange. Days off and public holidays can take a swap; annual leave and sick leave cannot be offered or taken. ${cfg.managerApproval?'Both matched offers go to the manager for approval.':'When two offers fit, both of you get notified to confirm - the exchange completes once both sides confirm. No manager approval.'}</p><p>Current posting policy: ${cfg.managerApproval?'Manager approval required':'Both sides confirm each match, then it completes automatically'} · Rest limit ${cfg.minRestHours===null?'Manual review':cfg.minRestHours+' hours'}</p><p>By publishing, you consent to exchange these hours for a match within your selected return window, under the displayed manager policy. Choose only times you can work. All times are Cairo time.</p></div><label>Your shift<select id="market-shift" class="fsl" onchange="fillMarketShift()">${MARKET_SHIFTS.map(s=>`<option value="${s._id}">${esc(fd(s.date))} ${s.startTime}-${s.endTime}</option>`).join('')}</select></label><div id="market-current-hours"></div><label>How much<select class="fsl" id="market-portion" onchange="marketPortion()"><option value="whole">Whole shift</option><option value="partial">Some hours</option></select></label><p id="market-duration"></p><label>From<input class="fi" type="datetime-local" step="3600" id="market-start" oninput="marketDuration()"></label><label>To<input class="fi" type="datetime-local" step="3600" id="market-end" oninput="marketDuration()"></label><label>Want back from<input class="fi" type="datetime-local" step="3600" id="market-want-start" oninput="marketSuggest()"></label><label>Until<input class="fi" type="datetime-local" step="3600" id="market-want-end" oninput="marketSuggest()"></label><p id="market-suggest"></p><button class="btn bp" onclick="postMarket()">Send</button></div>`;fillMarketShift();try{const md=await api('/market');window.MARKET_OPEN=(md.offers||[]).filter(o=>o.status==='Open'&&String(o.owner?._id)!==ME.id);marketSuggest();}catch(e){}if(!MARKET_SHIFTS.length){const f=document.getElementById('market-form');const mgr=ME&&ME.role==='manager';f.innerHTML='<div style="border-left:4px solid #b45309;background:#fffbeb;padding:16px;border-radius:10px;margin:4px 0 14px"><h3 style="margin:0 0 8px">No shifts are linked to your account yet</h3><p style="margin:0 0 10px">The swap button worked. There is nothing to offer yet, because this week\'s shifts are not linked to you.</p><p style="margin:0 0 12px"><b>What to do next</b><br>'+(mgr?'Import this week\'s Excel file in Add Shift, then link each person\'s roster name in Team.':'Ask your manager to import this week\'s schedule, then to link your exact roster name in Team.')+'</p>'+(mgr?'<button class="btn bp" onclick="go(\'addshift\')">Import this week\'s schedule</button> ':'')+'<button class="btn" onclick="go(\'team\')">Open Team</button></div>';try{f.scrollIntoView({behavior:'smooth',block:'center'});}catch(e){}toast('info','No shifts linked yet. The next step is on screen.');} }catch(e){toast('error',e.message);}}
function fillMarketShift(){const s=MARKET_SHIFTS.find(x=>x._id===document.getElementById('market-shift').value);if(!s)return;const day=s.date.slice(0,10),end=new Date(day);if(s.endTime<=s.startTime)end.setUTCDate(end.getUTCDate()+1);const ws=weekStart(new Date(day+'T12:00:00')),we=new Date(ws);we.setUTCDate(we.getUTCDate()+7);const hours=MARKET_ALL_SHIFTS.filter(x=>x.type!=='AnnualLeave'&&x.status!=='Swapped').reduce((n,x)=>{const start=Date.parse(x.date.slice(0,10)+'T'+x.startTime+'Z');let end=Date.parse(x.date.slice(0,10)+'T'+x.endTime+'Z');if(end<=start)end+=86400000;return n+Math.max(0,Math.min(end,+we)-Math.max(start,Date.parse(ws+'T00:00Z')))/3600000;},0);document.getElementById('market-current-hours').textContent='This week: '+hours+' working hours. Below 43 hours is a warning, not a block.';document.getElementById('market-start').value=day+'T'+s.startTime;document.getElementById('market-end').value=end.toISOString().slice(0,10)+'T'+s.endTime;document.getElementById('market-portion').value='whole';marketDuration();}
function marketDuration(){const a=document.getElementById('market-start').value,b=document.getElementById('market-end').value;const h=(Date.parse(b)-Date.parse(a))/3600000;document.getElementById('market-duration').textContent=h>0?'You are offering '+h+' hours. Receive the same number of hours back.':'Choose a valid start and end time.';marketSuggest();}
function marketPortion(){if(document.getElementById('market-portion').value==='whole')fillMarketShift();else{document.getElementById('market-start').focus();document.getElementById('market-duration').textContent='Set Offered hours start and end within this shift, for example 10:00 to 14:00 for 4 hours.';}}
async function postMarket(){if(!confirm('Publish this offer with these terms and notify the whole team?'))return;try{const data={autoConsent:window.MARKET_AUTO_CONSENT===true,shiftId:document.getElementById('market-shift').value,start:document.getElementById('market-start').value,end:document.getElementById('market-end').value,wantStart:document.getElementById('market-want-start').value,wantEnd:document.getElementById('market-want-end').value};const r=await api('/market',{method:'POST',body:JSON.stringify(data)});document.getElementById('market-form').innerHTML='';await realReload();await loadMarket();const base=r&&r.matched?'Match found! Confirm the exchange in the list below.':'Offer published. You will be notified when it matches.';toast('success',r&&r.hoursWarning?base+' '+r.hoursWarning:base);}catch(e){toast('error',e.message);}}
/* a completed exchange should read as a success in the person's own swap history */
(function(){
  var base=window.rHist;
  if(typeof base!=='function')return;
  window.rHist=function(){
    base();
    var rows=document.querySelectorAll('#hl .tli');
    var list=(typeof HIST!=='undefined'&&HIST)||[];
    list.forEach(function(h,i){
      if(h.st!=='Completed'||!rows[i])return;
      var dot=rows[i].querySelector('.tld'); if(dot)dot.style.background='var(--green)';
      var b=rows[i].querySelector('.badge'); if(b)b.className='badge bg2';
    });
  };
})();
async function loadMarket(){try{const d=await api('/market?history=true');window.MARKET_DATA=d;const auto=!d.policy.managerApproval;const mine=o=>String(o.owner?._id)===ME.id;const didConfirm=(o,id)=>(o.confirmations||[]).some(x=>String(x)===String(id));const partner=o=>d.offers.find(x=>String(x._id)===String(o.partner));const card=o=>{const p=partner(o),my=mine(o),conf=didConfirm(o,ME.id),pConf=p?didConfirm(p,p.owner?._id):false;let status;if(o.status==='Matched')status=auto?(my?(conf?'You confirmed \u00b7 waiting for '+esc(p?.owner?.name||'the other side'):'Matched with '+esc(p?.owner?.name||'a colleague')+' - confirm the exchange suits you'):'Matched - both sides confirming'):'Matched, waiting for manager approval';else if(o.status==='Open')status='Open for matching';else status=o.status;let actions='';if(my&&o.status==='Matched'&&auto&&!conf)actions+=`<button class="btn bp" onclick="confirmMarket('${o._id}')">Confirm exchange</button><button class="btn" onclick="declineMarket('${o._id}')">Decline match</button>`;if(my&&['Open','Matched'].includes(o.status))actions+=`<button class="btn" onclick="withdrawMarket('${o._id}')">Withdraw offer</button>`;if(ME.role==='manager')actions+=`<button class="btn bd2" onclick="cancelMarket('${o._id}')">Remove this offer</button>`;if(my&&['Withdrawn','Rejected'].includes(o.status))actions+=`<button class="btn" onclick="repostMarket('${o._id}')">Repost this offer</button>`;let mgr='';if(ME.role==='manager'&&o.status==='Matched'){mgr=`<p>Return offer from ${esc(p?.owner?.name)}: ${p?marketDate(p.start):''} \u2192 ${p?marketDate(p.end):''}</p>${(d.weeklyHours?.[o._id]||[]).map(h=>`<p>${esc(h.name)} \u00b7 week ${h.weekStart}: ${h.before.toFixed(1)} hour \u2190 Before / after \u2192 ${h.after.toFixed(1)} hour ${h.under40?'\u26a0 Below 43 hours, warning only':''}</p>`).join('')}<p dir="ltr">${esc((d.restChecks?.[o._id]||[]).join(' \u00b7 '))}</p>`;if(auto)mgr+=`<p>Automatic mode: ${didConfirm(o,o.owner?._id)?esc(o.owner?.name)+' confirmed':esc(o.owner?.name)+' not confirmed yet'} \u00b7 ${p?(pConf?esc(p.owner?.name)+' confirmed':esc(p.owner?.name)+' not confirmed yet'):''}</p>`;else mgr+=`<p>Review both exchanged segments, rest gaps and staff skills before approval. Qualifications are not checked automatically.</p><button class="btn bp" onclick="approveMarket('${o._id}')">Approve both exchange offers</button><button class="btn" onclick="rejectMarket('${o._id}')">Reject match</button>`;}
return `<article class="batch-row"><div><h4>${esc(o.owner?.name)} \u00b7 ${esc(o.department)}</h4><p>offers: ${marketDate(o.start)} \u2192 ${marketDate(o.end)} (${(o.end-o.start)/3600000} hour)</p><p>Acceptable return window: ${marketDate(o.wantStart)} \u2192 ${marketDate(o.wantEnd)}</p><p>${status} \u00b7 ${esc(o.shift?.workMode||'')}</p>${mgr}${actions}</div></article>`;};
const active=d.offers.filter(o=>['Open','Matched'].includes(o.status));document.getElementById('market-list').innerHTML=active.filter(o=>ME.role!=='manager'||o.status!=='Matched'||String(o._id)<String(o.partner)).map(card).join('')||'<p>No open offers.</p>';const old=d.offers.filter(o=>mine(o)&&['Withdrawn','Rejected'].includes(o.status)).slice(0,5);if(old.length)document.getElementById('market-list').innerHTML+='<h4>Your earlier offers</h4>'+old.map(card).join('');if(ME.role==='manager'){document.getElementById('market-manager-list').innerHTML=d.offers.filter(o=>o.status==='Matched'&&String(o._id)<String(o.partner)).map(card).join('')||'<p>No matches to review.</p>';document.getElementById('market-policy').innerHTML=`<details class="swap-details"><summary>Matching settings</summary><h4>Matching policy</h4><p>Current: ${d.policy.managerApproval?'Manager approval required':'Both sides confirm, then automatic transfer'} \u00b7 Rest: ${d.policy.minRestHours===null?'Warning only':d.policy.minRestHours+' hours'}</p><label><input type="checkbox" id="market-manager-approval" ${d.policy.managerApproval?'checked':''}> Manager review before transfer</label><label>Minimum rest in hours. Leave blank for warnings only<input type="number" min="0" max="48" step="0.5" id="market-rest" class="fi" value="${d.policy.minRestHours??''}"></label><button class="btn" onclick="saveMarketPolicy()">Save manager policy</button><small>When manager review is off, matching offers notify both people and complete once each side confirms, with rest warnings attached if no limit is set. Existing pending offers are not approved retroactively.</small></details>`;loadWeekly();}}catch(e){toast('error',e.message);}}
async function loadWeekly(){if(typeof ME==='undefined'||ME.role!=='manager'||!REAL)return;const el=document.getElementById('market-weekly');if(!el)return;try{const w=await api('/market/summary/weekly');el.innerHTML=`<p>This week from ${esc(w.weekStart)}: ${w.marketExchanges} market exchanges (${w.marketHours} hours) \u00b7 ${w.swapsApproved} whole-shift swaps approved \u00b7 ${w.awaitingConfirmation} matches waiting for both sides to confirm.</p>`;}catch(e){}}
async function confirmMarket(id){if(!confirm('Confirm this exchange suits you? It completes once the other side confirms too.'))return;try{const r=await api('/market/'+id+'/confirm',{method:'POST'});await realReload();await loadMarket();toast('success',r&&r.complete?'Exchange completed - both schedules updated':'Confirmed. Waiting for the other side to confirm.');}catch(e){toast('error',e.message);}}
async function declineMarket(id){if(!confirm('Decline this match? Both offers go back to open matching.'))return;try{await api('/market/'+id+'/decline',{method:'POST'});await loadMarket();toast('success','Match declined. Both offers are open again.');}catch(e){toast('error',e.message);}}
async function repostMarket(id){const o=(window.MARKET_DATA?.offers||[]).find(x=>String(x._id)===String(id));if(!o)return;go('swaps');await marketForm();const sv=document.getElementById('market-start')?.value;if(!sv)return;const st=Date.parse(sv),dur=o.end-o.start,wdur=o.wantEnd-o.wantStart;document.getElementById('market-end').value=new Date(st+dur).toISOString().slice(0,16);const ws=st+7*86400000,from=new Date(ws).toISOString().slice(0,16),until=new Date(ws+wdur).toISOString().slice(0,16);document.getElementById('market-want-start').value=from;document.getElementById('market-want-end').value=until;const row=document.querySelector('#wf-return-options .wf-option');if(row){row.querySelector('.wf-from').value=from;row.querySelector('.wf-until').value=until;}document.getElementById('market-portion').value='partial';marketDuration();document.getElementById('market-form')?.scrollIntoView({behavior:'smooth',block:'start'});toast('success','Prefilled from your earlier offer - adjust anything and publish.');}
function marketSuggest(){const el=document.getElementById('market-suggest');if(!el)return;const st=Date.parse(document.getElementById('market-start')?.value),en=Date.parse(document.getElementById('market-end')?.value),ws=Date.parse(document.getElementById('market-want-start')?.value),we=Date.parse(document.getElementById('market-want-end')?.value);if(!st||!en||!ws||!we||en<=st||we<=ws){el.textContent='';return;}const dur=en-st;const fits=(window.MARKET_OPEN||[]).filter(o=>o.end-o.start===dur&&o.start>=ws&&o.end<=we&&st>=o.wantStart&&en<=o.wantEnd);el.textContent=fits.length?fits.length+' colleague(s) match this window right now: '+fits.slice(0,3).map(o=>o.owner?.name).filter(Boolean).join(', ')+(fits.length>3?'\u2026':'')+' - publish, then both sides confirm to complete.':'No open offers match this exact window yet - the team is notified when you publish.';}
async function withdrawMarket(id){try{await api('/market/'+id+'/withdraw',{method:'POST'});await loadMarket();}catch(e){toast('error',e.message);}}
async function approveMarket(id){if(!confirm('Have you reviewed both offers, rest and skills? Approval immediately transfers the hours between both schedules.'))return;try{await api('/market/'+id+'/approve',{method:'POST'});await realReload();await loadMarket();toast('success','Hours exchanged and both schedules updated');}catch(e){toast('error',e.message);}}
async function saveMarketPolicy(){if(!confirm('Change manager policy for new offers?'))return;try{const v=document.getElementById('market-rest').value;await api('/market/policy',{method:'PUT',body:JSON.stringify({managerApproval:document.getElementById('market-manager-approval').checked,minRestHours:v===''?null:+v})});await loadMarket();}catch(e){toast('error',e.message);}}

async function rejectMarket(id){if(!confirm('Reject both matched offers?'))return;try{await api('/market/'+id+'/reject',{method:'POST'});await loadMarket();}catch(e){toast('error',e.message);}}

// Isolated in-browser preview. Never calls an API or changes real team records.
let MARKET_DEMO_APPROVED=false;
const marketDemoRender=renderWeek;
renderWeek=function(){marketDemoRender();if(REAL||!ME)return;const root=document.getElementById('pg-approvals');if(root&&!document.getElementById('market-demo-preview'))root.insertAdjacentHTML('beforeend','<section class="card preview-card" id="market-demo-preview"></section>');renderMarketDemo();};
function renderMarketDemo(){const r=document.getElementById('market-demo-preview');if(!r||REAL)return;r.innerHTML=`<h3>Isolated demo: two matching offers</h3><p>Device-only illustration. This is not a real multi-account marketplace and nothing is saved to the team database.</p><article class="batch-row"><div><h4>Demo Amal ⇄ Demo Bassem</h4><p>Amal offers Saturday 18:00-22:00 in the office for Sunday 08:00-12:00 at home from Bassem.</p><p>Rest for Amal: 20h. Rest for Bassem: 50h. No minimum is enforced. Review short gaps and staff skills.</p><p>Amal: 40h before / 40h after. Bassem: 40h before / 40h after.</p><p>${MARKET_DEMO_APPROVED?'Demo approved: Amal received Sunday hours and Bassem received Saturday hours. Both receive a demo notification.':'One match to review. No transfer before manager approval.'}</p><button class="btn bp" onclick="approveMarketDemo()" ${MARKET_DEMO_APPROVED?'disabled':''}>Approve demo pair</button><button class="btn" onclick="MARKET_DEMO_APPROVED=false;renderMarketDemo()">Reset demo</button></div></article>`;}
function approveMarketDemo(){if(REAL)return;MARKET_DEMO_APPROVED=true;renderMarketDemo();toast('success','Approved in this device-only preview. No real team data changed');}

// Load the desk-break studio after the main app shell.
{const script=document.createElement('script');script.src='/breaks.js';document.body.appendChild(script);}

async function approveMember(id){const u=TEAM.find(x=>x.id===id);if(!u)return;const department=prompt('Confirm the department for '+u.name+'. Verify this person outside the app before approving.',u.dept);if(!department?.trim())return;if(!confirm('Approve '+u.name+' ('+u.email+') in '+department.trim()+'?'))return;try{await api('/users/'+id,{method:'PATCH',body:JSON.stringify({membership:'approved',department:department.trim(),isActive:true})});toast('success','Member approved');await realReload();}catch(e){toast('error',e.message);}}
async function rejectMember(id){if(!confirm('Reject this registration?'))return;try{await api('/users/'+id,{method:'PATCH',body:JSON.stringify({membership:'rejected',isActive:false})});await realReload();}catch(e){toast('error',e.message);}}

{const script=document.createElement('script');script.src='/membership.js';document.body.appendChild(script);}


// ICD-10 lookup entry removed at Salah's request (17:28 voice note): the page still exists at
// /icd10.html for anyone with a direct link, but it is no longer offered in the sidebar.

/* Self-service password recovery. The server owns eligibility and email delivery. */
(function () {
  function build() {
    var host = document.getElementById('au-in');
    if (!host || document.getElementById('fp-link')) return;
    var link = document.createElement('button');
    link.id = 'fp-link'; link.type = 'button'; link.className = 'bf';
    link.style.cssText = 'background:none;color:#0f766e;box-shadow:none;padding:6px 0;margin-top:4px;font-size:13px;text-decoration:underline;';
    link.textContent = 'Forgot password?';
    link.setAttribute('aria-expanded','false'); link.setAttribute('aria-controls','fp-panel');
    var panel = document.createElement('form');
    panel.id = 'fp-panel'; panel.hidden = true;
    panel.style.cssText = 'text-align:left;margin-top:10px;padding:12px;border:1px solid #d6e5e4;border-radius:12px;';
    panel.innerHTML = `<label for="fp-email" style="display:block;color:#334155;font-size:13px;margin-bottom:6px">Systo account email</label>
      <input id="fp-email" type="email" autocomplete="email" required maxlength="254" placeholder="you@example.com" style="width:100%;box-sizing:border-box;padding:9px;border:1px solid #cbd5e1;border-radius:8px;font-size:16px">
      <button class="bf" type="submit" style="margin-top:8px">Send reset link</button>
      <p role="status" aria-live="polite" style="margin:8px 0 0;color:#475569;font-size:13px;line-height:1.45"></p>`;
    var email = panel.querySelector('input'), send = panel.querySelector('button'), status = panel.querySelector('[role=status]');
    link.onclick = function () {
      panel.hidden = !panel.hidden;
      link.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) {
        if (!email.value) email.value = document.getElementById('li-em')?.value || '';
        email.focus();
      }
    };
    panel.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (send.disabled) return;
      send.disabled = true;
      status.textContent = 'Requesting a reset link…';
      try {
        var response = await fetch('/api/auth/forgot-password', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:email.value.trim()})});
        if (!response.ok) throw new Error('Request unavailable');
        status.textContent = 'If this address can receive a reset link, check your inbox and spam folder. Use the latest link within 30 minutes.';
      } catch (_) {
        status.textContent = 'Could not request a link right now. Try again later.';
      } finally { send.disabled = false; }
    });
    host.appendChild(link); host.appendChild(panel);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
  setTimeout(build, 1500);
})();

let CANCEL_ARMED=null,CANCEL_TIMER=null;
window.cancelMarket=async function(id){
  if(localStorage.getItem('nc_token')==='demo'){toast('info','Demo preview: nothing is removed.');return;}
  if(CANCEL_ARMED!==id){CANCEL_ARMED=id;clearTimeout(CANCEL_TIMER);CANCEL_TIMER=setTimeout(()=>{CANCEL_ARMED=null;},8000);toast('info','Tap Remove again to take this offer off the market.');return;}
  CANCEL_ARMED=null;clearTimeout(CANCEL_TIMER);
  try{await api('/market/'+id,{method:'DELETE'});await loadMarket();toast('success','Offer removed from the market');}catch(e){toast('error',e.message);}
};

{const link=document.createElement('link');link.rel='stylesheet';link.href='/design-v3.css?v=3';document.head.appendChild(link);const s3=document.createElement('script');s3.src='/design-v3.js?v=3';document.body.appendChild(s3);}

/* The person who asked can cancel their own open request, from their own card.
   One clear action: the old small "Withdraw" link on the same card is hidden so
   there are not two buttons doing the same thing, and the section holding the
   card opens itself when the person has a request waiting, so it can be found. */
(function () {
  if (typeof rSwList !== 'function') return;
  const before = rSwList;
  window.cancelSwapRequest = async function (id) {
    if (!confirm('Cancel this request? It leaves the board and your shift goes back to how it was.')) return;
    try {
      await api('/swaps/' + id + '/withdraw', { method: 'POST' });
      toast('success', 'Request cancelled');
      await realReload();
    } catch (e) { toast('error', e.message); }
  };
  rSwList = function () {
    before();
    try {
      if (!REAL || !ME) return;
      const list = document.getElementById('sw-list');
      if (!list) return;
      const open = SWAPS.filter(s => s.status === 'Open' && (SWF === 'all' || s.urg === SWF));
      let mineOpen = false;
      list.querySelectorAll('.ri').forEach(function (row, i) {
        const sw = open[i];
        if (!sw) return;
        const isMine = String(sw.req && sw.req.id) === String(ME.id);
        /* the old link, same endpoint, hidden wherever our button appears */
        row.querySelectorAll('button').forEach(function (b) {
          if ((b.getAttribute('onclick') || '').indexOf('withdrawSw(') > -1) b.style.display = 'none';
        });
        if (!isMine) return;
        if (['Open', 'Proposed', 'Accepted'].indexOf(sw.status) < 0) return;
        if (sw.acc) return;
        mineOpen = true;
        if (row.querySelector('[data-cancel-swap]')) return;
        const b = document.createElement('button');
        b.className = 'btn bp';
        b.setAttribute('data-cancel-swap', sw.id);
        b.textContent = 'Cancel request';
        b.onclick = function () { window.cancelSwapRequest(sw.id); };
        const wrap = document.createElement('div');
        wrap.style.cssText = 'margin-top:10px;display:flex;gap:8px';
        wrap.appendChild(b);
        (row.querySelector('.rii') || row).appendChild(wrap);
      });
      if (mineOpen) {
        const openIt = function () {
          const host = list.closest('details') || document.getElementById('wf-legacy');
          if (host && !host.open) host.open = true;
        };
        openIt();
        setTimeout(openIt, 400);
        setTimeout(openIt, 1200);
      }
    } catch (e) {}
  };
})();

/* Swap tab entry point. An employee can start an offer from this page without
   having to find My week first, and a person with nothing to offer is told so
   plainly instead of seeing an empty page. */
(function () {
  function host() {
    var p = document.getElementById('pg-swaps');
    if (!p) return null;
    var h = document.getElementById('shift-market');
    if (!h) {
      h = document.createElement('section');
      h.className = 'card preview-card';
      h.id = 'shift-market';
      h.innerHTML = '<div id="market-form"></div><div id="market-list"></div>';
      p.appendChild(h);
    }
    h.style.display = '';
    return h;
  }
  window.offerEntry = async function () {
    var h = host();
    if (!h || typeof marketForm !== 'function') return;
    await marketForm();
    var f = document.getElementById('market-form');
    if (f && f.scrollIntoView) { try { f.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }
  };
  function upcoming() {
    if (!REAL || !ME) return Promise.resolve([]);
    return api('/shifts?userId=' + ME.id).then(function (d) {
      return (d.shifts || []).filter(function (s) {
        return s.status === 'Confirmed' && !isLeaveType(s.type) &&
          Date.parse(String(s.date).slice(0, 10) + 'T' + s.startTime + 'Z') > cairoWallNow();
      });
    }).catch(function () { return []; });
  }
  function build() {
    var h = host();
    if (!h || !REAL || !ME) return;
    Array.prototype.forEach.call(h.children, function (c) {
      if (c.id === 'wf-entry' || c.id === 'market-form' || c.id === 'market-list') return;
      if (c.tagName === 'H3' || c.tagName === 'P' || c.tagName === 'BUTTON') c.style.display = 'none';
    });
    Array.prototype.forEach.call(h.querySelectorAll('button'), function (b) {
      if (b.id !== 'wf-entry-btn' && /offer a shift or hours/i.test(b.textContent || '')) b.style.display = 'none';
    });
    var card = document.getElementById('wf-entry');
    if (!card) {
      card = document.createElement('section');
      card.id = 'wf-entry';
      card.className = 'card preview-card';
      card.style.margin = '0 0 12px';
      card.innerHTML = '<div style="font-size:17px;font-weight:800;margin:0 0 6px">Offer a shift or hours</div>' +
        '<div id="wf-entry-sub" style="font-size:13px;color:#475569;line-height:1.5;margin:0 0 12px">Pick one of your own shifts, choose the hours to give away, and add the time you can work back. Your request goes to the swap board.</div>' +
        '<button class="btn bp" id="wf-entry-btn" onclick="window.offerEntry()">Offer a shift or hours</button>';
      h.insertBefore(card, h.firstChild);
    }
    card.style.display = '';
    upcoming().then(function (list) {
      var sub = document.getElementById('wf-entry-sub'), btn = document.getElementById('wf-entry-btn');
      if (!sub || !btn) return;
      if (list.length) {
        sub.textContent = 'Pick one of your own shifts, choose the hours to give away, and add the time you can work back. Your request goes to the swap board.';
        btn.style.display = '';
      } else {
        sub.textContent = 'You have no upcoming shifts to offer yet. Your shifts appear here once this week\u2019s schedule is linked to you.';
        btn.style.display = 'none';
      }
    });
  }
  if (typeof go === 'function') {
    var oldGo = go;
    go = function (p) { oldGo(p); setTimeout(build, 80); setTimeout(build, 900); };
  }
  setInterval(build, 1500);
  setTimeout(build, 1200);
})();
