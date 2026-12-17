/* app-v2: week view, plain-language offers, constrained swap form, bulk linking. */
(() => {
const I = {
  team:'<path d="M3 4h18v16H3z"/><path d="M3 9h18M9 4v16"/>',
  cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/>',
  swap:'<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="M20 6L9 17l-5-5"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  more:'<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  alert:'<path d="M12 3l9 16H3z"/><path d="M12 9v4M12 17h.01"/>',
  bell:'<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  inbox:'<path d="M3 12h5l2 3h4l2-3h5"/><path d="M5 5h14l2 7v7H3v-7z"/>',
  arrowL:'<path d="M15 18l-6-6 6-6"/>',
  arrowR:'<path d="M9 18l6-6-6-6"/>'
};
const svg = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (I[k] || I.more) + '</svg>';
const MAP = {shifts:'cal', swaps:'swap', post:'plus', teamroster:'team', team:'users', approvals:'check', addshift:'plus', email:'mail', dash:'grid', mgrdash:'grid', brk:'clock', history:'clock'};

/* ---------- 1. icons ---------- */
function icons(){
  // bell
  const bell=document.getElementById('nbb');
  if(bell&&!bell.dataset.v2){const n=bell.childNodes[0];if(n&&n.nodeType===3)n.nodeValue='';bell.insertAdjacentHTML('afterbegin','<span class="ico" data-v2="1">'+svg('bell')+'</span>');bell.dataset.v2='1';}
  // nav buttons that carry a bare symbol instead of .nic
  document.querySelectorAll('.ni').forEach(b=>{
    if(b.querySelector('.nic')||b.dataset.v2)return;
    const t=b.textContent.trim();
    if(/^[^A-Za-z0-9]/.test(t)){const label=t.replace(/^[^A-Za-z0-9]+\s*/,'');b.innerHTML='<span class="nic" data-v2="1">'+(label.toLowerCase().includes('team schedule')?svg('team'):svg('more'))+'</span> '+label;b.dataset.v2='1';}
  });
  document.querySelectorAll('.ni').forEach(b => {
    const sp = b.querySelector('.nic'); if (!sp || sp.dataset.v2) return;
    const p = b.dataset.p || '';
    let k = MAP[p] || null;
    if (!k) { const t = b.textContent.toLowerCase(); k = t.includes('email') ? 'mail' : t.includes('team schedule') ? 'team' : null; }
    if (!k) return;
    sp.innerHTML = svg(k); sp.dataset.v2 = '1';
  });
}

/* ---------- 2. page titles ---------- */
const T2 = {teamroster:'Team schedule', shifts:'My schedule', swaps:'Swap', mgrdash:'Dashboard', addshift:'Add shift', team:'Team', approvals:'Approvals'};
function title(){
  const el = document.getElementById('pgt'); if (!el) return;
  const cur = el.textContent.trim();
  if (T2[cur]) el.textContent = T2[cur];
}

/* ---------- 3. week helpers ---------- */
const pad = n => String(n).padStart(2,'0');
const iso = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth()+1) + '-' + pad(d.getUTCDate());
function mondayOf(dateStr){
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - day);
  return iso(d);
}
const addDays = (s,n) => { const d = new Date(s+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return iso(d); };
const fmtDay = s => { const d = new Date(s+'T00:00:00Z'); return d.toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'}); };
const todayISO = () => { const n = new Date(); return n.getFullYear()+'-'+pad(n.getMonth()+1)+'-'+pad(n.getDate()); };

let WEEK = null, ROSTER = null, ROSTER_AT = 0, MOBDAY = null;

/* Team roster: keep the last copy on this device and check for a newer one in the
   background. The full team list is the heaviest thing the app sends (about 355 KB),
   and it only changes when a manager imports a roster, so a repeat open should cost a
   conditional request (a few hundred bytes) instead of the whole file. */
const ROSTER_KEY = 'systo_roster_cache_v1';

function rosterCached(){
  try { const raw = localStorage.getItem(ROSTER_KEY); if (!raw) return null;
    const c = JSON.parse(raw); if (c && Array.isArray(c.people)) return c; } catch (_) {}
  return null;
}
function rosterSave(people, etag){
  try { localStorage.setItem(ROSTER_KEY, JSON.stringify({at: Date.now(), etag: etag || null, people})); } catch (_) {}
}
async function rosterFetch(etag){
  const headers = {};
  if (tok()) headers.Authorization = 'Bearer ' + tok();
  if (etag) headers['If-None-Match'] = etag;
  const r = await fetch('/api/team-roster', {headers});
  if (r.status === 304) return {notModified: true};
  if (r.status === 401 && tok()) {
    /* Same rule as api(): only the server saying the token is dead signs the person out. */
    let d = {}; try { d = await r.json(); } catch (_) {}
    const why = String(d.message || '');
    if (why === 'Invalid or expired token' || why === 'User not found') {
      localStorage.removeItem(TOK_KEY); location.reload();
      throw new Error('Session expired — sign in again');
    }
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  if (!r.ok) throw new Error('Request failed');
  const d = await r.json();
  if (d.success === false) throw new Error(d.message || 'Request failed');
  return {people: d.people || [], etag: r.headers.get('ETag')};
}
window.apiRoster = async function apiRoster(force){
  /* Demo preview keeps its own sample roster and must never read this cache. */
  if (localStorage.getItem('nc_token') === 'demo') return (await api('/team-roster')).people || [];
  const cached = rosterCached();
  if (!force && cached) {
    rosterFetch(cached.etag).then(r => {
      if (r.notModified) return;
      rosterSave(r.people, r.etag);
      if (typeof window.onRosterRefreshed === 'function') window.onRosterRefreshed();
    }).catch(() => {});
    return cached.people;
  }
  const r = await rosterFetch(cached && cached.etag);
  if (r.notModified && cached) return cached.people;
  rosterSave(r.people, r.etag);
  return r.people;
};

async function rosterData(force){
  if (ROSTER && !force && Date.now()-ROSTER_AT < 60000) return ROSTER;
  ROSTER = await apiRoster(force); ROSTER_AT = Date.now(); return ROSTER;
}

function weekHas(people, week){
  const days = new Set(Array.from({length:7},(_,i)=>addDays(week,i)));
  return people.some(p => (p.entries||[]).some(e => days.has(e.date) && e.type !== 'Off'));
}

/* Team schedule status colours follow the approved palette: blue office, green home,
   amber annual leave, rose casual/emergency leave (only when the record carries that code),
   dark red sick, neutral for an unrecorded work location and training, outlined day off. */
const STATUS = {
  office:{cls:'office',label:'Office',short:'Office'},
  home:{cls:'home',label:'Home',short:'Home'},
  unset:{cls:'unset',label:'Not set',short:'Not set'},
  leave:{cls:'leave',label:'Leave',short:'Leave'},
  annual:{cls:'annual',label:'Annual leave',short:'Annual'},
  em:{cls:'em',label:'Casual leave (EM)',short:'Casual (EM)'},
  sick:{cls:'sick',label:'Sick leave',short:'Sick'},
  training:{cls:'neutral',label:'Training',short:'Training'},
  off:{cls:'off',label:'Day off',short:'Day off'}
};
/* the five categories he asked for always show their colour, plus the day off; anything else
   joins the legend only when the shown week contains it */
const LEGEND = ['office','home','leave','annual','sick','off'];
const LEGEND_EXTRA = ['unset','em','training'];
function entryStatus(e){
  if (!e || e.type === 'Off') return 'off';
  if (e.type === 'SickLeave') return 'sick';
  // annual and casual/emergency leave share one stored type, so only the recorded code can tell them apart
  if (e.type === 'AnnualLeave') return e.leaveKind === 'Casual' ? 'em' : e.leaveKind === 'Annual' ? 'annual' : 'leave';
  if (e.type === 'Training') return 'training';
  return e.workMode === 'Office' ? 'office' : e.workMode === 'Home' ? 'home' : 'unset';
}
function statusChip(e, mobile){
  const k = entryStatus(e), s = STATUS[k];
  const place = k === 'office' || k === 'home' || k === 'unset';
  const head = place ? e.startTime + '\u2013' + e.endTime + (e.endTime < e.startTime ? ' +1' : '') : s.label;
  return '<span class="chip2 ' + s.cls + '"><b>' + head + '</b>' + (place ? (mobile ? ' \u00b7 ' + s.label : '<br>' + s.label) : '') + '</span>';
}

function renderRoster(people){
  const host = document.getElementById('team-roster-list');
  if (!host) return;
  if (!WEEK) WEEK = mondayOf(todayISO());
  const curWeek = mondayOf(todayISO());
  const today = todayISO();
  const q = (document.getElementById('team-roster-search')?.value || '').trim().toLowerCase();
  const list = people.filter(p => !q || p.name.toLowerCase().includes(q));
  const days = Array.from({length:7},(_,i)=>addDays(WEEK,i));
  const has = weekHas(people, WEEK);

  const bar = '<div class="wkv2">' +
    '<div class="wknav"><button class="btn" id="wk-prev" aria-label="Previous week">'+svg('arrowL')+'</button>' +
    '<button class="btn" id="wk-next" aria-label="Next week">'+svg('arrowR')+'</button></div>' +
    '<span class="wklabel">' + fmtDay(days[0]) + ' – ' + fmtDay(days[6]) + '</span>' +
    (WEEK === curWeek ? '<span class="wkhint">This week</span>' : '<button class="btn" id="wk-today">Go to this week</button>') +
    '<span class="wkhint">' + list.length + ' staff</span></div>';

  const stale = !has ? '<div class="stale">' + svg('alert') +
    '<div><strong>No schedule imported for ' + fmtDay(days[0]) + ' – ' + fmtDay(days[6]) + '.</strong>' +
    '<div class="wkhint">Swaps need this week\'s hours. Import the Excel file and it appears here.</div></div>' +
    '<button class="btn bp" onclick="go(\'addshift\')">Import schedule</button></div>' : '';

  const headCells = '<div class="gh">Employee</div>' + days.map(d =>
    '<div class="gh' + (d===today?' today':'') + '">' + fmtDay(d) + '</div>').join('');

  const rows = list.map(p => {
    const cells = days.map(d => {
      const es = (p.entries||[]).filter(e => e.date === d);
      const inner = es.length ? es.map(e => statusChip(e, false)).join('') : '<span class="chip2 off">OFF</span>';
      return '<div class="gc' + (d===today?' today':'') + '">' + inner + '</div>';
    }).join('');
    return '<div class="gn">' + esc(p.name) + '<small>HR ' + esc(p.hrCode || '\u2014') + (p.linkedUser ? '' : ' \u00b7 not linked') + '</small></div>' + cells;
  }).join('');

  // the phone list shows one day; if the chosen day is not in the shown week, fall back to Monday
  const mday = days.includes(MOBDAY) ? MOBDAY : days[0];
  const mob = list.map(p => {
    const es = (p.entries||[]).filter(e => e.date === mday);
    return '<div class="mrow"><h5>' + esc(p.name) + '</h5>' + (es.length ? es.map(e => statusChip(e, true)).join('') : '<span class="chip2 off">OFF</span>') + '</div>';
  }).join('');

  const daytabs = '<div class="daytabs">' + days.map(d =>
    '<button data-d="' + d + '" class="' + (mday===d?'on':'') + '">' + fmtDay(d) + '</button>').join('') + '</div>';

  const shown = new Set(['off']);
  list.forEach(p => (p.entries||[]).forEach(e => { if (days.includes(e.date)) shown.add(entryStatus(e)); }));
  const keys = LEGEND.concat(LEGEND_EXTRA.filter(k => shown.has(k)));
  const legend = '<div class="legend2">' + keys.map(k =>
    '<span><i class="lg-' + k + '"></i>' + STATUS[k].short + '</span>').join('') + '</div>';

  host.innerHTML = bar + stale +
    '<div class="grid2">' + headCells + rows + '</div>' +
    daytabs + '<div class="moblist">' + mob + '</div>' + legend;

  document.getElementById('wk-prev').onclick = () => { WEEK = addDays(WEEK,-7); renderRoster(people); };
  document.getElementById('wk-next').onclick = () => { WEEK = addDays(WEEK,7); renderRoster(people); };
  const t = document.getElementById('wk-today'); if (t) t.onclick = () => { WEEK = curWeek; renderRoster(people); };
  host.querySelectorAll('.daytabs button').forEach(b => b.onclick = () => { MOBDAY = b.dataset.d; renderRoster(people); });
}

let rosterBusy = false;
async function rosterPage(){
  const pg = document.getElementById('pg-teamroster');
  if (!pg || !pg.classList.contains('on')) return;
  if (rosterBusy) return;
  rosterBusy = true;
  try {
    const host = document.getElementById('team-roster-list');
    if (host && !host.dataset.v2) { host.innerHTML = '<div class="skel" style="width:60%"></div><div class="skel" style="width:85%"></div><div class="skel" style="width:45%"></div>'; }
    const people = await rosterData(!host || !host.dataset.v2);
    renderRoster(people);
    if (host) host.dataset.v2 = '1';
  } catch(e) { /* leave native render */ }
  rosterBusy = false;
}

/* ---------- 4. offers in plain language ---------- */
const fmtT = n => new Date(n).toLocaleString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false});
const hrs = o => Math.round((o.end-o.start)/3600000*10)/10;

function offerCard(o, d){
  const mine = String(o.owner?._id) === String(ME.id);
  const p = (d.offers||[]).find(x => String(x._id) === String(o.partner));
  const conf = (o.confirmations||[]).some(x => String(x) === String(ME.id));
  const who = esc(o.owner?.name || 'A colleague');
  const h = hrs(o);
  let lead, acts = '';
  if (o.status === 'Open') {
    lead = mine ? 'Your offer is open for matching.' : who + ' needs ' + h + ' hours covered.';
    if (!mine) acts += '<button class="btn bp" onclick="V2.respond(\'' + o._id + '\')">I can take these hours</button>';
  } else if (o.status === 'Matched') {
    lead = mine ? (conf ? 'You confirmed. Waiting for ' + esc(p?.owner?.name || 'the other side') + '.' : esc(p?.owner?.name || 'A colleague') + ' matched your offer. Confirm if it suits you.')
                : who + ' is matched with you.';
    if (mine && !conf) acts += '<button class="btn bp" onclick="confirmMarket(\'' + o._id + '\')">Confirm exchange</button><button class="btn" onclick="declineMarket(\'' + o._id + '\')">Decline</button>';
  } else lead = 'Status: ' + o.status;
  if (mine && ['Open','Matched'].includes(o.status)) acts += '<button class="btn" onclick="withdrawMarket(\'' + o._id + '\')">Withdraw</button>';
  if (mine && ['Withdrawn','Rejected'].includes(o.status)) acts += '<button class="btn" onclick="repostMarket(\'' + o._id + '\')">Repost</button>';

  const sameDay = new Date(o.start).toISOString().slice(0,10) === new Date(o.end).toISOString().slice(0,10);
  const fmtT2 = n => sameDay ? new Date(n).toLocaleTimeString('en-GB',{timeZone:'UTC',hour:'2-digit',minute:'2-digit',hour12:false}) : fmtT(n);
  const gives = 'Gives ' + fmtT(o.start) + ' – ' + fmtT2(o.end);
  const back = 'Can work back ' + h + ' hours between ' + fmtT(o.wantStart) + ' and ' + fmtT(o.wantEnd);
  const partner = p && o.status === 'Matched' ? '<div class="kv"><span>They give: ' + fmtT(p.start) + ' – ' + fmtT(p.end) + '</span></div>' : '';
  return '<article class="offer2"><h4>' + who + ' · ' + h + ' hours</h4>' +
    '<p class="lead">' + lead + '</p>' +
    '<div class="kv"><span>' + gives + '</span><span>' + esc(o.department || '') + '</span>' + (o.shift?.workMode ? '<span>' + esc(o.shift.workMode) + '</span>' : '') + '</div>' +
    '<p class="lead">' + back + '</p>' + partner + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</article>';
}

function offers(){
  const host = document.getElementById('market-list');
  if (!host || !window.MARKET_DATA || !ME || ME.role === 'manager') return;
  const d = window.MARKET_DATA;
  const active = (d.offers||[]).filter(o => ['Open','Matched'].includes(o.status));
  host.innerHTML = active.length ? active.map(o => offerCard(o,d)).join('') :
    '<div class="empty2">' + svg('inbox') + '<div>No swaps waiting right now.<br>Offer hours from My schedule and your team gets notified.</div><button class="btn bp" onclick="go(\'shifts\')">Open My schedule</button></div>';
}

/* ---------- 5. constrained swap form ---------- */
function decorForm(){
  const f = document.getElementById('market-form');
  if (!f || f.dataset.v2) return;
  const sel = f.querySelector('#market-shift');
  const st = f.querySelector('#market-start'), en = f.querySelector('#market-end');
  if (!sel || !st || !en) return;
  f.dataset.v2 = '1';

  const shift = () => (window.MARKET_ALL_SHIFTS || []).find(s => String(s._id) === sel.value);
  const opts = () => {
    const s = shift(); if (!s) return [];
    const day = String(s.date).slice(0,10);
    const [sh,sm] = s.startTime.split(':').map(Number); const [eh,em] = s.endTime.split(':').map(Number);
    /* Whole hours only: no half hours anywhere in the swap pickers. */
    const out = []; let t = Math.ceil((sh*60+sm)/60)*60;
    const end = Math.floor((eh*60+em + (eh*60+em <= sh*60+sm ? 1440 : 0))/60)*60;
    for (; t <= end; t += 60) out.push({t, label: pad(Math.floor((t%1440)/60))+':'+pad(t%60)});
    if (!out.length) { const t0 = Math.floor((sh*60+sm)/60)*60; out.push({t:t0, label: pad(Math.floor((t0%1440)/60))+':00'}); }
    return {day, out};
  };
  const build = () => {
    const o = opts(); if (!o.out) return;
    const wrap = document.createElement('div');
    wrap.id = 'v2-hours';
    wrap.innerHTML = '<label>From<select class="fsl" id="v2-from">' + o.out.map(x=>'<option value="'+x.t+'">'+x.label+'</option>').join('') + '</select></label>' +
      '<label>To<select class="fsl" id="v2-to">' + o.out.map(x=>'<option value="'+x.t+'">'+x.label+'</option>').join('') + '</select></label>' +
      '<div class="eqh" id="v2-eq">Pick the hours you are giving away</div>';
    const portion = f.querySelector('#market-portion');
    if (portion) { portion.value = 'partial'; const pl = portion.closest('label'); if (pl) pl.style.display = 'none'; }
    const anchor = st.closest('label');
    anchor.parentNode.insertBefore(wrap, anchor);
    const l1 = st.closest('label'), l2 = en.closest('label');
    l1.style.display = 'none'; l2.style.display = 'none';
    const from = wrap.querySelector('#v2-from'), to = wrap.querySelector('#v2-to');
    from.value = o.out[0].t; to.value = o.out[Math.min(8, o.out.length-1)].t;
    const sync = () => {
      const a = +from.value, b = +to.value;
      const day = o.day;
      const toISO = m => day + 'T' + pad(Math.floor((m%1440)/60)) + ':' + pad(m%60);
      st.value = toISO(a); en.value = toISO(b > a ? b : a+60);
      const dur = (b-a)/60;
      const eq = document.getElementById('v2-eq');
      if (dur > 0) {
        eq.className = 'eqh ok';
        eq.textContent = dur + ' hours out = ' + dur + ' hours back' + (dur % 1 ? '' : ' · equal, will match');
      } else { eq.className = 'eqh bad'; eq.textContent = 'End time must be after start time'; }
      if (typeof marketDuration === 'function') { try { marketDuration(); } catch (_) {} }
    };
    from.onchange = sync; to.onchange = sync; sync();
  };
  build();
  sel.addEventListener('change', () => { f.dataset.v2 = ''; f.querySelector('#v2-hours')?.remove(); decorForm(); });
}

/* ---------- 6. confirm banner on My schedule ---------- */
function confirmBanner(){
  const pg = document.getElementById('pg-shifts'); if (!pg || !window.MARKET_DATA) return;
  const mine = (window.MARKET_DATA.offers||[]).filter(o => o.status === 'Matched' && String(o.owner?._id) === String(ME.id) && !(o.confirmations||[]).some(x => String(x) === String(ME.id)));
  let b = document.getElementById('v2-confirm');
  if (!mine.length) { b?.remove(); return; }
  const o = mine[0]; const p = (window.MARKET_DATA.offers||[]).find(x => String(x._id) === String(o.partner));
  if (!b) { b = document.createElement('div'); b.id = 'v2-confirm'; pg.prepend(b); }
  b.className = 'stale';
  b.innerHTML = svg('alert') + '<div><strong>' + esc(p?.owner?.name || 'A colleague') + ' matched your offer.</strong>' +
    '<div class="wkhint">You give ' + fmtT(o.start) + ' – ' + fmtT(o.end) + '; you get ' + fmtT(p?.start) + ' – ' + fmtT(p?.end) + '. Confirm only if both suit you.</div></div>' +
    '<button class="btn bp" onclick="confirmMarket(\'' + o._id + '\')">Confirm</button><button class="btn" onclick="declineMarket(\'' + o._id + '\')">Decline</button>';
}

/* ---------- 7. bulk linking ---------- */
async function bulkLink(){
  const pg = document.getElementById('pg-team'); if (!pg || pg.dataset.v2) return;
  pg.dataset.v2 = '1';
  try {
    const [peopleArr, users] = await Promise.all([apiRoster(true), api('/users')]);
    const linked = new Set(peopleArr.filter(p => p.linkedUser).map(p => String(p.linkedUser)));
    const roster = peopleArr.filter(p => !p.linkedUser);
    const byName = {};
    roster.forEach(p => { byName[p.name.trim().toLowerCase()] = p; });
    const matches = (users.users||[]).filter(u => u.membership === 'approved' && !linked.has(String(u._id)) && byName[(u.name||'').trim().toLowerCase()])
      .map(u => ({user: u, person: byName[u.name.trim().toLowerCase()]}));
    if (!matches.length) return;
    const card = document.createElement('section');
    card.className = 'card preview-card';
    card.style.padding = '16px';
    card.innerHTML = '<h3 style="margin:0 0 6px">Link accounts in one go</h3>' +
      '<p class="muted" style="margin:0 0 12px">' + matches.length + ' registered account(s) have an exact name match in the imported roster.</p>' +
      '<div id="v2-bulk-list">' + matches.slice(0,8).map(m => '<div class="kv" style="font-size:13px;margin:4px 0">' + esc(m.user.name) + ' · ' + esc(m.user.email) + ' → HR ' + esc(m.person.hrCode||'—') + '</div>').join('') + (matches.length>8?'<div class="muted">and ' + (matches.length-8) + ' more</div>':'') + '</div>' +
      '<button class="btn bp" id="v2-bulk-go" style="margin-top:12px">Link ' + matches.length + ' matching accounts</button>';
    pg.insertBefore(card, pg.firstChild.nextSibling || null);
    card.querySelector('#v2-bulk-go').onclick = async () => {
      if (!confirm('Link ' + matches.length + ' accounts to their roster identity? This approves them and copies their shifts.')) return;
      const btn = card.querySelector('#v2-bulk-go'); btn.disabled = true; btn.textContent = 'Linking…';
      let ok = 0, fail = 0;
      for (const m of matches) {
        try { await api('/team-roster/' + m.person._id + '/link', {method:'POST', body: JSON.stringify({userId: m.user._id, department: m.user.department || ME.department})}); ok++; }
        catch(e) { fail++; }
      }
      toast(fail ? 'error' : 'success', 'Linked ' + ok + ' account(s)' + (fail ? ', ' + fail + ' could not be linked (they may already have shifts).' : '.'));
      card.remove(); pg.dataset.v2 = '';
    };
  } catch(e) {}
}

/* ---------- 8. my-schedule day switcher (mobile) ---------- */
function readyFix(){
  const pg=document.getElementById('pg-shifts'); if(!pg) return;
  const chk=pg.querySelector('.wf-check'); if(!chk) return;
  const hasShifts=!!pg.querySelector('.day-card.has-shift');
  if(hasShifts && /not linked yet/i.test(chk.innerText)){
    chk.innerHTML='<strong>Get ready to swap</strong><ol><li>\u2713 Account approved</li><li>\u2713 Personal schedule available</li><li><button class="btn bp" onclick="go(\'swaps\');marketForm()">Choose shift / hours</button></li></ol>';
  }
}
function daySwitch(){
  const pg = document.getElementById('pg-shifts'); if (!pg) return;
  const cards = [...pg.querySelectorAll('.day-card')];
  if (!cards.length || pg.querySelector('.daysw')) return;
  const sw = document.createElement('div'); sw.className = 'daysw';
  const names = cards.map((c,i) => (c.querySelector('.day-head span')?.textContent || 'Day ' + (i+1)));
  const today = new Date().toLocaleDateString('en-GB',{weekday:'long'});
  let active = Math.max(0, names.findIndex(n => n.trim() === today));
  sw.innerHTML = cards.map((c,i) => '<button data-i="' + i + '" class="' + (i===active?'on':'') + '">' + names[i] + '</button>').join('');
  const box = cards[0].closest('section,.wk,.card,.preview-card') || cards[0].parentNode;
  box.insertBefore(sw, box.firstChild);
  const apply = i => { cards.forEach((c,j) => c.classList.toggle('hide-day', i >= 0 && j !== i)); };
  apply(active);
  sw.querySelectorAll('button').forEach(b => b.onclick = () => {
    sw.querySelectorAll('button').forEach(x => x.classList.remove('on'));
    b.classList.add('on'); active = +b.dataset.i; apply(active);
  });
}

function hideCredit(){
  document.querySelectorAll('.lf,footer,.ft,#ft').forEach(el=>el.style.display='none');
  document.querySelectorAll('div,span,p').forEach(el=>{
    if(el.children.length<4 && /^Designed by\s/i.test(el.textContent.trim()) && el.textContent.length<120) el.style.display='none';
  });
}

/* ---------- wiring ---------- */
function onPage(p){
  icons(); title(); hideCredit();
  if (p === 'teamroster') setTimeout(rosterPage, 60);
  if (p === 'swaps') { setTimeout(() => { offers(); }, 400); setTimeout(offers, 1500); }
  if (p === 'shifts') { setTimeout(() => { confirmBanner(); readyFix(); }, 600); }
  if (p === 'team') { setTimeout(bulkLink, 700); }
}

function hook(){
  if (typeof go === 'function' && !go.__v2) {
    const base = go;
    window.go = function(p){ base(p); setTimeout(() => onPage(p), 30); };
    window.go.__v2 = true;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('.ni'); if (b) setTimeout(() => { icons(); title(); const pg=document.querySelector('.pg.on'); if (pg) onPage(pg.id.replace('pg-','')); }, 120);
  }, true);
  // search box on team schedule
  const s = document.getElementById('team-roster-search');
  if (s && !s.dataset.v2) { s.dataset.v2 = '1'; s.addEventListener('input', () => { if (ROSTER) renderRoster(ROSTER); }); }
  // periodic light refresh of dynamic areas
  setInterval(() => {
    icons();
    if (window.MARKET_DATA && ME && ME.role !== 'manager') offers();
    if (document.getElementById('pg-shifts')?.classList.contains('on')) { confirmBanner(); readyFix(); }
    if (document.getElementById('market-form')) decorForm();
  }, 2000);
}

window.V2 = {
  respond: async function(id){
    const d = window.MARKET_DATA || {}; const o = (d.offers||[]).find(x => String(x._id) === String(id));
    if (!o) return;
    go('swaps');
    await marketForm();
    const dur = o.end - o.start;
    const mine = (window.MARKET_ALL_SHIFTS || []).filter(s => s.status === 'Confirmed' && !['AnnualLeave','SickLeave','Training'].includes(s.type));
    const host = mine.find(s => {
      const day = new Date(String(s.date).slice(0,10) + 'T00:00:00Z').getTime();
      const [sh,sm] = s.startTime.split(':').map(Number), [eh,em] = s.endTime.split(':').map(Number);
      const st = day + (sh*60+sm)*60000, en = day + (eh*60+em)*60000 + (eh*60+em <= sh*60+sm ? 86400000 : 0);
      return st >= o.wantStart && st + dur <= Math.min(en, o.wantEnd);
    });
    if (!host) { toast('info', 'You have no shift inside their window. Pick your own hours below.'); return; }
    const sel = document.getElementById('market-shift'); if (sel) { sel.value = host._id; fillMarketShift(); }
    setTimeout(() => {
      const f = document.getElementById('market-form');
      const wrap = f?.querySelector('#v2-hours');
      if (wrap) {
        const day = String(host.date).slice(0,10);
        const [sh,sm] = host.startTime.split(':').map(Number);
        const a = Math.round((sh*60+sm)/60)*60, b = a + Math.max(60, Math.round((dur/60000)/60)*60);
        const from = wrap.querySelector('#v2-from'), to = wrap.querySelector('#v2-to');
        if (from && to) { from.value = a; to.value = b; to.dispatchEvent(new Event('change')); }
      }
      const st = document.getElementById('market-start'), en = document.getElementById('market-end');
      if (st && en) { st.value = new Date(o.start).toISOString().slice(0,16); en.value = new Date(o.end).toISOString().slice(0,16); }
      const ro = document.querySelector('#wf-return-options .wf-option');
      if (ro) {
        ro.querySelector('.wf-from').value = new Date(o.start).toISOString().slice(0,16);
        ro.querySelector('.wf-until').value = new Date(o.end).toISOString().slice(0,16);
      }
      document.getElementById('market-form')?.scrollIntoView({behavior:'smooth', block:'start'});
      toast('info', 'Prefilled from ' + (o.owner?.name || 'their') + ' offer. Check the hours, then publish.');
    }, 400);
  }
};

/* the older team-schedule renderer asks for a refresh instead of repainting over this view.
   It may hand over the roster it just fetched, so a manager import shows up straight away. */
window.V2.refreshRoster = function(people){
  if (Array.isArray(people)) { ROSTER = people; ROSTER_AT = Date.now(); } else { ROSTER_AT = 0; }
  return rosterPage();
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { hook(); setTimeout(() => onPage(''), 800); });
else { hook(); setTimeout(() => onPage(''), 800); }
})();
