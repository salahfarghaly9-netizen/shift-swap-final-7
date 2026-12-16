/* Task-first swap workflow. */
(()=>{
const css=document.createElement('style');css.textContent=`.wf-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}.wf-tabs button[aria-selected=true]{background:#174d69;color:white}.wf-card{padding:18px;margin:12px 0;border:1px solid #c5d4df;border-left:5px solid #15617c;border-radius:14px;background:white}.wf-card.waiting{border-left-color:#8b5b00;background:#fff9e9}.wf-card.done{border-left-color:#21714b;background:#eefaf2}.wf-tag{display:inline-block;padding:5px 9px;border-radius:6px;border:1px solid currentColor;font-weight:700;font-size:12px}.wf-card.waiting .wf-tag{border-radius:20px;color:#724700}.wf-card.done .wf-tag{color:#185837}.wf-card p{margin:9px 0;line-height:1.6}.wf-option{border:1px dashed #55788e;border-radius:10px;padding:12px;margin:12px 0}.wf-option label{display:block;margin:8px 0}.wf-summary{display:grid;grid-template-columns:1fr 1fr;gap:10px}.wf-summary>div{padding:12px;background:#edf4fa;border-radius:9px}.wf-more{margin:8px}.wf-more summary{color:#c9dce4;padding:12px;cursor:pointer}.wf-check{padding:14px;background:#edf7fc;border:1px solid #c0d9e7;border-radius:12px;margin:12px 0}.wf-check ol{padding-left:24px}.wf-check li{padding:6px 0}#pwa-banner{padding:7px 12px!important;min-height:0!important;gap:8px!important}#pwa-banner .pwa-banner-icon,#pwa-banner .pwa-banner-desc{display:none!important}#pwa-banner .pwa-banner-title{font-size:12px!important}#pwa-banner .pwa-install-btn{padding:7px 10px!important;font-size:12px!important}.wf-card details{margin:12px 0}.wf-card details summary{cursor:pointer}.wf-card button{margin:5px 0}.wf-card:target{outline:3px solid #174d69}@media(max-width:480px){.wf-summary{grid-template-columns:1fr}.wf-card{padding:14px}.wf-tabs button{flex:1;font-size:12px}.wf-option input{max-width:100%}}`;document.head.appendChild(css);
let tab='available',data=null,ready=false;const statusCheck=REAL?api('/team-roster/me-status').then(d=>{ready=d.linked||d.hasShifts;checklist();}).catch(()=>{}):null;
function setupNav(){for(const id of ['ne','nm']){const nav=document.getElementById(id);if(!nav)continue;let more=nav.querySelector('.wf-more');if(!more){more=document.createElement('details');more.className='wf-more';more.innerHTML='<summary>More</summary>';nav.appendChild(more);}for(const key of ['dash','brk','quote','reports','bday','history','icd10']){const b=nav.querySelector(':scope > [data-p="'+key+'"]');if(b)more.appendChild(b);}/* 14 Dec: Salah removed the four screens that had no real page - Google Calendar, Shift Notes, Weekly Planner and Swap Market. They stay in the demo only. */for(const gone of ['gcal','notes','planner','trade']){const b=nav.querySelector('[data-p="'+gone+'"]');if(b)b.remove();}const post=nav.querySelector(':scope > [data-p="post"]');if(post)post.remove();const swaps=nav.querySelector('[data-p="swaps"]');if(swaps)swaps.innerHTML='<span class="nic">⇄</span> Swap';else{const b=document.createElement('button');b.className='ni';b.dataset.p='swaps';b.textContent='⇄ Swap';b.onclick=()=>go('swaps');nav.insertBefore(b,more);}}}
function checklist(){if(!REAL||!ME)return;for(const id of ['pg-shifts','pg-mgrdash']){const page=document.getElementById(id);let c=page.querySelector('.wf-check');if(!c){c=document.createElement('section');c.className='wf-check';page.prepend(c);}c.innerHTML='<strong>Get ready to swap</strong><ol><li>✓ Account approved</li><li>'+(ready?'✓ Personal schedule available':'○ Personal schedule not linked yet. '+(ME.role==='manager'?'<button class="btn" onclick="go(\'team\');approveMember(ME.id)">Link own roster</button>':'Ask your manager to verify and link your HR identity.'))+'</li><li>'+(ready?'<button class="btn bp" onclick="go(\'swaps\');marketForm()">Choose shift / hours</button>':'Browse Team schedule while your account is being linked.')+'</li></ol>';}}
function tidyLabels(){for(const id of ['ne','nm']){const nav=document.getElementById(id);if(!nav)continue;for(const nl of nav.querySelectorAll('.nl')){let el=nl.nextElementSibling,has=false;while(el&&!el.classList.contains('nl')){if(el.classList.contains('ni')){has=true;break;}el=el.nextElementSibling;}nl.style.display=has?'':'none';}}}
const oldGo=go;go=function(p){if(REAL&&(p==='post'||p==='trade'))p='swaps';oldGo(p);setupNav();checklist();tidyLabels();if(REAL&&p==='swaps'){TITLES.swaps='Swap';document.getElementById('pgt').textContent='Swap';const page=document.getElementById('pg-swaps');for(const child of page.children)if(!['shift-market','exchange-proposals'].includes(child.id))child.style.display='none';let legacy=document.getElementById('wf-legacy');if(!legacy){legacy=document.createElement('details');legacy.id='wf-legacy';legacy.innerHTML='<summary>Earlier whole-shift requests</summary>';page.appendChild(legacy);}const oldList=document.getElementById('sw-list');if(oldList)legacy.appendChild(oldList);legacy.style.display='block';loadMarket();}if(REAL&&p==='approvals')loadMarket();};
const oldRender=renderWeek;renderWeek=function(){oldRender();setupNav();checklist();tidyLabels();};
const oldForm=marketForm;marketForm=async function(){await oldForm();const root=document.getElementById('market-form');if(!root?.querySelector('#market-want-start'))return;for(const id of ['market-want-start','market-want-end'])document.getElementById(id).closest('label').style.display='none';const options=document.createElement('div');options.id='wf-return-options';options.innerHTML='<h4 style="display:flex;align-items:center;gap:8px">Want back '
+'<button type="button" class="btn" aria-label="How return options work" onclick="const h=this.parentNode.nextElementSibling;h.hidden=!h.hidden" style="width:26px;height:26px;padding:0;border-radius:50%;font-weight:700">?</button></h4>'
+'<div hidden style="font-size:12px;line-height:1.5;margin:6px 0">Any ONE of these options can match. You receive the same number of hours.</div>';root.querySelector('#market-want-start').closest('label').before(options);window.addReturnOption=()=>{if(options.querySelectorAll('.wf-option').length>=7)return toast('info','Up to 7 alternatives per offer.');const row=document.createElement('div');row.className='wf-option';row.innerHTML='<strong>Option</strong><label>I can work from<input class="fi wf-from" type="datetime-local" step="3600"></label><label>Until<input class="fi wf-until" type="datetime-local" step="3600"></label><button class="btn" type="button">Remove option</button>';row.querySelector('button').onclick=()=>{if(options.querySelectorAll('.wf-option').length>1)row.remove();else toast('info','Keep at least one return option.');};options.appendChild(row);};addReturnOption();const add=document.createElement('button');add.className='btn';add.type='button';add.textContent='+ Add another day / time';add.onclick=addReturnOption;options.after(add);root.scrollIntoView({behavior:'smooth',block:'start'});};
function fieldError(el,msg){try{if(el&&el.scrollIntoView)el.scrollIntoView({behavior:'smooth',block:'center'});}catch(_){}toast('error',msg);}
postMarket=async function(){try{
 const rows=[...document.querySelectorAll('.wf-option')];
 if(!rows.length)return toast('error','Add one return option: the day and hours you can work back.');
 const now=Date.now(),WEEK=7*86400000,returnOptions=[];
 for(let i=0;i<rows.length;i++){
  const n='Return option '+(i+1)+': ',fromEl=rows[i].querySelector('.wf-from'),untilEl=rows[i].querySelector('.wf-until');
  if(!fromEl.value)return fieldError(fromEl,n+'fill "I can work from".');
  if(!untilEl.value)return fieldError(untilEl,n+'fill "Until".');
  const a=Date.parse(fromEl.value),b=Date.parse(untilEl.value);
  if(!(b>a))return fieldError(untilEl,n+'"Until" must be after "I can work from".');
  if(a<=now)return fieldError(fromEl,n+'"I can work from" has already passed. Pick a future time.');
  if(a>now+60*86400000)return fieldError(fromEl,n+'"I can work from" must be within the next 60 days.');
  if(b>now+60*86400000)return fieldError(untilEl,n+'"Until" must be within the next 60 days.');
  returnOptions.push({start:fromEl.value,end:untilEl.value});
 }
 const body={autoConsent:window.MARKET_AUTO_CONSENT===true,shiftId:document.getElementById('market-shift').value,start:document.getElementById('market-start').value,end:document.getElementById('market-end').value,returnOptions};
 const offHour=[body.start,body.end,...returnOptions.flatMap(w=>[w.start,w.end])].filter(v=>!/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(v||''));
 if(offHour.length)return fieldError(document.getElementById('market-start'),'Times must be on the hour. Pick a whole hour, no minutes.');
 const duration=(Date.parse(body.end)-Date.parse(body.start))/3600000;
 if(!(duration>0))return fieldError(document.getElementById('market-end'),'The offered hours: "To" must be after "From".');
 if(!confirm('Publish '+duration+' hours with '+returnOptions.length+' alternative return option(s)? A match uses ONE option, never all.'))return;
 const r=await api('/market',{method:'POST',body:JSON.stringify(body)});document.getElementById('market-form').innerHTML='';tab=r&&r.matched?'waiting':'mine';await realReload();await loadMarket();toast('success',r&&r.matched?'Match found! Open it here and confirm the exchange.':'Offer posted. Waiting for a matching offer.');}catch(e){toast('error',e.message);}};
const format=n=>new Date(n).toLocaleString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false});
const span=(a,b)=>esc(format(a))+' to '+esc(format(b));
function renderCards(){if(!data)return;const offers=data.offers,auto=!!(data.policy&&!data.policy.managerApproval);const mine=o=>String(o.owner?._id)===ME.id;const didConfirm=(o,id)=>(o.confirmations||[]).some(x=>String(x)===String(id));const list=offers.filter(o=>tab==='mine'?mine(o):tab==='waiting'?o.status==='Matched':o.status==='Open'&&!mine(o));const card=o=>{const partner=offers.find(x=>x._id===o.partner),h=(o.end-o.start)/3600000,my=mine(o),conf=didConfirm(o,ME.id),pConf=partner?didConfirm(partner,partner.owner?._id):false;
let actions='';
if(ME.role==='manager'&&o.status==='Matched'){actions=`<details><summary>Hours and rest warnings</summary>${(data.weeklyHours?.[o._id]||[]).map(w=>`<p>${esc(w.name)}: ${w.before} \u2192 ${w.after} hours${w.under40?' \u00b7 Below 43, warning only':''}</p>`).join('')}<p>${esc((data.restChecks?.[o._id]||[]).join(' '))}</p></details>`;if(auto)actions+=`<p>Automatic mode: ${didConfirm(o,o.owner?._id)?esc(o.owner?.name)+' confirmed':esc(o.owner?.name)+' not confirmed yet'} \u00b7 ${partner?(pConf?esc(partner.owner?.name)+' confirmed':esc(partner.owner?.name)+' not confirmed yet'):''}</p>`;else actions+=`<button class="btn bp" onclick="approveMarket('${o._id}')">Approve both exchange offers</button> <button class="btn" onclick="rejectMarket('${o._id}')">Reject match</button>`;}
else if(my&&o.status==='Matched'&&auto){actions=(conf?`<p>You confirmed \u00b7 waiting for ${esc(partner?.owner?.name||'the other side')} to confirm too.</p>`:`<p>This match completes when both sides confirm.</p><button class="btn bp" onclick="confirmMarket('${o._id}')">Confirm exchange</button> <button class="btn" onclick="declineMarket('${o._id}')">Decline match</button>`)+` <button class="btn" onclick="withdrawMarket('${o._id}')">Withdraw offer</button>`;}
else if(my&&['Open','Matched'].includes(o.status))actions=`<button class="btn" onclick="withdrawMarket('${o._id}')">Withdraw offer</button>`;
else if(my&&['Withdrawn','Rejected'].includes(o.status))actions=`<button class="btn" onclick="repostMarket('${o._id}')">Repost this offer</button>`;
if(ME.role==='manager'&&['Open','Matched'].includes(o.status))actions+=` <button class="btn bd2" onclick="cancelMarket('${o._id}')">Remove this offer</button>`;
const tag=o.status==='Matched'?(auto?(my?(conf?'\u25f7 You confirmed':'\u25f7 Waiting for your confirmation'):'\u25f7 Waiting for both sides to confirm'):'\u25f7 Both sides confirming'):o.status==='Approved'?'\u2713 Completed - manager told':o.status==='Open'?'\u25c7 Available':esc(o.status);
return `<article id="offer-${o._id}" class="wf-card ${o.status==='Matched'?'waiting':o.status==='Approved'?'done':''}"><span class="wf-tag">${tag}</span><h4>${esc(o.owner?.name||'Employee')} \u00b7 ${h} hours</h4><p><strong>Gives:</strong> ${span(o.start,o.end)}<br>${esc(o.shift?.workMode||'')} \u00b7 ${h} hours</p>${partner?`<div class="wf-summary"><div><strong>Receives from ${esc(partner.owner?.name)}</strong><p>${span(partner.start,partner.end)}</p></div><div><strong>${(()=>{const pin=(partner.end-partner.start)/3600000,g=Math.round((pin-h)*10)/10;return g===0?'Equal hours':(g>0?'+'+g+' h for you':g+' h against you');})()}</strong><p>${h} out / ${(partner.end-partner.start)/3600000} in</p></div></div>`:`<p><strong>Accepts any ONE:</strong></p><ol>${(o.returnOptions?.length?o.returnOptions:[{start:o.wantStart,end:o.wantEnd}]).map(w=>`<li>${span(w.start,w.end)}</li>`).join('')}</ol>`}${actions}</article>`;};document.getElementById('market-list').innerHTML=list.map(card).join('')||'<p>No offers in this view.</p>';if(ME.role==='manager')document.getElementById('market-manager-list').innerHTML=offers.filter(o=>o.status==='Matched'&&String(o._id)<String(o.partner)).map(card).join('')||'<p>No matches waiting for approval.</p>';}
const oldLoad=loadMarket;loadMarket=async function(){await oldLoad();try{data=await api('/market?history=true');const root=document.getElementById('shift-market');if(root&&!root.querySelector('.wf-tabs')){root.querySelector('h3').textContent='Swap';const p=root.querySelector('p');p.textContent='Propose a swap: offer a whole shift or selected hours, and add the times you can work in return (up to 7 alternatives). The system does the exchange math - it matches equal hours with a colleague, and once you both confirm, your offered hours move to their schedule and their hours move to yours automatically.';const tabs=document.createElement('div');tabs.className='wf-tabs';tabs.setAttribute('role','tablist');for(const [id,label] of [['mine','My requests'],['available','Available offers'],['waiting','Waiting for confirmation']]){const b=document.createElement('button');b.className='btn';b.textContent=label;b.dataset.tab=id;b.onclick=()=>{tab=id;renderCards();refreshTabs();};tabs.appendChild(b);}root.querySelector('#market-list').before(tabs);}renderCards();refreshTabs();}catch(e){toast('error',e.message);}};
function refreshTabs(){const auto=!!(data&&data.policy&&!data.policy.managerApproval);document.querySelectorAll('.wf-tabs button').forEach(b=>{if(b.dataset.tab==='waiting')b.textContent='Waiting for confirmation';b.setAttribute('aria-selected',String(b.dataset.tab===tab));});}
const oldReload=realReload;realReload=async function(){await oldReload();try{const d=await api('/notifications');window.WF_NOTIFICATIONS=d.notifications;NOTIFS=NOTIFS.map(n=>({...n,offer:d.notifications.find(x=>x._id===n.id)?.relatedOffer,type:d.notifications.find(x=>x._id===n.id)?.type}));rNotifs();}catch{}};
const oldRead=readN;readN=function(id,el){const n=NOTIFS.find(x=>x.id===id);oldRead(id,el);if(n?.offer){tab=(n.type==='market_approved'||n.type==='market_declined')?'mine':(n.type==='market_matched'||n.type==='market_confirm_pending')?'waiting':'available';go('swaps');loadMarket().then(()=>document.getElementById('offer-'+n.offer)?.scrollIntoView({behavior:'smooth',block:'center'}));}else if(n?.type==='shift_reminder')go('shifts');};
setupNav();checklist();tidyLabels();if(REAL&&ME)realReload().then(async()=>{const id=new URLSearchParams(location.search).get('offer');if(id&&/^[a-f0-9]{24}$/.test(id)){tab='mine';go('swaps');await loadMarket();if(!document.getElementById('offer-'+id)){tab='waiting';renderCards();refreshTabs();}if(!document.getElementById('offer-'+id)){tab='available';renderCards();refreshTabs();}document.getElementById('offer-'+id)?.scrollIntoView({behavior:'smooth',block:'center'});}});
})();


/* ── Option 3: the balance card. Two big numbers, the split bar, the
   difference, who can cover, and one button that names them. ── */
(function () {
  var cache = null;
  function parse(v) { return v ? Date.parse(v) : NaN; }
  function hrs(a, b) { var x = parse(a), y = parse(b); if (!isFinite(x) || !isFinite(y) || y <= x) return 0; return (y - x) / 3600000; }
  function day(iso) { if (!iso) return ''; var d = new Date(iso); return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }); }
  function hhmm(iso) { if (!iso) return ''; var d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function span(a, b) { return a && b ? hhmm(a) + ' – ' + hhmm(b) : '—'; }
  function initials(n) { return (n || '?').split(/\s+/).slice(0, 2).map(function (w) { return w[0] || ''; }).join('').toUpperCase(); }
  function first(n) { return (n || '').split(/\s+/)[0] || ''; }


  /* A window is a pair of datetimes. A roster entry blocks a window when the two overlap,
     including entries that run past midnight. Off days never block. */
  function winOf(a, b) {
    var s = parse(a), e = parse(b);
    if (!isFinite(s) || !isFinite(e) || e <= s) return null;
    return { s: s, e: e };
  }
  function entryWin(dayISO, startTime, endTime) {
    if (!dayISO) return null;
    var s = new Date(dayISO + 'T' + (startTime || '00:00') + ':00');
    var e = new Date(dayISO + 'T' + (endTime || '00:00') + ':00');
    if (!isFinite(s.getTime()) || !isFinite(e.getTime())) return null;
    if (e <= s) e = new Date(e.getTime() + 86400000);
    return { s: s.getTime(), e: e.getTime() };
  }
  function busy(p, w) {
    if (!w) return false;
    return (p.entries || []).some(function (x) {
      if (!x || x.type === 'Off' || !x.startTime || !x.endTime) return false;
      var ew = entryWin(x.date, x.startTime, x.endTime);
      return !!ew && ew.s < w.e && w.s < ew.e;
    });
  }
  /* Everyone with no shift clashing with the hours being given away and none clashing
     with the return being asked for. Recalculated on every change of either window. */
  function coverList(shiftWin, backWin) {
    if (!cache) return [];
    var meName = (typeof ME !== 'undefined' && ME && ME.name) ? String(ME.name).toLowerCase().trim() : '';
    var meId = (typeof ME !== 'undefined' && ME) ? String(ME.id || ME._id || '') : '';
    return cache.filter(function (p) {
      if (meId && p.linkedUser && String(p.linkedUser) === meId) return false;
      if (meName && String(p.name || '').toLowerCase().trim() === meName) return false;
      return !busy(p, shiftWin) && !busy(p, backWin);
    }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  }


  function render() {
    var form = document.getElementById('market-form');
    if (!form || !form.querySelector('#market-shift')) return;
    var st = document.getElementById('market-start'), en = document.getElementById('market-end');
    var wf = form.querySelector('.wf-option .wf-from'), wu = form.querySelector('.wf-option .wf-until');
    if (!st || !en) return;
    var out = hrs(st.value, en.value);
    var back = (wf && wu) ? hrs(wf.value, wu.value) : 0;
    var diff = back - out;
    var total = out + back;
    var pct = total > 0 ? Math.round(out / total * 100) : 50;


    var card = document.getElementById('v3-balance');
    if (!card) {
      card = document.createElement('div');
      card.id = 'v3-balance';
      card.style.cssText = 'background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:16px;margin:0 0 12px';
      form.insertBefore(card, form.firstChild);
    }
    var diffLine = diff === 0
      ? '<span style="color:#64748b">Equal hours</span>'
      : (diff > 0 ? '<span style="color:#0f766e">+' + diff + ' h for you</span>' : '<span style="color:#b91c1c">' + diff + ' h against you</span>');
    var shiftWin = winOf(st.value, en.value);
    var backWin = (wf && wu) ? winOf(wf.value, wu.value) : null;
    var list = coverList(shiftWin, backWin);
    var cover = list[0] || null;
    var freeLine = 'Free ' + day(st.value) + (wf && wf.value ? ' and ' + day(wf.value) + ' ' + span(wf.value, wu ? wu.value : '') : '');
    card.innerHTML =
      '<div style="display:flex;align-items:flex-end;justify-content:space-between">' +
        '<div style="text-align:center;flex:1">' +
          '<div style="font-size:34px;font-weight:800;color:#b91c1c;line-height:1">' + (out || 0) + '</div>' +
          '<div style="font-size:11px;color:#64748b;margin-top:2px">hours out</div>' +
          '<div style="font-size:12px;font-weight:700;margin-top:6px">' + day(st.value) + '</div>' +
          '<div style="font-size:11px;color:#64748b">' + span(st.value, en.value) + '</div>' +
        '</div>' +
        '<div style="font-size:22px;color:#94a3b8;padding:0 6px 26px">&#8646;</div>' +
        '<div style="text-align:center;flex:1">' +
          '<div style="font-size:34px;font-weight:800;color:#0f766e;line-height:1">' + (back || 0) + '</div>' +
          '<div style="font-size:11px;color:#64748b;margin-top:2px">hours in</div>' +
          '<div style="font-size:12px;font-weight:700;margin-top:6px">' + day(wf ? wf.value : '') + '</div>' +
          '<div style="font-size:11px;color:#64748b">' + (wf && wu ? span(wf.value, wu.value) : 'pick a day') + '</div>' +
        '</div>' +
      '</div>' +
      '<div style="height:6px;border-radius:99px;background:#f1f5f9;margin:14px 0 8px;overflow:hidden;display:flex">' +
        '<div style="width:' + pct + '%;background:#f87171"></div><div style="width:' + (100 - pct) + '%;background:#2dd4bf"></div>' +
      '</div>' +
      '<div style="text-align:center;font-size:13px;font-weight:700">' + diffLine + '</div>' +
      (list.length ? '<div style="margin-top:12px;display:flex;flex-direction:column;gap:6px">' +
        list.slice(0, 4).map(function (p) {
          return '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:9px 12px;display:flex;align-items:center;gap:10px">' +
            '<span style="width:28px;height:28px;border-radius:50%;background:#0f766e;color:#fff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700">' + initials(p.name) + '</span>' +
            '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + p.name + ' can cover</div>' +
            '<div style="font-size:11px;color:#64748b">' + freeLine + '</div></div></div>';
        }).join('') +
        (list.length > 4 ? '<div style="font-size:11px;color:#64748b;text-align:center">+' + (list.length - 4) + ' more free for both</div>' : '') +
        '</div>' : (rosterFailed ? '<div style="margin-top:12px;font-size:12px;color:#b91c1c">The team list could not be loaded, so we cannot say who is free.</div><button type="button" id="v3-retry" style="width:100%;margin-top:8px;background:#fff;border:1px solid #0f766e;color:#0f766e;border-radius:14px;padding:12px;font-size:14px;font-weight:700">Try again</button>' : '<div style="margin-top:12px;font-size:12px;color:#b91c1c">Nobody is free for both the shift and the return you picked.</div>')) +
      '<button type="button" id="v3-send" style="width:100%;margin-top:14px;background:#0f766e;color:#fff;border:0;border-radius:14px;padding:15px;font-size:15px;font-weight:700">' +
        (cover ? 'Ask ' + first(cover.name) : 'Send request') + '</button>';


    card.querySelector('#v3-send').onclick = function () { if (typeof postMarket === 'function') postMarket(); };
    var retryBtn = card.querySelector('#v3-retry');
    if (retryBtn) retryBtn.onclick = function () { retryBtn.disabled = true; retryBtn.textContent = 'Loading…'; loadRoster(true).then(function () { render(); }); };
    /* the old text-only lines are not part of this screen */
    ['v2-eq', 'market-duration', 'market-current-hours'].forEach(function (id) {
      var el = document.getElementById(id); if (el) el.style.display = 'none';
    });
    form.querySelectorAll('button.btn.bp').forEach(function (b) {
      if (/^(Send|Agree and publish)/i.test((b.textContent || '').trim())) b.style.display = 'none';
    });
  }


  var rosterFailed = false;
  function loadRoster(force) {
    if (cache && !force) return Promise.resolve(cache);
    rosterFailed = false;
    var attempt = function () {
      return api('/team-roster').then(function (d) { cache = d.people || []; rosterFailed = false; return cache; });
    };
    /* First open can lose the race with the session refresh; try once more
       before saying the team list could not be loaded. */
    return attempt().catch(function () {
      return new Promise(function (r) { setTimeout(r, 800); })
        .then(attempt)
        .catch(function () { cache = null; rosterFailed = true; return null; });
    });
  }


  function hook() {
    var form = document.getElementById('market-form');
    if (!form || form.dataset.balanced) return;
    form.dataset.balanced = '1';
    loadRoster().then(render);
    ['input', 'change'].forEach(function (ev) {
      form.addEventListener(ev, function () { setTimeout(render, 30); });
    });
  }


  var tries = 0;
  var t = setInterval(function () {
    tries++; hook(); if (tries > 40) clearInterval(t);
  }, 500);
})();


/* 14 Dec: Switch User left stale session keys behind, so the next sign-in hit "Not authorised"
   until a reload. Clear every session key on the way out. */
(function () {
  function hardSwitch() {
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('zz_') === 0) localStorage.removeItem(k); }); } catch (e) {}
    try { sessionStorage.clear(); } catch (e) {}
    location.reload();
  }
  function install() {
    if (typeof window.logout === 'function' && !window.logout.__hardSwitch) {
      window.logout = function () { hardSwitch(); };
      window.logout.__hardSwitch = true;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  setTimeout(install, 700); setTimeout(install, 2200);
})();
/* 14 Dec: the session token is stored under nc_token (the zz_ keys are leftovers from older builds).
   Clear both on Switch User so the next person never inherits the previous session. */
(function () {
  function hardSwitch2() {
    try { Object.keys(localStorage).forEach(function (k) { if (k === 'nc_token' || k.indexOf('zz_') === 0) localStorage.removeItem(k); }); } catch (e) {}
    try { sessionStorage.clear(); } catch (e) {}
    location.reload();
  }
  function install2() {
    window.logout = function () { hardSwitch2(); };
    window.logout.__hardSwitch = true;
    window.logout.__hardSwitch2 = true;
  }
  install2();
  setTimeout(install2, 700);
  setTimeout(install2, 2400);
})();
