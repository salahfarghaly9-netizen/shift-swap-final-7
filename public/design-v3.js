/* design-v3.js — the approved layout: bottom tab bar, My week strip, exchange-first approvals.
   Off unless ?v3=1 or localStorage design_v3=1, so it can be looked at before it becomes the default. */
(() => {
if (window.__V3_LOADED) return; window.__V3_LOADED = true;

const ON = () => location.search.indexOf('v3=0') === -1;
const P = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + P(d.getMonth() + 1) + '-' + P(d.getDate());
const DAYS = ['SUN','MON','TUE','WED','THU','FRI','SAT'];
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const ICON = {
  cal:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 11h18"/>',
  team:'<path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20"/><circle cx="9.5" cy="7.5" r="3.5"/><path d="M17 11a3 3 0 1 0 0-6"/><path d="M21 20v-1.5a3.5 3.5 0 0 0-2.5-3.35"/>',
  swap:'<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>',
  more:'<path d="M4 7h16M4 12h16M4 17h16"/>'
};
const svg = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICON[k] || ICON.more) + '</svg>';

let SEL = null;

function weekDays(){
  const base = (typeof WEEK === 'string' && WEEK) ? new Date(WEEK + 'T00:00:00') : (() => {
    const n = new Date(); const d = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    d.setDate(d.getDate() - d.getDay()); return d;
  })();
  return Array.from({length:7}, (_, i) => { const d = new Date(base.getTime()); d.setDate(d.getDate() + i); return d; });
}
function byDay(){
  const map = {};
  (typeof MY_SH !== 'undefined' && Array.isArray(MY_SH) ? MY_SH : []).forEach(s => {
    const k = iso(new Date(s.date)); (map[k] = map[k] || []).push(s);
  });
  return map;
}
const isLeave = s => ['AnnualLeave','SickLeave','Training'].includes(s.t);
const leaveCls = s => s.t === 'AnnualLeave' ? 'leave' : s.t === 'SickLeave' ? 'sick' : 'neutral';
const cls = s => !s ? 'off' : isLeave(s) ? leaveCls(s) : (s.workMode === 'Office' ? 'office' : 'home');
const hoursOf = s => {
  const [sh, sm] = String(s.s).split(':').map(Number), [eh, em] = String(s.e).split(':').map(Number);
  let m = (eh * 60 + em) - (sh * 60 + sm); if (m <= 0) m += 1440; return Math.round(m / 60 * 10) / 10;
};
const typeName = s => isLeave(s) ? (s.t === 'AnnualLeave' ? 'Annual leave' : s.t === 'SickLeave' ? 'Sick leave' : 'Training') : (s.t || 'Shift');

function renderMyWeek(){
  const host = document.getElementById('v3-week'); if (!host) return;
  const map = byDay(), days = weekDays();
  const total = Object.values(map).reduce((n, a) => n + a.length, 0);
  /* Worked time only, the same rule as the dashboard tiles and the overtime figure:
     a leave day is not worked hours and must not inflate this header. */
  const LEAVE_T = ['AnnualLeave', 'SickLeave', 'Training'];
  const worked = Object.values(map).reduce((n, a) => n + a.filter(s => LEAVE_T.indexOf(s.t) < 0).length, 0);
  const leaveDays = Object.values(map).reduce((n, a) => n + a.filter(s => LEAVE_T.indexOf(s.t) > -1).length, 0);
  const hours = Object.values(map).reduce((n, a) => n + a.filter(s => LEAVE_T.indexOf(s.t) < 0).reduce((m, s) => m + hoursOf(s), 0), 0);
  if (!SEL) {
    const t = iso(new Date());
    SEL = (map[t] && map[t].length) ? t : (days.map(iso).find(k => map[k] && map[k].length) || t);
  }
  const strip = days.map(d => {
    const k = iso(d), list = map[k] || [];
    const c = list.length ? cls(list[0]) : 'off';
    return '<button class="v3-day-btn ' + c + (k === SEL ? ' on' : '') + '" data-day="' + k + '">' +
      '<span class="d">' + DAYS[d.getDay()] + '</span><span class="n">' + d.getDate() + '</span><span class="bar"></span></button>';
  }).join('');

  const sel = map[SEL] || [];
  const selDate = new Date(SEL + 'T00:00:00');
  let hero;
  if (sel.length) {
    const s = sel[0];
    const canOffer = s.st === 'Confirmed' && !isLeave(s);
    const leave = isLeave(s);
    const pillCls = leave ? (s.t === 'AnnualLeave' ? 'amber' : s.t === 'SickLeave' ? 'sick' : 'neutral') : (s.workMode === 'Office' ? 'office' : '');
    const pillTxt = leave ? typeName(s) : (s.workMode === 'Office' ? 'Office' : s.workMode === 'Home' ? 'Home' : 'Location not set');
    const heroCls = leave ? leaveCls(s) : (s.workMode === 'Office' ? 'office' : '');
    hero = '<div class="v3-hero-card ' + heroCls + '"><div class="hd"><span class="date">' + DAYS[selDate.getDay()].charAt(0) + DAYS[selDate.getDay()].slice(1).toLowerCase() + ' ' + selDate.getDate() + ' ' + MONTHS[selDate.getMonth()] + '</span>' +
      '<span class="v3-pill ' + pillCls + '">' + pillTxt + '</span></div>' +
      '<div class="v3-big">' + s.s + '<span class="arrow">\u2192</span>' + s.e + '</div>' +
      '<div class="v3-chips"><span class="v3-chip">' + hoursOf(s) + ' h</span><span class="v3-chip">' + typeName(s) + '</span>' + (s.dep ? '<span class="v3-chip">' + s.dep + '</span>' : '') + '</div>' +
      (leave ? '<div class="v3-chips" style="margin:0"><span class="v3-chip">Not swappable</span></div>' :
      '<div class="v3-actions">' +
        '<button class="v3-btn primary" ' + (canOffer ? '' : 'disabled') + ' data-offer="' + s.id + '">Offer whole shift</button>' +
        '<button class="v3-btn" ' + (canOffer ? '' : 'disabled') + ' data-offer="' + s.id + '">Give hours</button>' +
      '</div>') + '</div>';
  } else {
    hero = '<div class="v3-hero-card"><div class="hd"><span class="date">' + DAYS[selDate.getDay()].charAt(0) + DAYS[selDate.getDay()].slice(1).toLowerCase() + ' ' + selDate.getDate() + ' ' + MONTHS[selDate.getMonth()] + '</span><span class="v3-pill grey">Day off</span></div>' +
      '<div class="v3-big" style="font-size:24px">Day off</div><div class="v3-chips"><span class="v3-chip">Open to swap</span></div></div>';
  }

  const rest = days.filter(d => iso(d) !== SEL).map(d => {
    const k = iso(d), list = map[k] || [];
    const s = list[0];
    const time = s ? (isLeave(s) ? typeName(s) : s.s + ' \u2013 ' + s.e) : 'Day off';
    const sub = s ? (isLeave(s) ? 'Not swappable' : (s.workMode === 'Office' ? 'Office' : s.workMode === 'Home' ? 'Home' : 'Location not set')) : 'Open to swap';
    return '<div class="v3-row' + (s ? '' : ' off') + '"><div class="d"><b>' + d.getDate() + '</b><span>' + DAYS[d.getDay()] + '</span></div>' +
      '<div class="m"><b>' + time + '</b><div class="t">' + sub + '</div></div>' +
      '<div class="h">' + (s && !isLeave(s) ? hoursOf(s) + ' h' : '') + '</div></div>';
  }).join('');

  host.innerHTML =
    '<div class="v3-week-head"><div><h1>My week</h1><div class="v3-sub">\u0623\u0633\u0628\u0648\u0639\u064a \u00b7 ' + worked + ' shift' + (worked === 1 ? '' : 's') + ' \u00b7 ' + hours + ' h' + (leaveDays ? ' \u00b7 ' + leaveDays + ' on leave' : '') + '</div></div></div>' +
    '<div class="v3-strip">' + strip + '</div>' +
    '<div class="v3-legend"><span><i style="background:var(--v3-blue)"></i>Office</span><span><i style="background:var(--v3-teal)"></i>Home</span><span><i style="background:var(--v3-grey)"></i>Off</span><span><i style="background:var(--v3-annual)"></i>Annual</span><span><i style="background:var(--v3-sick)"></i>Sick</span></div>' +
    hero +
    '<div class="v3-sec"><h4>Rest of the week</h4><a href="#" data-goswap="1">Swap board \u2192</a></div>' +
    '<div class="v3-rows">' + rest + '</div>';

  host.querySelectorAll('.v3-day-btn').forEach(b => b.onclick = () => { SEL = b.dataset.day; renderMyWeek(); });
  host.querySelectorAll('[data-offer]').forEach(b => b.onclick = () => { if (typeof offerShift === 'function') offerShift(b.dataset.offer); });
  const gs = host.querySelector('[data-goswap]'); if (gs) gs.onclick = e => { e.preventDefault(); if (typeof go === 'function') go('swaps'); };
}

function renderApprovals(){
  if (typeof ME === 'undefined' || ME.role !== 'manager') return;
  const host = document.getElementById('ap-list'); if (!host) return;
  const list = (typeof SWAPS !== 'undefined' ? SWAPS : []).filter(s => s.status === (typeof ATAB !== 'undefined' ? ATAB : 'Accepted'));
  if (!list.length) { host.innerHTML = '<div class="empty"><div class="ei">\u2713</div><p>Nothing waiting</p></div>'; return; }
  host.innerHTML = list.map(sw => {
    const inShift = sw.raw && sw.raw.acceptorShift;
    const inTxt = inShift ? (new Date(inShift.date).toLocaleDateString('en-GB', {day:'numeric', month:'short'}) + ' ' + inShift.startTime + ' \u2013 ' + inShift.endTime) : 'Not chosen yet';
    const outTxt = new Date(sw.date).toLocaleDateString('en-GB', {day:'numeric', month:'short'}) + ' ' + sw.s + ' \u2013 ' + sw.e;
    const hOut = hoursOf({s: sw.s, e: sw.e, t: sw.t});
    const hIn = inShift ? hoursOf({s: inShift.startTime, e: inShift.endTime, t: inShift.type}) : null;
    const equal = hIn !== null && Math.abs(hIn - hOut) < 0.01;
    return '<div class="v3-ap"><div class="top">' +
      '<div class="avc" style="width:38px;height:38px;background:' + sw.req.col + '22;color:' + sw.req.col + ';font-size:12px">' + sw.req.ini + '</div>' +
      '<div class="who"><b>' + sw.req.name + '</b><span>' + (sw.acc ? 'with ' + sw.acc.name : sw.dep) + '</span></div>' +
      '<div class="ago">' + (sw.urg || '') + '</div></div>' +
      '<div class="v3-legs">' +
        '<div class="v3-leg out"><span class="lbl">OUT</span><span class="dt"><b>' + outTxt + '</b></span><span class="hr">' + hOut + ' h</span></div>' +
        '<div class="v3-leg in"><span class="lbl">IN</span><span class="dt"><b>' + inTxt + '</b></span><span class="hr">' + (hIn !== null ? hIn + ' h' : '') + '</span></div>' +
      '</div>' +
      '<div class="foot"><span class="v3-pill ' + (equal ? '' : 'amber') + '">' + (equal ? '\u2713 Equal hours' : 'Check hours') + '</span><span class="sp"></span>' +
        '<button class="v3-btn" data-rej="' + sw.id + '">Decline</button>' +
        '<button class="v3-btn primary" data-ok="' + sw.id + '">Approve</button></div></div>';
  }).join('');
  host.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => { if (typeof mAppr === 'function') mAppr(b.dataset.ok); });
  host.querySelectorAll('[data-rej]').forEach(b => b.onclick = () => { if (typeof mRej === 'function') mRej(b.dataset.rej); });
}


/* ---- Swap: cards lead with the exchange ---- */
let SWTAB = 'market';
const fmtD = ts => new Date(ts).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
/* Swap times are stored as the wall clock the person picked, so they are shown in UTC, not shifted to the browser's timezone. */
const fmtT = ts => { const d=new Date(ts); return P(d.getUTCHours())+':'+P(d.getUTCMinutes()); };
const hrsOf = (a,b) => Math.round(((b-a)/3600000)*10)/10;

function swapCard(o, d){
  const mine = String(o.owner && o.owner._id) === ME.id;
  const partner = (d.offers||[]).find(x => String(x._id) === String(o.partner));
  const auto = !(d.policy && d.policy.managerApproval);
  const conf = (o.confirmations||[]).some(x => String(x) === String(ME.id));
  const pConf = partner ? (partner.confirmations||[]).some(x => String(x) === String(partner.owner && partner.owner._id)) : false;
  const h = hrsOf(o.start, o.end);
  const inH = partner ? hrsOf(partner.start, partner.end) : 0;
  const gap = partner ? Math.round((inH - h) * 10) / 10 : 0;
  /* Unequal hours are allowed, so the difference is spelled out on the card. */
  const diffLine = partner ? '<div style="margin-top:8px;font-size:13px;font-weight:700;color:' + (gap > 0 ? '#0f766e' : gap < 0 ? '#b91c1c' : '#64748b') + '">' + (gap === 0 ? 'Equal hours' : (gap > 0 ? '+' + gap + ' h for you' : gap + ' h against you')) + ' <span style="font-weight:400;color:#64748b">(' + h + ' h out / ' + inH + ' h in)</span></div>' : '';
  const whole = !(o.shift && o.shift.partial);
  let tag = o.status === 'Open' ? 'Available' : o.status === 'Matched' ? (auto ? (mine ? (conf ? 'You confirmed' : 'Waiting for you') : 'Both sides confirming') : 'Waiting for manager') : o.status;
  const opts = (o.returnOptions && o.returnOptions.length ? o.returnOptions : [{start:o.wantStart,end:o.wantEnd}]);
  const shown = opts.slice(0,2);
  const more = opts.length - shown.length;
  let actions = '';
  if (mine && o.status === 'Matched' && auto && !conf) actions = '<button class="v3-btn primary" data-confirm="'+o._id+'">Confirm exchange</button><button class="v3-btn" data-decline="'+o._id+'">Decline</button>';
  else if (mine && ['Open','Matched'].includes(o.status)) actions = '<button class="v3-btn" data-withdraw="'+o._id+'">Withdraw offer</button>';
  else if (!mine && o.status === 'Open') actions = '<button class="v3-btn primary" data-match="1">Offer a matching swap</button>';
  let mgr = '';
  if (ME.role === 'manager') mgr = '<button class="v3-btn" style="flex:0 0 auto;padding:9px 14px" data-remove="'+o._id+'">Remove</button>';
  return '<div class="v3-sw-card">' +
    '<div class="v3-sw-top"><span class="v3-dot '+(o.status==='Matched'?'wait':'')+'"></span><span class="v3-sw-tag">'+tag+'</span>' +
      '<span class="v3-sw-kind">'+(whole?'Whole shift':'Part of shift')+'</span></div>' +
    '<div class="v3-sw-date">'+fmtD(o.start)+'</div>' +
    '<div class="v3-sw-main"><span class="v3-sw-time">'+fmtT(o.start)+' – '+fmtT(o.end)+'</span><span class="v3-sw-h">'+h+'<i>h</i></span></div>' +
    '<div class="v3-sw-owner">'+esc(o.owner && o.owner.name || 'Employee')+' · '+esc(o.department||'')+'</div>' +
    (partner ? '<div class="v3-sw-rows"><div class="v3-sw-row"><span class="lbl in">IN</span><span>'+fmtD(partner.start)+' '+fmtT(partner.start)+' – '+fmtT(partner.end)+'</span><span>'+hrsOf(partner.start,partner.end)+' h</span></div></div>' + diffLine
             : '<div class="v3-sw-lbl">Will take any one of</div>' +
               '<div class="v3-sw-rows">'+shown.map(w=>'<div class="v3-sw-row"><span>'+fmtD(w.start)+' '+fmtT(w.start)+' – '+fmtT(w.end)+'</span></div>').join('')+'</div>' +
               (more>0 ? '<details class="v3-sw-more"><summary>+ '+more+' more time'+(more===1?'':'s')+'</summary>'+opts.slice(2).map(w=>'<div class="v3-sw-row"><span>'+fmtD(w.start)+' '+fmtT(w.start)+' – '+fmtT(w.end)+'</span></div>').join('')+'</details>' : '')) +
    '<div class="v3-sw-actions">' + actions + mgr + '</div></div>';
}

async function renderSwap(){
  if (typeof REAL === 'undefined' || !REAL || typeof ME === 'undefined' || !ME) return;
  const page = document.getElementById('pg-swaps'); if (!page) return;
  let host = document.getElementById('v3-swap');
  if (!host) { host = document.createElement('div'); host.id = 'v3-swap'; page.insertBefore(host, page.firstChild); }
  let d; try { d = await api('/market?history=true'); } catch (e) { return; }
  const offers = d.offers || [];
  const mine = o => String(o.owner && o.owner._id) === ME.id;
  const counts = {
    market: offers.filter(o => o.status === 'Open' && !mine(o)).length,
    mine: offers.filter(o => mine(o) && ['Open','Matched'].includes(o.status)).length,
    waiting: offers.filter(o => o.status === 'Matched').length
  };
  const list = offers.filter(o => SWTAB === 'mine' ? (mine(o) && ['Open','Matched'].includes(o.status)) : SWTAB === 'waiting' ? o.status === 'Matched' : (o.status === 'Open' && !mine(o)));
  const seg = [['market','Market'],['mine','Mine'],['waiting','Waiting']].map(([k,l]) =>
    '<button class="v3-seg'+(SWTAB===k?' on':'')+'" data-seg="'+k+'">'+l+' <span>'+counts[k]+'</span></button>').join('');
  host.innerHTML = '<div class="v3-sw-head"><div><h1>Swap</h1><div class="v3-sub">\u0627\u0644\u062a\u0628\u062f\u064a\u0644 \u00b7 Any hours, the difference is shown</div></div>' +
    '<button class="v3-refresh" data-refresh="1" aria-label="Refresh market">\u21bb</button></div>' +
    '<div class="v3-segs">'+seg+'</div>' +
    '<div class="v3-note">Both sides confirm. Rest rules checked. <a href="#" data-how="1">How it works</a></div>' +
    (list.length ? list.map(o => swapCard(o, d)).join('') : '<div class="v3-rows"><div class="v3-row"><div class="m"><b>Nothing here yet</b><div class="t">'+(SWTAB==='market'?'No open offers from your team.':'No offers of your own.')+'</div></div></div></div>') +
    '<button class="v3-offer" data-offer-new="1">+ Offer a shift or hours</button>';

  host.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { SWTAB = b.dataset.seg; renderSwap(); });
  const rf = host.querySelector('[data-refresh]'); if (rf) rf.onclick = () => renderSwap();
  const how = host.querySelector('[data-how]'); if (how) how.onclick = e => { e.preventDefault(); if (typeof marketForm === 'function') marketForm(); };
  const on = host.querySelector('[data-offer-new]'); if (on) on.onclick = () => { if (typeof marketForm === 'function') marketForm(); };
  host.querySelectorAll('[data-match]').forEach(b => b.onclick = () => { if (typeof marketForm === 'function') marketForm(); });
  host.querySelectorAll('[data-confirm]').forEach(b => b.onclick = async () => {
    const o = offers.find(x => String(x._id) === String(b.dataset.confirm));
    const p = o ? offers.find(x => String(x._id) === String(o.partner)) : null;
    const outH = o ? hrsOf(o.start, o.end) : 0;
    const inH2 = p ? hrsOf(p.start, p.end) : 0;
    const gap2 = Math.round((inH2 - outH) * 10) / 10;
    const line = gap2 === 0 ? 'Equal hours: you give ' + outH + ' h and receive ' + inH2 + ' h.'
      : 'You give ' + outH + ' h and receive ' + inH2 + ' h, so this is ' + (gap2 > 0 ? '+' + gap2 : gap2) + ' h ' + (gap2 > 0 ? 'for you' : 'against you') + '.';
    if (!confirm(line + ' Confirm this exchange? It completes once the other side confirms too.')) return;
    try { await api('/market/'+b.dataset.confirm+'/confirm',{method:'POST',body:JSON.stringify({ackHours:true})}); }
    catch (e) { if (typeof toast === 'function') toast('error', e.message); return; }
    if (typeof realReload==='function') await realReload(); renderSwap();
  });
  host.querySelectorAll('[data-decline]').forEach(b => b.onclick = async () => { await api('/market/'+b.dataset.decline+'/decline',{method:'POST'}); renderSwap(); });
  host.querySelectorAll('[data-withdraw]').forEach(b => b.onclick = async () => { await api('/market/'+b.dataset.withdraw+'/withdraw',{method:'POST'}); renderSwap(); });
  host.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { if (typeof cancelMarket === 'function') cancelMarket(b.dataset.remove); });
}

function drawerMirror(){
  if (document.getElementById('v3-sbquick')) return;
  const nav = document.querySelector('#sb .nav');
  if (!nav) return;
  const box = document.createElement('div');
  box.id = 'v3-sbquick';
  box.innerHTML = '<span class="nl">Menu</span>' + [
    ['shifts','My week','\u{1F4C5}'], ['teamroster','Team','\u{1F465}'], ['swaps','Swap','\u21C4'], ['approvals','Approvals','\u2713']
  ].map(function(x){ return '<button class="ni" data-p="'+x[0]+'"><span class="nic">'+x[2]+'</span> '+x[1]+'</button>'; }).join('');
  nav.insertBefore(box, nav.firstChild);
  box.querySelectorAll('button[data-p]').forEach(function(b){ b.onclick = function(){ if (typeof go === 'function') go(b.dataset.p); }; });
}
function tabs(){
  drawerMirror();
  if (document.getElementById('v3-tabs')) return;
  const nav = document.createElement('nav');
  nav.className = 'v3-tabs'; nav.id = 'v3-tabs';
  nav.innerHTML = [
    ['shifts','My week','cal'], ['teamroster','Team','team'], ['swaps','Swap','swap'], ['approvals','Approvals','check'], ['more','More','more']
  ].map(([p, label, ic]) => '<button class="v3-tab" data-go="' + p + '">' + svg(ic) + '<span>' + label + '</span></button>').join('');
  document.body.appendChild(nav);
  nav.querySelectorAll('.v3-tab').forEach(b => b.onclick = () => {
    if (b.dataset.go === 'more') { const sb = document.getElementById('sb'); if (sb) sb.classList.add('open'); return; }
    if (typeof go === 'function') go(b.dataset.go);
    mark();
  });
}
function mark(){
  const cur = (document.querySelector('.pg.on') || {}).id || '';
  document.querySelectorAll('#v3-tabs .v3-tab').forEach(b => {
    const map = {shifts:'pg-shifts', teamroster:'pg-teamroster', swaps:'pg-swaps', approvals:'pg-approvals'};
    b.classList.toggle('on', map[b.dataset.go] === cur);
  });
  const ap = document.querySelector('#v3-tabs [data-go="approvals"]');
  if (ap && typeof SWAPS !== 'undefined') {
    const n = SWAPS.filter(s => s.status === 'Accepted').length;
    let bd = ap.querySelector('.v3-badge');
    if (n > 0) { if (!bd) { bd = document.createElement('span'); bd.className = 'v3-badge'; ap.appendChild(bd); } bd.textContent = n; }
    else if (bd) bd.remove();
  }
}

function install(){
  if (!ON()) return;
  document.body.classList.add('v3');
  const appVisible = () => { const ls = document.getElementById('ls'); const a = document.getElementById('app'); return !!a && a.style.display !== 'none' && (!ls || ls.style.display === 'none'); };
  orderNav();
  const syncTabs = () => {
    if (appVisible()) { if (!document.getElementById('v3-tabs')) tabs(); }
    else { const t = document.getElementById('v3-tabs'); if (t) t.remove(); }
  };
  syncTabs();
  const shifts = document.getElementById('pg-shifts');
  if (shifts && !document.getElementById('v3-week')) {
    const box = document.createElement('div'); box.id = 'v3-week';
    shifts.insertBefore(box, shifts.firstChild);
  }
  const baseSh = window.renderShifts; // keep the legacy table underneath but hidden on phones
  const wrap = fn => function () { const r = fn.apply(this, arguments); try { renderMyWeek(); renderApprovals(); mark(); } catch (e) {} return r; };
  if (typeof renderAll === 'function') { const b = renderAll; window.renderAll = wrap(b); }
  const bAppr = window.rAppr; if (bAppr) window.rAppr = wrap(bAppr);
  const fixTitle = () => {
    const cur = (document.querySelector('.pg.on') || {}).id;
    const pt = document.getElementById('pgt');
    if (pt && cur === 'pg-shifts' && pt.textContent.trim() === 'My schedule') pt.textContent = 'My week';
  };
  setInterval(() => {
    fixTitle();
    syncTabs();
    orderNav();
    const curPg = (document.querySelector('.pg.on') || {}).id;
    if (curPg === 'pg-bday') { const pg = document.getElementById('pg-bday'); if (pg && !pg.querySelector('#v3-bd')) renderBirthdays(); }
    if (curPg === 'pg-dash') { const dc = document.getElementById('v3-dash-chips'); if (!dc) renderDashChips(); }
    const onSwap = (document.querySelector('.pg.on') || {}).id === 'pg-swaps';
    const host = document.getElementById('v3-swap');
    if (onSwap && (!host || !host.childNodes.length)) renderSwap();
  }, 1500);
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.ni, .v3-tab');
    if (b && /swap/i.test(b.textContent || '')) setTimeout(renderSwap, 400);
  });
  try { renderMyWeek(); renderApprovals(); mark(); fixTitle(); } catch (e) {}
  document.addEventListener('click', () => setTimeout(mark, 60));
  try { ensureCredits(); setInterval(ensureCredits, 1500); } catch (e) {}
  try { window.getBdayPage = renderBirthdays; } catch (e) {}
  bdLoadMine().then(birthdayGreeting).catch(() => {});
  setTimeout(() => { try { orderNav(); bdLoadMine().then(birthdayGreeting); } catch (e) {} }, 2500);
}

/* Credit line: Salah asked for it in every part of the system. */
const CREDIT = 'Designed and developed by Salah Farghaly';
function creditStyle(el, extra) {
  el.className = 'systo-credit';
  el.style.cssText = 'font-size:11px;letter-spacing:.2px;color:#66756F;text-align:center;padding:16px 8px 10px;line-height:1.5;' + (extra || '');
}
function ensureCredits() {
  const lc = document.querySelector('#ls .lc');
  if (lc && !lc.querySelector('.systo-credit')) {
    const d = document.createElement('div'); d.textContent = CREDIT;
    creditStyle(d, 'margin-top:14px;border-top:1px solid #E3E7E2;padding-top:10px;padding-left:0;padding-right:0;white-space:nowrap;');
    lc.appendChild(d);
  }
  const lf = document.querySelector('#ls .lf');
  if (lf && lf.dataset.credit !== '1') {
    lf.dataset.credit = '1';
    lf.innerHTML = '<span style="white-space:nowrap">Designed and developed by <strong>Salah Farghaly</strong></span><br>salahfarghaly9@gmail.com<br>\u00a9 2026 Nextcare Medical Care';
  }
  const sbf = document.querySelector('.sbf');
  if (sbf && sbf.dataset.credit !== '1') {
    sbf.dataset.credit = '1';
    sbf.innerHTML = '<strong>Systo</strong>Nextcare Medical Care<br><span style="display:inline-block;margin-top:4px;opacity:.8">Designed and developed by <a href="mailto:salahfarghaly9@gmail.com">Salah Farghaly</a></span>';
  }
  document.querySelectorAll('[id^="pg-"]').forEach(p => {
    let d = p.querySelector(':scope > .systo-credit');
    if (!d) {
      d = document.createElement('div'); d.textContent = CREDIT;
      creditStyle(d, 'margin-top:10px;border-top:1px solid #EDEFEA;padding-bottom:22px;');
    }
    /* Order at the end of a page: cards first, the overtime card, then the credit line.
       Re-appended only when the order is actually wrong, so nothing moves needlessly. */
    const tail = [];
    const q = p.querySelector('#dash-quote-widget-emp');
    if (q) { const qc = q.closest('.card'); if (qc && qc.parentElement === p) tail.push(qc); }
    const ot = p.querySelector(':scope > .scheduled-overtime');
    if (ot) tail.push(ot);
    tail.push(d);
    const kids = p.children, off = kids.length - tail.length;
    let wrong = off < 0;
    for (let i = 0; !wrong && i < tail.length; i++) if (kids[off + i] !== tail[i]) wrong = true;
    if (wrong) tail.forEach(el => p.appendChild(el));
  });
}


/* ---------- Dashboard first in Overview, and real birthdays ---------- */
function orderNav(){
  const ne = document.getElementById('ne'); if (!ne) return;
  const dash = ne.querySelector('.ni[data-p="dash"]'), sh = ne.querySelector('.ni[data-p="shifts"]');
  if (dash && sh && dash !== sh.previousElementSibling) ne.insertBefore(dash, sh);
}

const BD_MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
let BD_TEAM = null, BD_MINE = null;
function bdParse(iso){ if (!iso) return null; const m = Number(iso.slice(5,7)), d = Number(iso.slice(8,10)); return (m && d) ? {m:m, d:d} : null; }
async function bdLoadMine(force){
  if (BD_MINE !== null && !force) return BD_MINE;
  try { const r = await api('/auth/me'); BD_MINE = (r && r.user && r.user.birthday) || ''; } catch (e) { BD_MINE = ''; }
  return BD_MINE;
}
async function bdLoadTeam(force){
  if (BD_TEAM && !force) return BD_TEAM;
  try { const r = await api('/users/birthdays'); BD_TEAM = (r && r.birthdays) || []; } catch (e) { BD_TEAM = []; }
  return BD_TEAM;
}
function bdCard(x, big){
  const ini = String(x.name || '?').split(' ').map(function(w){ return w[0]; }).slice(0,2).join('');
  return '<div style="display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid #E3E7E2;border-radius:14px;background:#fff;margin-bottom:8px">' +
    '<div style="width:36px;height:36px;border-radius:50%;background:#E4F0EC;color:#0B5E4F;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px">' + ini + '</div>' +
    '<div style="flex:1;min-width:0"><div style="font-weight:600;font-size:14px">' + x.name + '</div><div style="font-size:12px;color:#7C8F8A">' + (x.department || '') + '</div></div>' +
    (big ? '<span style="font-size:18px">\uD83C\uDF82</span>' : '<span style="font-size:12px;color:#7C8F8A">' + x.day + ' ' + BD_MONTHS[x.month-1].slice(0,3) + '</span>') + '</div>';
}
async function renderBirthdays(){
  const page = document.getElementById('pg-bday'); if (!page) return;
  const real = !((document.getElementById('dpDemo') || {}).style || {}).display || document.getElementById('dpDemo').style.display === 'none';
  if (!real) {
    page.innerHTML = '<div class="v3-week-head"><div><h1>Birthdays</h1><div class="v3-sub" lang="ar" dir="rtl">\u0623\u0639\u064a\u0627\u062f \u0627\u0644\u0645\u064a\u0644\u0627\u062f</div></div></div>' +
      '<div class="card" style="padding:16px"><div style="font-size:14px;font-weight:600;margin-bottom:6px">Birthdays come from real accounts</div>' +
      '<div style="font-size:13px;color:#4A5F5A">You are in the demo preview, so nobody has a saved birthday here. Sign in with a real account to add yours and to see the team\'s.</div></div>';
    return;
  }
  page.innerHTML = '<div class="v3-week-head"><div><h1>Birthdays</h1><div class="v3-sub" lang="ar" dir="rtl">\u0623\u0639\u064a\u0627\u062f \u0627\u0644\u0645\u064a\u0644\u0627\u062f</div></div></div><div class="card" style="padding:16px;font-size:13px;color:#7C8F8A">Loading…</div>';
  const mine = await bdLoadMine(); const team = await bdLoadTeam(true);
  const now = new Date(), m = now.getMonth() + 1, d = now.getDate();
  const today = team.filter(function(x){ return x.month === m && x.day === d; });
  const month = team.filter(function(x){ return x.month === m; }).sort(function(a,b){ return a.day - b.day; });
  const mineMd = bdParse(mine);
  page.innerHTML =
    '<div class="v3-week-head"><div><h1>Birthdays</h1><div class="v3-sub" lang="ar" dir="rtl">\u0623\u0639\u064a\u0627\u062f \u0627\u0644\u0645\u064a\u0644\u0627\u062f</div></div></div>' +
    '<div class="v3-sec"><h4>Your birthday</h4></div>' +
    '<div class="card" style="padding:14px;margin-bottom:10px">' +
      '<div style="font-size:13px;color:#4A5F5A;margin-bottom:10px">' + (mineMd ? 'Saved: ' + mineMd.d + ' ' + BD_MONTHS[mineMd.m-1] + '. Your colleagues see the day and month only.' : 'Add your date of birth and you will get a greeting on the day.') + '</div>' +
      '<input type="date" id="v3-bd" value="' + (mine || '') + '" style="width:100%;padding:10px 12px;border:1px solid #E3E7E2;border-radius:10px;font:inherit;margin-bottom:10px;box-sizing:border-box">' +
      '<button class="v3-btn primary" id="v3-bd-save" style="width:100%">Save my birthday</button>' +
    '</div>' +
    '<div class="v3-sec"><h4>Today</h4></div>' +
    (today.length ? today.map(function(x){ return bdCard(x, true); }).join('') : '<div style="font-size:13px;color:#7C8F8A;padding:4px 2px 14px">No birthdays today.</div>') +
    '<div class="v3-sec"><h4>' + BD_MONTHS[m-1] + '</h4></div>' +
    (month.length ? month.map(function(x){ return bdCard(x, false); }).join('') : '<div style="font-size:13px;color:#7C8F8A;padding:4px 2px 14px">No birthdays this month yet.</div>') +
    '<div style="font-size:11px;color:#7C8F8A;padding:14px 2px">Only the day and month are shared with the team. The year is never shown.</div>';
  const btn = document.getElementById('v3-bd-save');
  if (btn) btn.onclick = async function(){
    const v = document.getElementById('v3-bd').value;
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      await api('/users/me/birthday', { method:'PATCH', body: JSON.stringify({ birthday: v }) });
      BD_MINE = v; BD_TEAM = null;
      if (typeof toast === 'function') toast('success', 'Birthday saved');
      await renderBirthdays();
    } catch (e) {
      if (typeof toast === 'function') toast('error', /authoris|unauthor|401|token/i.test(e.message || '') ? 'Sign in with a real account to save your birthday.' : (e.message || 'Could not save'));
      btn.disabled = false; btn.textContent = 'Save my birthday';
    }
  };
}
function birthdayGreeting(){
  if (!BD_MINE) return;
  const md = bdParse(BD_MINE); if (!md) return;
  const n = new Date(); if (md.m !== n.getMonth() + 1 || md.d !== n.getDate()) return;
  const key = 'systo_bday_' + n.getFullYear() + '-' + (n.getMonth() + 1) + '-' + n.getDate();
  if (localStorage.getItem(key)) return;
  if (document.getElementById('v3-bday-banner')) return;
  const first = ((typeof ME !== 'undefined' && ME && ME.name) || '').split(' ')[0];
  const b = document.createElement('div'); b.id = 'v3-bday-banner';
  b.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:9999;background:#0B5E4F;color:#fff;border-radius:14px;padding:12px 14px;display:flex;gap:10px;align-items:center;box-shadow:0 8px 24px rgba(11,94,79,.28);font:14px/1.4 system-ui,sans-serif';
  b.innerHTML = '<span style="font-size:20px">\uD83C\uDF82</span><div style="flex:1">Happy birthday' + (first ? ', ' + first : '') + '! It is your birthday today.</div><button style="background:none;border:0;color:#fff;font-size:20px;line-height:1;cursor:pointer" aria-label="Close">\u00d7</button>';
  b.querySelector('button').onclick = function(){ localStorage.setItem(key, '1'); b.remove(); };
  document.body.appendChild(b);
}


/* ---------- Dashboard: real numbers at a glance ---------- */
function showEmployeeQuote(){
  const dashboard = document.getElementById('pg-dash');
  const source = document.getElementById('dash-quote-widget-mgr');
  if (!dashboard || !source || !source.textContent.trim()) return;
  let target = document.getElementById('dash-quote-widget-emp');
  if (!target) {
    const card = source.closest('.card');
    if (!card) return;
    const copy = card.cloneNode(true);
    target = copy.querySelector('#dash-quote-widget-mgr');
    target.id = 'dash-quote-widget-emp';
    dashboard.appendChild(copy);
  }
  if (target.textContent !== source.textContent) target.replaceChildren(...Array.from(source.childNodes, node => node.cloneNode(true)));
}

async function renderDashChips(){
  const pg = document.getElementById('pg-dash'); if (!pg) return;
  let host = document.getElementById('v3-dash-chips');
  if (!host) { host = document.createElement('div'); host.id = 'v3-dash-chips'; pg.insertBefore(host, pg.firstChild.nextSibling || null); }
  const all = (typeof MY_SH !== 'undefined' && Array.isArray(MY_SH)) ? MY_SH : [];
  /* Worked shifts only. A sick or annual day is not worked time, and counting it
     here made this tile disagree with My week and with the overtime figure. */
  const LEAVE = ['AnnualLeave', 'SickLeave', 'Training'];
  const sh = all.filter(function (x) { return x && LEAVE.indexOf(x.t) < 0; });
  const leaveDays = all.length - sh.length;
  let hours = 0;
  sh.forEach(function(x){ if (!x || !x.s || !x.e) return; const a = String(x.s).split(':').map(Number), b = String(x.e).split(':').map(Number); let m = (b[0]*60+b[1]) - (a[0]*60+a[1]); if (m <= 0) m += 1440; hours += m/60; });
  const openSwaps = (typeof SWAPS !== 'undefined' && Array.isArray(SWAPS)) ? SWAPS.filter(function(x){ return x.status === 'Open'; }).length : 0;
  const chip = function(label, value, sub){ return '<div style="flex:1;min-width:0;background:#fff;border:1px solid #E3E7E2;border-radius:14px;padding:12px"><div style="font-size:10.5px;letter-spacing:.4px;text-transform:uppercase;color:#7C8F8A;margin-bottom:6px">' + label + '</div><div style="font-size:20px;font-weight:700;color:#10231F;line-height:1.1">' + value + '</div><div style="font-size:11px;color:#7C8F8A;margin-top:3px">' + sub + '</div></div>'; };
  host.innerHTML = '<div style="display:flex;gap:8px;margin:0 0 12px">' +
    chip('My week', sh.length + (sh.length === 1 ? ' shift' : ' shifts'), Math.round(hours*10)/10 + ' hours' + (leaveDays ? ' \u00b7 ' + leaveDays + ' on leave' : '')) +
    chip('Swap board', String(openSwaps), 'open offers') + '</div>';
}

// The quote is independent of the layout setting. Wait for the shared card to render.
const dailyQuoteSource = document.getElementById('dash-quote-widget-mgr');
if (dailyQuoteSource) {
  const watchQuote = new MutationObserver(showEmployeeQuote);
  watchQuote.observe(dailyQuoteSource, {childList:true, subtree:true, characterData:true});
  showEmployeeQuote();
}

if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(install, 400);
else window.addEventListener('load', () => setTimeout(install, 400));
})();

/* Home screen is the Dashboard. The drawer is left in its original shape. */
(function(){
  try { if (typeof TITLES === 'object' && TITLES) { TITLES.teamroster = 'Team schedule'; } } catch(e){}
  if (typeof window.setMode === 'function') {
    var base = window.setMode;
    window.setMode = function(m){
      base(m);
      try { if (typeof go === 'function') go(m === 'mgr' ? 'mgrdash' : 'dash'); } catch(e){}
    };
  }
})();

/* Idea 10: share my week as an image, ready for WhatsApp. */
(function(){
  function iso(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function weekSunday(){
    if(typeof WEEK!=='undefined'&&WEEK){ var p=String(WEEK).slice(0,10).split('-').map(Number); return new Date(p[0],p[1]-1,p[2]); }
    var d=new Date(); d.setDate(d.getDate()-d.getDay()); return d;
  }
  var DAYN=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  function byDay(){
    var map={}, list=(typeof MY_SH!=='undefined'&&MY_SH)||[];
    list.forEach(function(s){ if(!s||!s.date)return; map[iso(new Date(s.date))]=s; });
    return map;
  }
  function hrs(s){
    if(!s||!s.s||!s.e)return 0;
    var a=String(s.s).split(':').map(Number), b=String(s.e).split(':').map(Number);
    var m=(b[0]*60+b[1])-(a[0]*60+a[1]); if(m<=0)m+=1440; return m/60;
  }
  function isLeave(t){ return /Leave/i.test(String(t||'')); }
  function typeName(t){ var m={AnnualLeave:'Annual leave',SickLeave:'Sick leave',Half:'Half shift',Training:'Training',Morning:'Morning',Afternoon:'Afternoon',Night:'Night'}; return m[String(t||'')]||String(t||''); }
  function tone(s){
    if(!s) return '#9AA5A0';
    if(/Annual/i.test(s.t)) return '#C98A00';
    if(/Sick/i.test(s.t)) return '#B3261E';
    if(/Leave/i.test(s.t)) return '#C2185B';
    if(s.workMode==='Office') return '#2563EB';
    if(s.workMode==='Home') return '#0F9D8F';
    return '#9AA5A0';
  }
  function round(x,rx,ry,w,h,r){ x.beginPath(); x.moveTo(rx+r,ry); x.arcTo(rx+w,ry,rx+w,ry+h,r); x.arcTo(rx+w,ry+h,rx,ry+h,r); x.arcTo(rx,ry+h,rx,ry,r); x.arcTo(rx,ry,rx+w,ry,r); x.closePath(); }
  function build(){
    var map=byDay(), mon=weekSunday(), sun=new Date(mon); sun.setDate(sun.getDate()+6);
    var shifts=0, total=0;
    for(var i=0;i<7;i++){ var d=new Date(mon); d.setDate(d.getDate()+i); var s=map[iso(d)]; if(s){ shifts++; if(!isLeave(s.t)) total+=hrs(s); } }
    var W=1080, H=1420;
    var c=document.createElement('canvas'); c.width=W; c.height=H;
    var x=c.getContext('2d');
    x.fillStyle='#F4F6F4'; x.fillRect(0,0,W,H);
    x.fillStyle='#0F766E'; x.fillRect(0,0,W,10);
    x.fillStyle='#0E1F1C'; x.font='700 34px -apple-system,Segoe UI,Roboto,sans-serif';
    x.fillText('Systo', 64, 96);
    x.fillStyle='#6B7C77'; x.font='400 24px -apple-system,Segoe UI,Roboto,sans-serif';
    x.fillText('Shift swap', 176, 96);
    x.fillStyle='#0E1F1C'; x.font='700 60px -apple-system,Segoe UI,Roboto,sans-serif';
    x.fillText('My week', 64, 176);
    var who=(typeof ME!=='undefined'&&ME&&ME.name)?ME.name:'';
    var dept=(typeof ME!=='undefined'&&ME&&ME.dept)?ME.dept:'';
    x.fillStyle='#6B7C77'; x.font='400 26px -apple-system,Segoe UI,Roboto,sans-serif';
    x.fillText((who?(who+' · '):'')+(dept?dept+' · ':'')+mon.getDate()+' '+MON[mon.getMonth()]+' – '+sun.getDate()+' '+MON[sun.getMonth()]+' '+sun.getFullYear(), 64, 218);
    if(!shifts){
      x.fillStyle='#B45309'; x.font='600 26px -apple-system,Segoe UI,Roboto,sans-serif';
      x.fillText('No schedule linked for this week', 64, 262);
    } else {
      x.fillStyle='#0F766E'; x.font='600 26px -apple-system,Segoe UI,Roboto,sans-serif';
      x.fillText(shifts+' shift'+(shifts===1?'':'s')+' · '+Math.round(total*10)/10+' h', 64, 262);
    }
    var y=306;
    for(var i2=0;i2<7;i2++){
      var d2=new Date(mon); d2.setDate(d2.getDate()+i2);
      var s2=map[iso(d2)];
      x.fillStyle='#FFFFFF'; round(x,48,y,W-96,124,26); x.fill();
      x.fillStyle=tone(s2); round(x,48,y,10,124,5); x.fill();
      x.fillStyle='#0E1F1C'; x.font='700 34px -apple-system,Segoe UI,Roboto,sans-serif';
      x.fillText(DAYN[d2.getDay()]+' '+d2.getDate(), 88, y+52);
      x.fillStyle='#8A9A95'; x.font='400 22px -apple-system,Segoe UI,Roboto,sans-serif';
      x.fillText(MON[d2.getMonth()], 88, y+88);
      if(s2){
        x.fillStyle='#0E1F1C'; x.font='600 34px -apple-system,Segoe UI,Roboto,sans-serif';
        x.fillText(isLeave(s2.t)?typeName(s2.t):(s2.s+' – '+s2.e), 300, y+56);
        x.fillStyle='#6B7C77'; x.font='400 24px -apple-system,Segoe UI,Roboto,sans-serif';
        x.fillText(isLeave(s2.t)?'Not swappable':(s2.workMode==='Office'?'In the office':s2.workMode==='Home'?'At home':'Location not set'), 300, y+94);
        x.textAlign='right'; x.fillStyle='#0E1F1C'; x.font='700 30px -apple-system,Segoe UI,Roboto,sans-serif';
        x.fillText(isLeave(s2.t)?'':'', W-88, y+64);
        if(!isLeave(s2.t)){ x.fillStyle='#6B7C77'; x.font='400 24px -apple-system,Segoe UI,Roboto,sans-serif'; x.fillText(Math.round(hrs(s2)*10)/10+' h', W-88, y+64); }
        x.textAlign='left';
      } else {
        x.fillStyle='#8A9A95'; x.font='600 32px -apple-system,Segoe UI,Roboto,sans-serif';
        x.fillText('Not scheduled', 300, y+68);
      }
      y+=140;
    }
    x.fillStyle='#8A9A95'; x.font='400 22px -apple-system,Segoe UI,Roboto,sans-serif';
    x.fillText('Shared from Systo · times are Cairo time', 64, H-40);
    return c;
  }
  function overlay(canvas){
    var old=document.getElementById('week-share-layer'); if(old)old.remove();
    var layer=document.createElement('div'); layer.id='week-share-layer';
    layer.style.cssText='position:fixed;inset:0;background:rgba(10,20,18,.75);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:10px';
    var img=new Image(); img.src=canvas.toDataURL('image/png');
    img.style.cssText='max-width:100%;max-height:70vh;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.4)';
    var bar=document.createElement('div'); bar.style.cssText='display:flex;gap:8px;width:100%;max-width:420px';
    var mk=function(label,bg,fg){ var b=document.createElement('button'); b.textContent=label; b.style.cssText='flex:1;padding:14px;border-radius:12px;border:0;font-size:15px;font-weight:600;background:'+bg+';color:'+fg; return b; };
    var share=mk('Share','#0F766E','#fff'), save=mk('Download','#fff','#0E1F1C'), close=mk('Close','#2B3B37','#fff');
    bar.appendChild(share); bar.appendChild(save); bar.appendChild(close);
    layer.appendChild(img); layer.appendChild(bar); document.body.appendChild(layer);
    close.onclick=function(){ layer.remove(); };
    save.onclick=function(){ var a=document.createElement('a'); a.download='my-week.png'; a.href=canvas.toDataURL('image/png'); a.click(); };
    share.onclick=function(){
      try{
        canvas.toBlob(function(blob){
          if(!blob){ save.click(); return; }
          var file=new File([blob],'my-week.png',{type:'image/png'});
          if(navigator.canShare&&navigator.canShare({files:[file]})){ navigator.share({files:[file],title:'My week'}).catch(function(){ save.click(); }); }
          else save.click();
        },'image/png');
      }catch(e){ save.click(); }
    };
  }
  function inject(){
    var head=document.querySelector('#v3-week .v3-week-head');
    if(!head||document.getElementById('share-week-btn'))return;
    var b=document.createElement('button'); b.id='share-week-btn'; b.type='button'; b.textContent='Share my week';
    b.style.cssText='margin-top:8px;padding:10px 14px;border-radius:11px;border:1px solid #CBD5CF;background:#fff;color:#0E1F1C;font-size:13px;font-weight:600';
    b.onclick=function(){
      var n=(typeof MY_SH!=='undefined'&&MY_SH)?MY_SH.length:0;
      if(!n){ if(typeof toast==='function')toast('info','No schedule linked for this week, so there is nothing to share yet.'); return; }
      try{ overlay(build()); }catch(e){ if(typeof toast==='function')toast('error','Could not build the image'); }
    };
    var sub=head.querySelector('.v3-sub');
    if(sub&&sub.parentNode){ sub.parentNode.appendChild(b); } else { head.appendChild(b); }
  }
  function watch(){
    inject();
    var host=document.getElementById('pg-shifts');
    if(host&&window.MutationObserver){ new MutationObserver(function(){ inject(); }).observe(host,{childList:true,subtree:true}); }
    setTimeout(inject,1200); setTimeout(inject,2600);
  }
  if(document.readyState==='complete'||document.readyState==='interactive')setTimeout(watch,900);
  else document.addEventListener('DOMContentLoaded',function(){ setTimeout(watch,900); });
})();

/* ── Navigation organised, and Birthdays as its own section (Dec 2026) ──
   Four bottom tabs only. Everything else sits in one ordered list in the
   drawer, which the ☰ button in the header opens on every page. */
(function () {
  /* His order: the five items he named at the top, then Settings and the rest. */
  var TOP = [
    ['dash', 'Dashboard', '\u229E', ''],
    ['teamroster', 'Team schedule', '\u{1F5D3}', ''],
    ['shifts', 'My week', '\u{1F4C5}', ''],
    ['swaps', 'Swap', '\u21C4', ''],
    ['cover', 'Find cover', '\u{1F50E}', ''],
    ['reports', 'Reports', '\u{1F4CA}', 'manager']
  ];
  /* Under the menu: Birthdays, then Settings, then one More box. */
  var THEN = [
    ['bday', 'Birthdays', '\u{1F382}', ''],
    ['settings', 'Settings', '\u2699\uFE0F', '']
  ];
  var INMORE = [
    ['brk', 'Break Timer', '', ''],
    ['history', 'My History', '', '']
  ];
  var SECOND = [
    ['settings', 'Settings', '\u2699\uFE0F', '']
  ];
  /* Gone for good: Google Calendar, Shift notes and the code lookup. The four
     that moved into the top group are hidden in the old list so they show once. */
  var HIDE = ['dash', 'mgrdash', 'shifts', 'bday', 'reports', 'gcal', 'notes', 'icd10', 'trade', 'post', 'swaps', 'cover'];
  var TITLES_EXTRA = {
    settings: 'Settings', teamroster: 'Team schedule', shifts: 'My week',
    team: 'Team directory', addshift: 'Add Shift', bday: 'Birthdays', reports: 'Reports'
  };

  function me() { try { return (typeof ME !== 'undefined' && ME) ? ME : null; } catch (e) { return null; } }
  function isManager() { var m = me(); return !!m && m.role === 'manager'; }
  function api(path, opt) {
    opt = opt || {};
    var headers = { 'Content-Type': 'application/json' };
    var t = localStorage.getItem('nc_token'); if (t) headers.Authorization = 'Bearer ' + t;
    return fetch('/api' + path, Object.assign({}, opt, { headers: headers })).then(function (r) {
      return r.json().then(function (d) { if (!r.ok || d.success === false) throw new Error(d.message || 'Request failed'); return d; });
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function go(p) { if (typeof window.go === 'function') window.go(p); }
  function toast(type, text) { try { if (typeof window.toast === 'function') window.toast(type, text); } catch (e) {} }

  /* ── titles and the two new pages ─────────────────────────────────── */
  function patchTitles() {
    try { Object.keys(TITLES_EXTRA).forEach(function (k) { TITLES[k] = TITLES_EXTRA[k]; }); } catch (e) {}
    var cur = document.querySelector('.pg.on');
    var p = cur && cur.id ? cur.id.replace(/^pg-/, '') : 'dash';
    var t = document.getElementById('pgt');
    if (t) t.textContent = (TITLES_EXTRA[p] || (function () { try { return TITLES[p]; } catch (e) { return p; } })()) || p;
  }

  function ensurePages() {
    var anchor = document.getElementById('pg-shifts');
    if (!anchor || !anchor.parentNode) return;
    var parent = anchor.parentNode;
    if (!document.getElementById('pg-settings')) {
      var s = document.createElement('div');
      s.className = 'pg'; s.id = 'pg-settings';
      s.innerHTML = '<div class="ph"><h2>Settings</h2><p>Your own notifications and your birthday.</p></div>' +
        '<section class="x-card"><div class="x-head"><h3>Notifications on this device</h3></div>' +
        '<p class="x-muted">Device notifications arrive on this phone even when the app is closed. On iPhone, add Systo to the home screen first.</p>' +
        '<div class="x-row"><button class="x-btn" id="st-push-on">Turn on for this device</button><button class="x-btn ghost" id="st-push-off">Turn off</button></div>' +
        '<p class="x-muted" id="st-push-msg"></p></section>' +
        '<section class="x-card"><div class="x-head"><h3>Email notifications</h3></div>' +
        '<p class="x-muted">Swaps and schedule changes by email to your sign-in address.</p>' +
        '<label class="x-muted" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="st-email" style="width:18px;height:18px"> Email me about swaps and schedule changes</label>' +
        '<p class="x-muted" id="st-email-msg"></p></section>' +
        '<section class="x-card"><div class="x-head"><h3>My birthday</h3></div>' +
        '<p class="x-muted">Day and month only, never the year. Hidden from the team until you turn it on.</p>' +
        '<div class="x-row"><input class="x-inp" type="date" id="st-bd-date"><label class="x-muted" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="st-bd-vis" style="width:18px;height:18px"> Show it to the team</label><button class="x-btn" id="st-bd-save">Save</button></div>' +
        '<p class="x-muted" id="st-bd-msg"></p></section>';
      parent.appendChild(s);
    }
    wireSettings();
  }

  function wireSettings() {
    var on = document.getElementById('st-push-on'), off = document.getElementById('st-push-off');
    if (on && !on.dataset.wired) {
      on.dataset.wired = '1';
      on.onclick = function () { if (typeof window.enablePush === 'function') window.enablePush(); };
      off.onclick = function () { if (typeof window.disablePush === 'function') window.disablePush(); };
    }
    var mail = document.getElementById('st-email');
    if (mail && !mail.dataset.wired) {
      mail.dataset.wired = '1';
      api('/notifications/settings').then(function (d) { mail.checked = !!d.emailNotifications; }).catch(function () {});
      mail.onchange = function () {
        api('/notifications/settings', { method: 'PUT', body: JSON.stringify({ emailNotifications: mail.checked }) })
          .then(function () { var m = document.getElementById('st-email-msg'); if (m) m.textContent = mail.checked ? 'Email notifications on.' : 'Email notifications off.'; })
          .catch(function (e) { var m = document.getElementById('st-email-msg'); if (m) m.textContent = e.message; });
      };
    }
    var save = document.getElementById('st-bd-save');
    if (save && !save.dataset.wired) {
      save.dataset.wired = '1';
      api('/users/birthdays').then(function (d) {
        var mine = d.mine || {};
        var dt = document.getElementById('st-bd-date'); if (dt) dt.value = mine.birthday || '';
        var v = document.getElementById('st-bd-vis'); if (v) v.checked = !!mine.visible;
      }).catch(function () {});
      save.onclick = function () {
        var date = document.getElementById('st-bd-date').value;
        var vis = document.getElementById('st-bd-vis').checked;
        var msg = document.getElementById('st-bd-msg');
        api('/users/me/birthday', { method: 'PATCH', body: JSON.stringify({ birthday: date, visible: vis }) })
          .then(function (d) { if (msg) msg.textContent = d.birthday ? ('Saved. ' + (d.visible ? 'The team will see it on the day.' : 'It stays hidden from the team.')) : 'Birthday removed.'; toast('success', 'Birthday saved'); })
          .catch(function (e) { if (msg) msg.textContent = e.message; });
      };
    }
  }

  /* ── Birthdays page: today, next month, and the register action ───── */
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function renderBirthdays() {
    /* 14 Dec: this older screen fought the newer one on a timer, so Birthdays
       flickered between two layouts and showed "Loading…" twice. One renderer
       now owns the page: the one near the top of this file. */
    return;
    var page = document.getElementById('pg-bday');
    if (!page) return;
    page.innerHTML = '<div class="ph"><h2>Birthdays</h2><p>Today, next month, and your own.</p></div>' +
      '<section class="x-card" id="bd-today"><div class="x-head"><h3>Today</h3></div><p class="x-muted">Loading…</p></section>' +
      '<section class="x-card" id="bd-next"><div class="x-head"><h3>Next month</h3></div><p class="x-muted">Loading…</p></section>' +
      '<section class="x-card"><div class="x-head"><h3>Register your birthday</h3></div>' +
      '<p class="x-muted">Day and month only, never the year. Hidden from the team until you turn it on.</p>' +
      '<div class="x-row"><input class="x-inp" type="date" id="bd-date"><label class="x-muted" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="bd-vis" style="width:18px;height:18px"> Show it to the team</label><button class="x-btn" id="bd-save">Save my birthday</button></div>' +
      '<p class="x-muted" id="bd-msg"></p></section>' +
      (isManager() ? '<section class="x-card" id="bd-count"><div class="x-head"><h3>Greetings this month</h3><span class="x-pill">Count only</span></div><p class="x-muted">Counting…</p></section>' : '');
    var save = document.getElementById('bd-save');
    save.onclick = function () {
      var date = document.getElementById('bd-date').value;
      var vis = document.getElementById('bd-vis').checked;
      var msg = document.getElementById('bd-msg');
      api('/users/me/birthday', { method: 'PATCH', body: JSON.stringify({ birthday: date, visible: vis }) })
        .then(function (d) { if (msg) msg.textContent = d.birthday ? ('Saved. ' + (d.visible ? 'The team will see it on the day.' : 'It stays hidden from the team.')) : 'Birthday removed.'; toast('success', 'Birthday saved'); loadBirthdays(); })
        .catch(function (e) { if (msg) msg.textContent = e.message; });
    };
    loadBirthdays();
    if (isManager()) {
      api('/users/birthdays/summary').then(function (d) {
        var box = document.getElementById('bd-count');
        if (box) box.innerHTML = '<div class="x-head"><h3>Greetings this month</h3><span class="x-pill">Count only</span></div>' +
          '<p class="x-muted" style="font-size:22px;font-weight:700;margin:4px 0">' + d.count + '</p><p class="x-muted">birthday greetings sent in ' + esc(d.month) + '. No names, no ranking.</p>';
      }).catch(function () {});
    }
  }
  function loadBirthdays() {
    api('/users/birthdays').then(function (d) {
      var mine = d.mine || {};
      var dt = document.getElementById('bd-date'); if (dt && !dt.value) dt.value = mine.birthday || '';
      var v = document.getElementById('bd-vis'); if (v) v.checked = !!mine.visible;
      var today = (d.today || []).filter(function (t) { return !t.you; });
      var box = document.getElementById('bd-today');
      if (box) box.innerHTML = '<div class="x-head"><h3>Today</h3></div>' + (today.length ? today.map(function (t) {
        return '<div class="x-person-row"><div class="x-row" style="justify-content:space-between;align-items:center;gap:8px"><div><b>' + esc(t.name) + '</b><br><small>' + esc(t.department || '') + '</small></div>' +
          '<div class="x-row"><button class="x-btn" onclick="bdWish(\'' + t.id + '\',\'short\')">هنّيه</button>' +
          '<button class="x-btn ghost" onclick="bdWish(\'' + t.id + '\',\'warm\')">هنّيه بحرارة</button></div></div></div>';
      }).join('') : '<p class="x-muted">No birthdays today.</p>');
      var nowMonth = new Date().getMonth() + 1;
      var nextMonth = nowMonth === 12 ? 1 : nowMonth + 1;
      var next = (d.birthdays || []).filter(function (b) { return b.month === nextMonth && !b.you; }).sort(function (a, b) { return a.day - b.day; });
      var nb = document.getElementById('bd-next');
      if (nb) nb.innerHTML = '<div class="x-head"><h3>Next month</h3><span class="x-pill">' + MONTHS[nextMonth - 1] + '</span></div>' + (next.length ? next.map(function (b) {
        return '<div class="x-person-row"><small><b>' + b.day + ' ' + MONTHS[b.month - 1] + '</b> · ' + esc(b.name) + (b.department ? ' · ' + esc(b.department) : '') + '</small></div>';
      }).join('') : '<p class="x-muted">Nobody has a birthday next month, or nobody has shared it.</p>');
    }).catch(function (e) {
      var box = document.getElementById('bd-today');
      if (box) box.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>';
    });
  }
  window.bdWish = function (id, style) {
    api('/users/birthdays/' + id + '/wish', { method: 'POST', body: JSON.stringify({ style: style }) })
      .then(function (d) { toast('success', d.already ? 'You already wished them today' : 'Greeting sent'); })
      .catch(function (e) { toast('error', e.message); });
  };
  window.getBdayPage = renderBirthdays;
  window.renderBirthdays = renderBirthdays;

  /* ── the drawer: his order at the top, the rest of the menu below ──────── */
  /* Icons match the set the rest of the drawer uses. */
  var ICONS = {
    dash: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    teamroster: '<path d="M3 4h18v16H3z"/><path d="M3 9h18M9 4v16"/>',
    shifts: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/>',
    reports: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
    bday: '<rect x="3" y="10" width="18" height="11" rx="1"/><path d="M3 14h18M12 10v11"/><path d="M12 10C9.6 10 8 8.6 8 7.2A2.4 2.4 0 0 1 12 5.4 2.4 2.4 0 0 1 16 7.2C16 8.6 14.4 10 12 10z"/>',
    cover: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  };
  function moreItem(p, label) {
    return '<button class="ni" data-p="' + p + '" data-more="' + p + '"><span class="nic" data-v2="1">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[p] || ICONS.settings) + '</svg></span> ' + label + '</button>';
  }
  /* Keep only the MORE items whose screen really exists, and drop the control
     when none are left, so it can never sit there doing nothing. */
  function wireMoreToggle(box) {
    var list = box.querySelector('#v3-morelist');
    var tog = box.querySelector('#v3-moretoggle');
    if (!list || !tog) return;
    Array.prototype.forEach.call(list.querySelectorAll('button[data-more]'), function (b) {
      var p = b.getAttribute('data-more');
      if (!document.getElementById('pg-' + p)) b.remove();
    });
    if (!list.querySelector('button[data-more]')) { tog.remove(); list.remove(); return; }
    tog.onclick = function () { toggleMore(); };
  }
  function toggleMore(force) {
    var list = document.getElementById('v3-morelist');
    var tog = document.getElementById('v3-moretoggle');
    if (!list || !tog) return false;
    var open = list.style.display !== 'none';
    var next = (typeof force === 'boolean') ? force : !open;
    list.style.display = next ? 'block' : 'none';
    tog.setAttribute('aria-expanded', String(next));
    var caret = tog.querySelector('.navcaret');
    if (caret) caret.textContent = next ? '\u25BE' : '\u25B8';
    if (next) { try { list.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    return next;
  }
  function buildDrawer() {
    var nav = document.querySelector('#sb .nav');
    if (!nav) return;
    var quick = document.getElementById('v3-sbquick');
    if (quick) quick.style.display = 'none';
    var want = (typeof MODE !== 'undefined' && MODE === 'emp') ? 'employee' : (isManager() ? 'manager' : 'employee');
    var box = document.getElementById('v3-morebox');
    if (box && box.dataset.role !== want) { box.remove(); box = null; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'v3-morebox';
      var html = '<span class="nl">Menu</span>';
      var empMode = (typeof MODE !== 'undefined' && MODE === 'emp');
      TOP.forEach(function (x) {
        if (x[3] === 'manager' && (!isManager() || empMode)) return;
        html += moreItem(x[0], x[1]);
      });
      THEN.forEach(function (x) { html += moreItem(x[0], x[1]); });
      /* MORE is a plain button that opens a list. It always shows a visible change
         (the caret turns and the items appear), and it is removed entirely if there
         is nothing real left to put under it. */
      html += '<button type="button" class="ni navmorebtn" id="v3-moretoggle" aria-expanded="false" aria-controls="v3-morelist" style="margin-top:10px;display:flex;align-items:center;gap:6px;width:100%;background:transparent;border:0;cursor:pointer;color:#c9dce4;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;padding:10px 0 8px;text-align:left"><span>More</span><span class="navcaret" aria-hidden="true" style="margin-left:auto;font-size:11px;opacity:.85">\u25B8</span></button>';
      html += '<div id="v3-morelist" style="display:none">';
      INMORE.forEach(function (x) { html += moreItem(x[0], x[1]); });
      html += '</div>';
      box.innerHTML = html;
      box.dataset.role = want;
      nav.insertBefore(box, nav.firstChild);
      wireMoreToggle(box);
      box.querySelectorAll('button[data-more]').forEach(function (b) {
        b.onclick = function () {
          var p = b.dataset.more;
          if (p === 'dash' && isManager()) p = 'mgrdash';
          var sb = document.getElementById('sb'); if (sb) sb.classList.remove('open');
          go(p);
        };
      });
    }
    applyDrawer();
    markDrawer();
  }

  /* The rest of the menu keeps the shape the app always had: the items he asked
     to remove stay out, and the ones now in the top group are not repeated. */
  var HIDE_MANAGER_DUPES = ['mgrdash', 'bday', 'gcal', 'notes', 'planner', 'trade', 'reports', 'shifts', 'swaps', 'approvals', 'team'];
  function applyDrawer() {
    /* The ordered box above replaces the old employee list entirely. */
    var ne = document.getElementById('ne');
    if (ne) ne.style.display = 'none';
    document.querySelectorAll('#sb .nav .ni').forEach(function (el) {
      if (el.hasAttribute('data-more') || el.closest('#v3-morebox')) return;
      var p = el.getAttribute('data-p');
      var injectedTeamSchedule = !p && /Team schedule/.test(el.textContent || '');
      var injectedEmail = !p && /Email alerts/.test(el.textContent || '');
      var managerDupe = p && el.closest('#nm') && HIDE_MANAGER_DUPES.indexOf(p) >= 0;
      if ((p && HIDE.indexOf(p) >= 0) || injectedTeamSchedule || injectedEmail || managerDupe) el.style.display = 'none';
      else el.style.display = '';
    });
    /* An old collapsible whose items all moved away should not sit there empty. */
    document.querySelectorAll('#sb .nav details').forEach(function (d) {
      if (d.classList.contains('navmore')) return;
      var any = Array.prototype.some.call(d.querySelectorAll('.ni'), function (b) { return b.style.display !== 'none'; });
      d.style.display = any ? '' : 'none';
    });
  }
  function markDrawer() {
    var cur = document.querySelector('.pg.on');
    var p = cur && cur.id ? cur.id.replace(/^pg-/, '') : '';
    if (p === 'mgrdash') p = 'dash';
    document.querySelectorAll('#v3-morebox button').forEach(function (b) { if (b.style.display === 'none') b.style.display = ''; });
    document.querySelectorAll('#v3-morebox button[data-more]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.more === p);
    });
  }

  /* The drawer opens from a header button that is visible at every width,
     because the old menu button is hidden on phones. */
  function openDrawer() {
    var sb = document.getElementById('sb');
    if (!sb) return;
    sb.classList.add('open');
    sb.style.display = '';
  }
  function ensureMoreButton() {
    if (document.getElementById('v3-morebtn')) return;
    var bell = document.getElementById('nbb');
    if (!bell || !bell.parentNode) return;
    var b = document.createElement('button');
    b.id = 'v3-morebtn'; b.type = 'button';
    b.setAttribute('aria-label', 'Open the More menu');
    b.style.cssText = 'border:1px solid #d1d5db;background:#fff;border-radius:12px;padding:7px 12px;min-height:40px;min-width:44px;font-size:13px;font-weight:600;color:#0f766e;cursor:pointer;margin-right:6px;touch-action:manipulation;position:relative;z-index:60';
    b.innerHTML = '\u2630 More';
    /* Open on the first touch as well as on click, and stop the tap bubbling so
       nothing else can swallow it. */
    /* Wide screens already show the sidebar, so the header button opens the same
       MORE list instead of doing nothing. Narrow screens still get the drawer. */
    var activate = function () {
      if (window.innerWidth > 768 && document.getElementById('v3-moretoggle')) {
        var tog = document.getElementById('v3-moretoggle');
        toggleMore(true);
        try { tog.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      } else { openDrawer(); }
    };
    b.onpointerdown = function (e) { if (e.cancelable) e.preventDefault(); activate(); };
    b.ontouchend = function (e) { e.preventDefault(); activate(); };
    b.onclick = function (e) { e.stopPropagation(); activate(); };
    bell.parentNode.insertBefore(b, bell);
  }

  function fourTabs() {
    var tabs = document.getElementById('v3-tabs');
    if (!tabs) return;
    var more = tabs.querySelector('[data-go="more"]');
    if (more) more.remove();
    /* Approvals is a manager screen; an employee has nothing to approve. */
    var ap = tabs.querySelector('[data-go="approvals"]');
    if (ap) ap.style.display = (isManager() && !(typeof MODE !== 'undefined' && MODE === 'emp')) ? '' : 'none';
    tabs.querySelectorAll('.v3-tab').forEach(function (b) {
      if (['shifts', 'teamroster', 'swaps', 'approvals'].indexOf(b.dataset.go) < 0) b.remove();
    });
  }

  function hookGo() {
    if (typeof window.go !== 'function' || window.go.__nav4) return;
    var base = window.go;
    window.go = function (p) {
      var r = base.apply(this, arguments);
      try { buildDrawer(); markDrawer(); patchTitles(); fourTabs(); if (p === 'bday') renderBirthdays(); } catch (e) {}
      return r;
    };
    window.go.__nav4 = true;
  }

  /* The Employee / Manager switch was a testing aid. It stays only for the
     owner account and only when this page is opened with ?adminview=1, so a
     normal user can never flip themselves into the manager view. */
  function gateModeSwitch() {
    var box = document.getElementById('mtsw');
    if (!box) return;
    var m = me();
    var owner = !!m && (m.role === 'manager') && /salahfarghaly9@gmail\.com$/i.test(m.email || '');
    var allowed = owner && /[?&]adminview=1/.test(location.search);
    box.style.display = allowed ? '' : 'none';
    if (!allowed && typeof MODE !== 'undefined') {
      try { MODE = isManager() ? 'mgr' : 'emp'; } catch (e) {}
      var ne = document.getElementById('ne'), nm = document.getElementById('nm');
      if (ne) ne.style.display = isManager() ? 'none' : 'block';
      if (nm) nm.style.display = isManager() ? 'block' : 'none';
    }
  }

  function boot() {
    hookGo();
    gateModeSwitch();
    watchBirthdayPage();
    if (currentPage() === 'bday' && !document.getElementById('bd-today')) { try { renderBirthdays(); } catch (e) {} }
    fourTabs();
    buildDrawer();
    ensureMoreButton();
    ensurePages();
    patchTitles();
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    boot();
    if (tries > 20) clearInterval(timer);
  }, 700);
  function currentPage() {
    var cur = document.querySelector('.pg.on');
    return cur && cur.id ? cur.id.replace(/^pg-/, '') : '';
  }
  function afterNavigation() {
    markDrawer(); patchTitles();
    if (currentPage() === 'bday' && !document.getElementById('bd-today')) renderBirthdays();
  }
  document.addEventListener('click', function () { setTimeout(afterNavigation, 140); setTimeout(afterNavigation, 1200); }, true);
  /* the old birthday screen can finish loading after ours and overwrite it, so
     watch the page and put ours back whenever that happens */
  function watchBirthdayPage() {
    var page = document.getElementById('pg-bday');
    if (!page || page.dataset.watched) return;
    page.dataset.watched = '1';
    new MutationObserver(function () {
      if (currentPage() === 'bday' && !document.getElementById('bd-today')) {
        setTimeout(function () { if (currentPage() === 'bday' && !document.getElementById('bd-today')) renderBirthdays(); }, 60);
      }
    }).observe(page, { childList: true, subtree: false });
  }
  document.addEventListener('keydown', function () { setTimeout(afterNavigation, 140); });

})();

/* The old whole-shift request card was a flex row that collapsed into a narrow
   column once it sat inside the collapsed section on a phone. Stack it. */
(function () {
  if (document.getElementById('legacy-card-fix')) return;
  var s = document.createElement('style');
  s.id = 'legacy-card-fix';
  s.textContent = '#wf-legacy .ri{display:block!important;padding:12px!important}'
    + '#wf-legacy .ri .rii{display:block!important;width:100%!important}'
    + '#wf-legacy .ri .mode-badge{display:inline-block;margin:0 0 6px}'
    + '#wf-legacy .ri h4,#wf-legacy .ri p{word-break:normal;overflow-wrap:anywhere}'
    + '@media(max-width:768px){#wf-legacy .ri{display:block!important}}';
  document.head.appendChild(s);
})();
