/* design-v3.js — the approved layout: bottom tab bar, My week strip, exchange-first approvals.
   Off unless ?v3=1 or localStorage design_v3=1, so it can be looked at before it becomes the default. */
(() => {
if (window.__V3_LOADED) return; window.__V3_LOADED = true;

const ON = () => location.search.indexOf('v3=1') !== -1 || localStorage.getItem('design_v3') === '1';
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
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d;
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
const cls = s => !s ? 'off' : isLeave(s) ? 'leave' : (s.workMode === 'Office' ? 'office' : 'home');
const hoursOf = s => {
  const [sh, sm] = String(s.s).split(':').map(Number), [eh, em] = String(s.e).split(':').map(Number);
  let m = (eh * 60 + em) - (sh * 60 + sm); if (m <= 0) m += 1440; return Math.round(m / 60 * 10) / 10;
};
const typeName = s => isLeave(s) ? (s.t === 'AnnualLeave' ? 'Annual leave' : s.t === 'SickLeave' ? 'Sick leave' : 'Training') : (s.t || 'Shift');

function renderMyWeek(){
  const host = document.getElementById('v3-week'); if (!host) return;
  const map = byDay(), days = weekDays();
  const total = Object.values(map).reduce((n, a) => n + a.length, 0);
  const hours = Object.values(map).reduce((n, a) => n + a.reduce((m, s) => m + hoursOf(s), 0), 0);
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
    hero = '<div class="v3-hero-card"><div class="hd"><span class="date">' + DAYS[selDate.getDay()].charAt(0) + DAYS[selDate.getDay()].slice(1).toLowerCase() + ' ' + selDate.getDate() + ' ' + MONTHS[selDate.getMonth()] + '</span>' +
      '<span class="v3-pill ' + (s.workMode === 'Office' ? 'office' : '') + '">' + (s.workMode === 'Office' ? 'Office' : s.workMode === 'Home' ? 'Home' : 'Location not set') + '</span></div>' +
      '<div class="v3-big">' + s.s + '<span class="arrow">\u2192</span>' + s.e + '</div>' +
      '<div class="v3-chips"><span class="v3-chip">' + hoursOf(s) + ' h</span><span class="v3-chip">' + typeName(s) + '</span>' + (s.dep ? '<span class="v3-chip">' + s.dep + '</span>' : '') + '</div>' +
      '<div class="v3-actions">' +
        '<button class="v3-btn primary" ' + (canOffer ? '' : 'disabled') + ' data-offer="' + s.id + '">Offer whole shift</button>' +
        '<button class="v3-btn" ' + (canOffer ? '' : 'disabled') + ' data-offer="' + s.id + '">Give hours</button>' +
      '</div></div>';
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
    '<div class="v3-week-head"><div><h1>My week</h1><div class="v3-sub">\u0623\u0633\u0628\u0648\u0639\u064a \u00b7 ' + total + ' shift' + (total === 1 ? '' : 's') + ' \u00b7 ' + hours + ' h</div></div></div>' +
    '<div class="v3-strip">' + strip + '</div>' +
    '<div class="v3-legend"><span><i style="background:var(--v3-blue)"></i>Office</span><span><i style="background:var(--v3-teal)"></i>Home</span><span><i style="background:var(--v3-grey)"></i>Off</span></div>' +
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

function tabs(){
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
  tabs();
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
  setInterval(fixTitle, 1500);
  try { renderMyWeek(); renderApprovals(); mark(); fixTitle(); } catch (e) {}
  document.addEventListener('click', () => setTimeout(mark, 60));
}

if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(install, 400);
else window.addEventListener('load', () => setTimeout(install, 400));
})();
