/* ops.js - three screens that talk to the real server:

   1. Live board   - who is on shift now, the shift leader of each shift, one-tap
                     lateness and no-show marks, and the manager roll-up.
   2. Partial swaps- take part of a colleague's hours in whole hours and give hours
                     back; the poster accepts, counters or declines; both confirm
                     before only the agreed slice moves.
   3. Export       - one file for a period you pick, always two sheets, plus the
                     statistics panel built from the roster and every change.

   Nothing here is sample data: every number comes from /api. */
(() => {
  if (window.__OPS_LOADED) return; window.__OPS_LOADED = true;

  const E = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayLabel = d => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00Z'); return DAY[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
  const hhmm = ms => new Date(ms).toISOString().slice(11, 16);
  const dstr = ms => new Date(ms).toISOString().slice(0, 10);
  const wallStr = ms => new Date(ms).toISOString().slice(0, 13) + ':00';
  const hh = n => Math.round(n * 10) / 10;
  const mins = m => (m >= 60 ? (m / 60) + ' h' : m + ' min');

  /* ---------------- styles ---------------- */
  const style = document.createElement('style');
  style.textContent = `
    #pg-live .op-card,#pg-partial .op-card,#pg-export .op-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:14px;margin:0 0 12px}
    #pg-live .op-h,#pg-partial .op-h,#pg-export .op-h{font-size:14px;font-weight:800;color:#0f2740;margin:0 0 4px}
    #pg-live .op-s,#pg-partial .op-s,#pg-export .op-s{font-size:12px;color:#64748b;margin:0 0 10px}
    #pg-live .op-row,#pg-partial .op-row,#pg-export .op-row{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid #f1f5f9;flex-wrap:wrap}
    #pg-live .op-row:last-child,#pg-partial .op-row:last-child,#pg-export .op-row:last-child{border-bottom:0}
    #pg-live .op-nm,#pg-partial .op-nm,#pg-export .op-nm{font-size:13px;font-weight:700;color:#0f2740}
    #pg-live .op-meta,#pg-partial .op-meta,#pg-export .op-meta{font-size:12px;color:#64748b}
    #pg-live .op-pill,#pg-partial .op-pill,#pg-export .op-pill{display:inline-block;border-radius:99px;padding:2px 9px;font-size:11px;font-weight:700;background:#e6f2f1;color:#0f766e}
    #pg-live .op-pill.warn,#pg-partial .op-pill.warn,#pg-export .op-pill.warn{background:#fef3c7;color:#b45309}
    #pg-live .op-pill.bad,#pg-partial .op-pill.bad,#pg-export .op-pill.bad{background:#fee2e2;color:#b91c1c}
    #pg-live .op-pill.mut,#pg-partial .op-pill.mut,#pg-export .op-pill.mut{background:#f1f5f9;color:#475569}
    #pg-live .op-btn,#pg-partial .op-btn,#pg-export .op-btn{border:1px solid #cbd5e1;background:#fff;color:#0f2740;border-radius:9px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer}
    #pg-live .op-btn.pri,#pg-partial .op-btn.pri,#pg-export .op-btn.pri{background:#0f766e;border-color:#0f766e;color:#fff}
    #pg-live .op-btn.on,#pg-partial .op-btn.on,#pg-export .op-btn.on{background:#0f2740;border-color:#0f2740;color:#fff}
    #pg-live .op-btn.dan,#pg-partial .op-btn.dan{background:#b91c1c;border-color:#b91c1c;color:#fff}
    #pg-live .op-btn:disabled,#pg-partial .op-btn:disabled,#pg-export .op-btn:disabled{opacity:.5;cursor:default}
    #pg-live .op-in,#pg-partial .op-in,#pg-export .op-in{font-size:12px;padding:5px 7px;border:1px solid #cbd5e1;border-radius:8px;color:#0f2740;background:#fff}
    #pg-live .op-err,#pg-partial .op-err,#pg-export .op-err{background:#fee2e2;color:#991b1b;border-radius:10px;padding:9px 11px;font-size:12px;font-weight:600;margin:0 0 10px}
    #pg-live .op-ok,#pg-partial .op-ok,#pg-export .op-ok{background:#dcfce7;color:#166534;border-radius:10px;padding:9px 11px;font-size:12px;font-weight:600;margin:0 0 10px}
    #pg-live .op-tiles,#pg-export .op-tiles{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 10px}
    #pg-live .op-tile,#pg-export .op-tile{flex:1 1 140px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:10px}
    #pg-live .op-tn,#pg-export .op-tn{font-size:22px;font-weight:800;color:#0f2740;line-height:1.1}
    #pg-live .op-tl,#pg-export .op-tl{font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.04em}
    #pg-live table.op-t,#pg-partial table.op-t,#pg-export table.op-t{width:100%;border-collapse:collapse;font-size:12px}
    #pg-live table.op-t th,#pg-partial table.op-t th,#pg-export table.op-t th{text-align:left;color:#64748b;font-size:11px;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid #e2e8f0;padding:6px 5px}
    #pg-live table.op-t td,#pg-partial table.op-t td,#pg-export table.op-t td{border-bottom:1px solid #f1f5f9;padding:6px 5px;color:#0f2740}
    #pg-partial .op-hist{font-size:11px;color:#64748b;border-top:1px dashed #e2e8f0;margin-top:8px;padding-top:6px}
    #pg-partial .op-hist div{padding:2px 0}
    #pg-partial .op-form{background:#f8fafc;border:1px dashed #cbd5e1;border-radius:12px;padding:10px;margin:8px 0 0}
    #pg-partial .op-form label{display:block;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em;margin:8px 0 3px}
    #pg-export .op-scroll{overflow-x:auto}
    #pg-export .op-src{font-weight:700;color:#0f766e}
    #pg-export .op-empty{font-size:12px;color:#64748b;font-style:italic}
    #pg-live .op-notes{margin:6px 0 0;padding:6px 0 0;border-top:1px dashed #e2e8f0;flex-basis:100%}
    #pg-live .op-note{background:#f8fafc;border:1px solid #eef2f6;border-radius:9px;padding:6px 8px;margin:4px 0;font-size:12px;color:#0f2740}
    #pg-live .op-nmeta{font-size:11px;color:#64748b;font-weight:700;margin-bottom:2px}
    #pg-live .op-noteform{margin-top:8px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:12px;padding:10px}
    #pg-live .op-noteform label{display:block;font-size:10.5px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.05em;margin:8px 0 3px}
    #pg-live .op-noteform .op-in{width:100%}
    #pg-live .op-chip{border:1px solid #cbd5e1;border-radius:99px;padding:5px 10px;font-size:11.5px;font-weight:700;color:#334155;background:#fff;cursor:pointer;margin:0 4px 4px 0}
    #pg-live .op-chip.on{background:#0f766e;border-color:#0f766e;color:#fff}
    #pg-live .op-note img{max-width:120px;border-radius:8px;margin-top:6px;display:block}
    #pg-live .op-tl{border-left:2px solid #e2e8f0;margin:6px 0 0 6px;padding-left:14px}
    #pg-live .op-ev{position:relative;padding:0 0 10px}
    #pg-live .op-ev:before{content:'';position:absolute;left:-21px;top:5px;width:9px;height:9px;border-radius:50%;background:#0f766e}
    #pg-live .op-ev.open:before{background:#b91c1c}
    #pg-incidents .op-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:14px;margin:0 0 12px}
    #pg-incidents .op-h{font-size:14px;font-weight:800;color:#0f2740;margin:0 0 4px}
    #pg-incidents .op-s{font-size:12px;color:#64748b;margin:0 0 10px}
    #pg-incidents .op-meta{font-size:12px;color:#64748b}
    #pg-incidents .op-tiles{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 10px}
    #pg-incidents .op-tile{flex:1 1 140px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:10px}
    #pg-incidents .op-tn{font-size:22px;font-weight:800;color:#0f2740;line-height:1.1}
    #pg-incidents .op-tl{font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.04em}
    #pg-incidents table.op-t{width:100%;border-collapse:collapse;font-size:12px}
    #pg-incidents table.op-t th{text-align:left;color:#64748b;font-size:11px;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid #e2e8f0;padding:6px 5px}
    #pg-incidents table.op-t td{border-bottom:1px solid #f1f5f9;padding:6px 5px;color:#0f2740}
    #pg-incidents .op-btn{border:1px solid #cbd5e1;background:#fff;color:#0f2740;border-radius:9px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer}
    #pg-incidents .op-btn.pri{background:#0f766e;border-color:#0f766e;color:#fff}
    #pg-incidents .op-btn.on{background:#0f2740;border-color:#0f2740;color:#fff}
    #pg-incidents .op-pill{display:inline-block;border-radius:99px;padding:2px 9px;font-size:11px;font-weight:700;background:#e6f2f1;color:#0f766e}
    #pg-incidents .op-err{background:#fee2e2;color:#991b1b;border-radius:10px;padding:9px 11px;font-size:12px;font-weight:600;margin:0 0 10px}
  `;
  document.head.appendChild(style);

  /* ---------------- pages and menu ---------------- */
  function makePage(id, title, sub) {
    if (document.getElementById('pg-' + id)) return;
    const anchor = document.getElementById('pg-swaps') || document.getElementById('pg-dash');
    if (!anchor) return;
    const d = document.createElement('div');
    d.className = 'pg';
    d.id = 'pg-' + id;
    d.innerHTML = '<div class="ph" style="padding-top:0"><p style="margin:0">' + E(sub) + '</p></div><div id="ops-' + id + '-body"></div>';
    anchor.parentElement.appendChild(d);
  }
  makePage('live', 'Live board', 'Who is on shift now, the shift leader of each shift, and the marks for today.');
  makePage('partial', 'Partial swaps', 'Take part of a colleague\'s hours and give hours back. Both sides agree before anything moves.');
  makePage('export', 'Export', 'One file for a period you choose, with the roster and every change made in Systo.');
  makePage('incidents', 'Weekly incidents', 'What went wrong this week, how long it stayed open, and which system caused it.');

  const NAV = [
    ['live', 'Live board', '🟢'],
    ['partial', 'Partial swaps', '⇄'],
    ['export', 'Export', '⬇'],
    ['incidents', 'Weekly incidents', '⚠']
  ];
  function makeNavBtn(p, label, icon) {
    const b = document.createElement('button');
    b.className = 'ni';
    b.setAttribute('data-p', p);
    b.setAttribute('data-more', p);
    b.innerHTML = '<span class="nic">' + icon + '</span> ' + label;
    b.onclick = () => go(p);
    return b;
  }
  function placeNav() {
    /* the live board is the first thing in the menu: the whole team opens it to see
       who is on shift, so it sits above Dashboard and the More list does not repeat it */
    const main = document.getElementById('v3-morebox');
    if (main && !main.querySelector('.ni[data-p="live"]')) {
      const dash = main.querySelector('.ni[data-p="dash"]');
      const b = makeNavBtn('live', 'Live board', '🟢');
      if (dash) main.insertBefore(b, dash); else main.appendChild(b);
    }
    NAV.forEach(([p, label, icon]) => {
      if (p === 'live') {
        const quick = document.getElementById('v3-sbquick');
        if (quick && !quick.querySelector('.ni[data-p="live"]')) quick.appendChild(makeNavBtn(p, label, icon));
        return;
      }
      ['v3-morelist', 'v3-sbquick', 'ne', 'nm'].forEach(boxId => {
        const box = document.getElementById(boxId);
        if (!box || box.querySelector('.ni[data-p="' + p + '"]')) return;
        if (p === 'export' && boxId === 'ne') return; /* export is a manager screen */
        const b = makeNavBtn(p, label, icon);
        const cov = box.querySelector('.ni[data-p="cover"]');
        if (cov && cov.nextSibling) box.insertBefore(b, cov.nextSibling); else box.appendChild(b);
      });
    });
  }
  ['v3-morelist', 'v3-sbquick', 'ne', 'nm'].forEach(id => {
    const box = document.getElementById(id);
    if (box && box.parentElement && window.MutationObserver) {
      new MutationObserver(() => placeNav()).observe(box.parentElement, { childList: true });
    }
  });
  placeNav();
  [300, 900, 2000, 4000].forEach(ms => setTimeout(placeNav, ms));
  try {
    if (typeof TITLES === 'object' && TITLES) {
      TITLES['live'] = 'Live board';
      TITLES['partial'] = 'Partial swaps';
      TITLES['export'] = 'Export';
      TITLES['incidents'] = 'Weekly incidents';
    }
  } catch (_) {}

  /* the app's go() does not know these screens, so open them through it and then load */
  try {
    const originalGo = window.go;
    window.go = function (p) {
      originalGo(p);
      if (p === 'live') loadLive();
      if (p === 'partial') loadPartial();
      if (p === 'export') loadExport();
      if (p === 'incidents') loadIncidents();
    };
  } catch (_) {}

  const body = id => document.getElementById('ops-' + id + '-body');
  const meId = () => {
    try { if (typeof ME !== 'undefined' && ME && ME.id) return String(ME.id); } catch (_) {}
    return LIVE && LIVE.me ? LIVE.me.id : '';
  };
  const err = (id, m) => { const b = body(id); if (b) b.innerHTML = '<div class="op-err">' + E(m) + '</div>'; };

  /* ================= LIVE BOARD ================= */
  let LIVE = null, ROLL = null, BUSY = false;
  const LEADER_EDIT = {};

  async function loadLive() {
    const b = body('live'); if (!b) return;
    b.innerHTML = '<div class="op-s">Loading the board…</div>';
    try {
      LIVE = await api('/ops/live');
      renderLive();
      if (LIVE.isManager) {
        try { ROLL = await api('/ops/rollup'); renderLive(); } catch (e) { /* roll-up is extra */ }
      }
    } catch (e) { err('live', e.message); }
  }

  function markRow(s) {
    if (!s.canMark) return '';
    if (s.mark) {
      const label = s.mark.kind === 'noshow' ? 'No-show' : 'Late ' + mins(s.mark.minutes);
      return '<span class="op-pill ' + (s.mark.kind === 'noshow' ? 'bad' : 'warn') + '">' + E(label) + '</span>' +
        '<span class="op-meta">by ' + E(s.mark.by) + '</span>' +
        '<button class="op-btn" onclick="opsUndoMark(\'' + s.mark.id + '\')">Undo</button>';
    }
    return '<span class="op-meta">Mark:</span>' +
      [15, 30, 60, 120].map(m => '<button class="op-btn" onclick="opsMark(\'' + s.id + '\',\'late\',' + m + ')">' + (m < 60 ? m + 'm' : (m / 60) + 'h') + '</button>').join('') +
      '<button class="op-btn" onclick="opsMarkMore(\'' + s.id + '\')">Other…</button>' +
      '<button class="op-btn dan" onclick="opsMark(\'' + s.id + '\',\'noshow\',0)">Did not come</button>';
  }

  /* The leader is shown as a name. The list of people only appears when the
     manager or the leader asks for it, so a long day of shifts stays readable. */
  function leaderCell(s) {
    const lead = s.leader
      ? '<span class="op-meta">Leader:</span> <span class="op-pill">' + E(s.leader.name) + '</span>'
      : '<span class="op-pill mut">No leader set</span>';
    if (!s.canMark) return lead;
    if (LEADER_EDIT[s.id]) {
      const opts = (LIVE.team || []).map(u => '<option value="' + E(u.id) + '"' + (s.leader && s.leader.id === u.id ? ' selected' : '') + '>' + E(u.name) + '</option>').join('');
      return lead + ' <select class="op-in" id="lead-' + s.id + '">' + opts + '</select>' +
        '<button class="op-btn pri" onclick="opsSetLeader(\'' + s.id + '\')">Save leader</button>' +
        '<button class="op-btn" onclick="opsEditLeader(\'' + s.id + '\')">Cancel</button>';
    }
    return lead + ' <button class="op-btn pri" style="font-size:12.5px;padding:6px 12px" onclick="opsEditLeader(\'' + s.id + '\')">' +
      (s.leader ? 'Change leader' : 'Set leader') + '</button>';
  }

  /* Incidents on a shift: the whole team reads them, the shift leader and the manager
     write and resolve them, an open one carries over to the next shift, and the export
     gets one row per incident in the same nine columns. */
  const NOTES_VISIBLE = true;
  const NOTE_OPEN = {};
  const NOTE_DRAFT = {};
  let HANDOVER = null;

  const CATS = ['System outage', 'Outlook', 'Lag', 'Staff issue', 'Shift handover', 'Other'];
  const clock = ms => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const dt = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function noteLine(n, s) {
    const mine = n.mine || LIVE.isManager;
    const status = n.status === 'resolved'
      ? '<span class="op-pill" style="background:#dcfce7;color:#166534">Resolved ' + E(n.until ? clock(n.until) : '') + '</span>'
      : '<span class="op-pill bad">Open</span>';
    return '<div class="op-note op-ev' + (n.status === 'open' ? ' open' : '') + '">' +
      '<div class="op-nmeta">' + E(clock(n.at)) + ' · ' + E(n.by) + ' ' + status +
      ' <span class="op-pill">' + E(n.category) + '</span>' + (n.urgent ? ' <span class="op-pill bad">Urgent</span>' : '') +
      (n.carriedFrom ? ' <span class="op-pill warn">carried over from ' + E(n.carriedFrom) + '</span>' : '') + '</div>' +
      '<div>' + E(n.text) + '</div>' +
      (n.action ? '<div class="op-meta" style="margin-top:3px"><b>Action:</b> ' + E(n.action) + '</div>' : '') +
      (n.photo ? '<img src="' + E(n.photo) + '" alt="photo on this note">' : '') +
      (mine ? '<div style="margin-top:5px">' +
        (n.status === 'open' && s.canNote ? '<button class="op-btn pri" onclick="opsResolveNote(\'' + s.id + '\',\'' + n.id + '\')">Mark resolved</button> ' : '') +
        '<button class="op-btn" onclick="opsEditNote(\'' + s.id + '\',\'' + n.id + '\')">Edit</button> <button class="op-btn" onclick="opsDeleteNote(\'' + s.id + '\',\'' + n.id + '\')">Delete</button>' +
        '</div>' : '') +
      '</div>';
  }

  function composer(s) {
    const d = NOTE_DRAFT[s.id] || {};
    const now = new Date();
    const hhmmNow = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const chips = CATS.map(c => '<button type="button" class="op-chip' + ((d.category || 'Other') === c ? ' on' : '') + '" onclick="opsPickCat(\'' + s.id + '\',\'' + c + '\')">' + E(c) + '</button>').join('');
    return '<div class="op-noteform">' +
      '<label>Category</label><div>' + chips + '</div>' +
      '<label>What happened</label><input class="op-in" id="note-' + s.id + '" placeholder="Queue down, no access since 23:10" value="' + E(d.text || '') + '">' +
      '<label>What I did about it</label><input class="op-in" id="noteact-' + s.id + '" placeholder="IT ticket 4482, paper approvals" value="' + E(d.action || '') + '">' +
      '<label>Time it happened · until (leave empty while it is still open)</label>' +
      '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
        '<input class="op-in" type="time" id="noteat-' + s.id + '" value="' + E(d.from || hhmmNow) + '" style="width:110px">' +
        '<span class="op-meta">until</span>' +
        '<input class="op-in" type="time" id="noteuntil-' + s.id + '" value="' + E(d.until || '') + '" style="width:110px">' +
        '<label style="display:inline-flex;gap:5px;align-items:center;margin:0"><input type="checkbox" id="noteurgent-' + s.id + '"' + (d.urgent ? ' checked' : '') + '> <span class="op-meta">Urgent</span></label>' +
      '</div>' +
      '<label>Photo (optional)</label><input class="op-in" type="file" accept="image/*" id="notephoto-' + s.id + '" onchange="opsPhoto(\'' + s.id + '\')">' +
      (d.photo ? '<img src="' + E(d.photo) + '" alt="attached">' : '') +
      '<div style="margin-top:10px"><button class="op-btn pri" onclick="opsAddNote(\'' + s.id + '\')">Save · stays open</button> ' +
      '<button class="op-btn" onclick="opsCloseComposer(\'' + s.id + '\')">Cancel</button></div>' +
      '</div>';
  }

  function notesBlock(s) {
    if (!NOTES_VISIBLE) return '';
    const carried = (s.carried || []).map(n => noteLine(n, s)).join('');
    const list = (s.notes || []).map(n => noteLine(n, s)).join('');
    const body = '<div class="op-tl">' + (list || '<div class="op-meta">No incidents on this shift yet.</div>') + '</div>';
    const add = s.canNote
      ? (NOTE_OPEN[s.id] ? composer(s) : '<div style="margin-top:8px"><button class="op-btn pri" onclick="opsOpenComposer(\'' + s.id + '\')">Add incident</button> <button class="op-btn" onclick="opsHandover(\'' + s.id + '\')">End shift · handover</button></div>')
      : '';
    return '<div class="op-notes">' +
      (carried ? '<div class="op-meta" style="font-weight:800;margin-bottom:4px">Carried over from the previous shift</div><div class="op-tl">' + carried + '</div>' : '') +
      '<div class="op-meta" style="font-weight:800;margin:6px 0 2px">Incidents on this shift</div>' + body + add + '</div>';
  }

  window.opsOpenComposer = function (id) { NOTE_OPEN[id] = true; NOTE_DRAFT[id] = NOTE_DRAFT[id] || {}; renderLive(); };
  window.opsCloseComposer = function (id) { NOTE_OPEN[id] = false; NOTE_DRAFT[id] = {}; renderLive(); };
  window.opsPickCat = function (id, c) {
    const box = document.getElementById('note-' + id);
    NOTE_DRAFT[id] = Object.assign({}, NOTE_DRAFT[id], { category: c, text: box ? box.value : (NOTE_DRAFT[id] || {}).text });
    renderLive();
  };
  window.opsPhoto = function (id) {
    const input = document.getElementById('notephoto-' + id);
    const file = input && input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      const img = new Image();
      img.onload = function () {
        const max = 800;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        NOTE_DRAFT[id] = Object.assign({}, NOTE_DRAFT[id], { photo: cv.toDataURL('image/jpeg', 0.7) });
        renderLive();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };
  function timeToday(v) {
    if (!v) return null;
    const d = new Date();
    const p = String(v).split(':').map(Number);
    d.setHours(p[0] || 0, p[1] || 0, 0, 0);
    return d.toISOString();
  }

  window.opsAddNote = async function (shiftId) {
    const text = (document.getElementById('note-' + shiftId) || {}).value || '';
    if (!text.trim()) { alert('Say what happened first.'); return; }
    const body = {
      shiftId,
      category: (NOTE_DRAFT[shiftId] || {}).category || 'Other',
      text: text.trim(),
      action: (document.getElementById('noteact-' + shiftId) || {}).value || '',
      from: (document.getElementById('noteat-' + shiftId) || {}).value || '',
      until: (document.getElementById('noteuntil-' + shiftId) || {}).value || '',
      urgent: !!(document.getElementById('noteurgent-' + shiftId) || {}).checked,
      photo: (NOTE_DRAFT[shiftId] || {}).photo || ''
    };
    try { await api('/ops/live/note', { method: 'POST', body: JSON.stringify(body) }); NOTE_OPEN[shiftId] = false; NOTE_DRAFT[shiftId] = {}; await loadLive(); }
    catch (e) { alert(e.message); }
  };
  window.opsResolveNote = async function (shiftId, noteId) {
    try { await api('/ops/live/note/' + shiftId + '/' + noteId + '/resolve', { method: 'POST', body: JSON.stringify({}) }); await loadLive(); }
    catch (e) { alert(e.message); }
  };
  window.opsEditNote = async function (shiftId, noteId) {
    const v = window.prompt('Change the note text:');
    if (v === null) return;
    try { await api('/ops/live/note/' + shiftId + '/' + noteId, { method: 'PATCH', body: JSON.stringify({ text: v }) }); await loadLive(); }
    catch (e) { alert(e.message); }
  };
  window.opsDeleteNote = async function (shiftId, noteId) {
    if (!confirm('Delete this note?')) return;
    try { await api('/ops/live/note/' + shiftId + '/' + noteId, { method: 'DELETE' }); await loadLive(); }
    catch (e) { alert(e.message); }
  };

  /* ---- end of shift handover ---- */
  window.opsHandover = async function (shiftId) {
    try { HANDOVER = await api('/ops/handover?shiftId=' + shiftId); renderLive(); }
    catch (e) { alert(e.message); }
  };
  window.opsCloseHandover = function () { HANDOVER = null; renderLive(); };

  function handoverCard() {
    const h = HANDOVER;
    if (!h) return '';
    const c = h.counts;
    return '<div class="op-card" style="border-color:#0f766e">' +
      '<div class="op-h">End of shift · ' + E(dayLabel(h.shift.date)) + ' · ' + E(h.shift.startTime) + '–' + E(h.shift.endTime) + '</div>' +
      '<div class="op-s">' + E(String(h.shift.department || '').charAt(0).toUpperCase() + String(h.shift.department || '').slice(1)) + ' · the handover the next leader starts from.</div>' +
      '<div class="op-tiles">' +
      '<div class="op-tile"><div class="op-tn">' + c.late + '</div><div class="op-tl">Late</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + c.absent + '</div><div class="op-tl">Absent</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + c.incidents + '</div><div class="op-tl">Incidents</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + c.swaps + '</div><div class="op-tl">Swaps</div></div>' +
      '</div>' +
      '<div class="op-h" style="margin-top:12px">Who was late or absent</div>' +
      (h.late.length || h.absent.length
        ? '<table class="op-t"><tr><th>Person</th><th>What</th><th>Detail</th></tr>' +
          h.late.map(x => '<tr><td>' + E(x.name) + '</td><td>Late</td><td>' + E(mins(x.minutes)) + '</td></tr>').join('') +
          h.absent.map(x => '<tr><td>' + E(x.name) + '</td><td>Absent</td><td>did not come</td></tr>').join('') + '</table>'
        : '<div class="op-meta">Nobody was late and nobody was absent.</div>') +
      '<div class="op-h" style="margin-top:12px">Incidents this shift</div>' +
      (h.incidents.length
        ? '<table class="op-t"><tr><th>Time</th><th>Category</th><th>What happened</th><th>Status</th></tr>' +
          h.incidents.map(i => '<tr><td>' + E(clock(i.at)) + '</td><td>' + E(i.category) + '</td><td>' + E(i.text) + (i.action ? ' · ' + E(i.action) : '') + '</td><td>' +
            (i.status === 'resolved' ? 'Resolved ' + E(i.until ? clock(i.until) : '') : '<span class="op-pill bad">Open</span>') + '</td></tr>').join('') + '</table>'
        : '<div class="op-meta">No incidents written on this shift.</div>') +
      '<div class="op-h" style="margin-top:12px">Swaps that happened</div>' +
      (h.swaps.length
        ? '<div class="op-s">' + h.swaps.map(x => E(x.owner) + ' and ' + E(x.claimant) + ': ' + x.take + ' h one way, ' + x.give + ' h back.').join(' ') + '</div>'
        : '<div class="op-meta">No swaps on this shift.</div>') +
      '<div class="op-h" style="margin-top:12px">Open items going forward</div>' +
      (h.openItems.length
        ? h.openItems.map((x, i) => '<div class="op-s">' + (i + 1) + ' · ' + E(x.category) + ' from ' + E(x.from) + ' · ' + E(x.text) + (x.action ? ' (action: ' + E(x.action) + ')' : '') + '</div>').join('')
        : '<div class="op-meta">Nothing carried over.</div>') +
      '<div style="margin-top:12px"><button class="op-btn" onclick="opsCloseHandover()">Close the summary</button></div>' +
      '</div>';
  }

  function shiftRow(s, showMark) {
    return '<div class="op-row">' +
      '<div style="min-width:150px"><div class="op-nm">' + E(s.name) + (s.mine ? ' <span class="op-pill mut">you</span>' : '') + '</div>' +
      '<div class="op-meta">' + E(dayLabel(s.date)) + ' · ' + E(s.startTime) + '–' + E(s.endTime) + ' · ' + E(s.hours) + ' h · ' + E(s.type) + '</div></div>' +
      '<div style="flex:1"></div>' +
      '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
        ((s.openCount || 0) > 0 ? '<span class="op-pill bad">' + s.openCount + ' open incident' + (s.openCount > 1 ? 's' : '') + '</span>' : '') +
        ((s.carried || []).length ? '<span class="op-pill warn">' + s.carried.length + ' carried over</span>' : '') +
        leaderCell(s) + (showMark ? markRow(s) : '') + '</div>' +
      notesBlock(s) +
      '</div>';
  }

  function renderLive() {
    const b = body('live'); if (!b || !LIVE) return;
    const now = LIVE.shifts.filter(s => s.onNow);
    const later = LIVE.shifts.filter(s => s.upcoming);
    const done = LIVE.shifts.filter(s => s.ended);
    const clock = new Date(LIVE.now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    let html = '';
    html += '<div class="op-card"><div class="op-h">' + E(LIVE.department) + ' · ' + E(dayLabel(LIVE.today)) + ' · ' + E(clock) + ' Cairo</div>' +
      '<div class="op-s">' + (LIVE.isManager ? 'You are the manager: you can mark any shift and set any shift leader.' : 'You can mark a shift only if you are its shift leader.') +
      ' <button class="op-btn" onclick="opsLoadLive()">Refresh</button></div>';
    html += '<div class="op-h" style="margin-top:6px">On shift now</div>';
    html += now.length ? now.map(s => shiftRow(s, true)).join('') : '<div class="op-empty" style="font-size:12px;color:#64748b">Nobody is on shift at this minute.</div>';
    html += '</div>';
    html += handoverCard();

    if (later.length) {
      html += '<div class="op-card"><div class="op-h">Starting later today</div>' + later.map(s => shiftRow(s, true)).join('') + '</div>';
    }
    if (done.length) {
      html += '<div class="op-card"><div class="op-h">Finished earlier</div><div class="op-s">Mark someone here if they were late or did not come.</div>' + done.map(s => shiftRow(s, true)).join('') + '</div>';
    }

    if (LIVE.isManager && ROLL) {
      html += '<div class="op-card"><div class="op-h">Manager roll-up</div>' +
        '<div class="op-s">Counts only. No score, no ranking, no strike list.</div>' +
        '<div class="op-tiles">' +
        '<div class="op-tile"><div class="op-tn">' + ROLL.totals.lateToday + '</div><div class="op-tl">Late today</div></div>' +
        '<div class="op-tile"><div class="op-tn">' + ROLL.totals.noshowToday + '</div><div class="op-tl">No-shows today</div></div>' +
        '<div class="op-tile"><div class="op-tn">' + ROLL.totals.lateMonth + '</div><div class="op-tl">Late this month</div></div>' +
        '<div class="op-tile"><div class="op-tn">' + ROLL.totals.noshowMonth + '</div><div class="op-tl">No-shows this month</div></div>' +
        '</div>';
      html += '<div class="op-h" style="margin-top:12px">Shift by shift today</div><div class="op-scroll" style="overflow-x:auto"><table class="op-t"><tr><th>Person</th><th>Shift</th><th>Shift leader</th><th>Mark</th></tr>' +
        (ROLL.shiftsToday.length ? ROLL.shiftsToday.map(r => '<tr><td>' + E(r.name) + '</td><td>' + E(r.startTime) + '–' + E(r.endTime) + '</td><td>' + E(r.leader || '—') + '</td><td>' +
          (r.mark ? (r.mark.kind === 'noshow' ? 'No-show' : 'Late ' + mins(r.mark.minutes)) : '—') + '</td></tr>').join('') : '<tr><td colspan="4">No shifts today.</td></tr>') +
        '</table></div>';
      html += '<div class="op-h" style="margin-top:12px">This month, per person</div><div class="op-scroll" style="overflow-x:auto"><table class="op-t"><tr><th>Person</th><th>Late</th><th>Minutes late</th><th>No-shows</th></tr>' +
        (ROLL.people.length ? ROLL.people.map(p => '<tr><td>' + E(p.name) + '</td><td>' + p.lateCount + '</td><td>' + p.lateMinutes + '</td><td>' + p.noshowCount + '</td></tr>').join('') : '<tr><td colspan="4">No marks this month.</td></tr>') +
        '</table></div>';
      html += '<div class="op-s" style="margin-top:10px">A mark is visible only to the shift leader of that shift and to the manager. The person marked never sees it.</div>';
      html += '</div>';
    }
    b.innerHTML = html;
  }

  window.opsLoadLive = loadLive;
  window.opsMark = async function (shiftId, kind, minutes) {
    if (BUSY) return; BUSY = true;
    try {
      await api('/ops/live/mark', { method: 'POST', body: JSON.stringify({ shiftId, kind, minutes }) });
      BUSY = false; await loadLive();
    } catch (e) { BUSY = false; alert(e.message); }
  };
  window.opsMarkMore = function (shiftId) {
    const v = window.prompt('How many minutes late? (whole minutes, up to 720)', '180');
    if (v === null) return;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 5 || n > 720) { alert('Enter a number of minutes between 5 and 720.'); return; }
    window.opsMark(shiftId, 'late', Math.round(n));
  };
  window.opsUndoMark = async function (id) {
    if (!confirm('Remove this mark?')) return;
    try { await api('/ops/live/mark/' + id, { method: 'DELETE' }); await loadLive(); } catch (e) { alert(e.message); }
  };
  window.opsEditLeader = function (shiftId) { LEADER_EDIT[shiftId] = !LEADER_EDIT[shiftId]; renderLive(); };
  window.opsSetLeader = async function (shiftId) {
    const sel = document.getElementById('lead-' + shiftId);
    if (!sel) return;
    try { await api('/ops/live/leader', { method: 'POST', body: JSON.stringify({ shiftId, userId: sel.value }) }); await loadLive(); } catch (e) { alert(e.message); }
  };

  /* ================= PARTIAL SWAPS ================= */
  let PART = { offers: [], claims: [], shifts: [], openForm: null, counter: null };

  async function loadPartial() {
    const b = body('partial'); if (!b) return;
    b.innerHTML = '<div class="op-s">Loading…</div>';
    try {
      const today = dstr(Date.now());
      const to = dstr(Date.now() + 45 * 86400000);
      const [mk, mine, sh] = await Promise.all([
        api('/market'),
        api('/market/claims/mine'),
        api('/shifts?from=' + today + '&to=' + to)
      ]);
      PART.offers = (mk.offers || []).filter(o => o.status === 'Open');
      PART.claims = mine.claims || [];
      PART.shifts = (sh.shifts || []).filter(s => s.status === 'Confirmed' && !['AnnualLeave', 'SickLeave'].includes(s.type));
      renderPartial();
    } catch (e) { err('partial', e.message); }
  }

  function hourOptions(from, to, sel) {
    let out = '';
    for (let t = from; t <= to; t += 3600000) out += '<option value="' + wallStr(t) + '"' + (wallStr(t) === sel ? ' selected' : '') + '>' + hhmm(t) + '</option>';
    return out;
  }

  function offerCard(o) {
    const ownerName = (o.owner && o.owner.name) || 'Colleague';
    const open = PART.openForm === o._id;
    let html = '<div class="op-card"><div class="op-row" style="border-bottom:0">' +
      '<div><div class="op-nm">' + E(ownerName) + '</div>' +
      '<div class="op-meta">' + E(dayLabel(dstr(o.start))) + ' · ' + E(hhmm(o.start)) + '–' + E(hhmm(o.end)) + ' · ' + Math.round((o.end - o.start) / 3600000 * 10) / 10 + ' h offered</div></div>' +
      '<div style="flex:1"></div>' +
      '<span class="op-pill">' + E(o.status) + '</span>' +
      (open ? '<button class="op-btn" onclick="opsCloseForm()">Cancel</button>' : '<button class="op-btn pri" onclick="opsOpenForm(\'' + o._id + '\')">Take part of it</button>') +
      '</div>';
    if (open) html += claimForm(o);
    html += '</div>';
    return html;
  }

  function claimForm(o) {
    const shifts = PART.shifts.map(s => '<option value="' + E(s._id) + '" data-start="' + E(dstr(new Date(s.date).getTime()) + 'T' + s.startTime) + '" data-end="' + E(dstr(new Date(s.date).getTime()) + 'T' + s.endTime) + '">' +
      E(dayLabel(dstr(new Date(s.date).getTime()))) + ' ' + E(s.startTime) + '–' + E(s.endTime) + '</option>').join('');
    return '<div class="op-form">' +
      '<div class="op-s" style="margin:0">Step 1: the hours you take. Step 2: your own hours you give back.</div>' +
      '<label>I take, from</label><select class="op-in" id="pf-take-from">' + hourOptions(o.start, o.end - 3600000, wallStr(o.start)) + '</select>' +
      '<label>I take, until</label><select class="op-in" id="pf-take-to">' + hourOptions(o.start + 3600000, o.end, wallStr(Math.min(o.start + 3600000, o.end))) + '</select>' +
      '<label>From my own shift</label><select class="op-in" id="pf-shift" onchange="opsGiveRange()">' + (shifts || '<option value="">No confirmed shift in the next 45 days</option>') + '</select>' +
      '<label>I give back, from</label><select class="op-in" id="pf-give-from"></select>' +
      '<label>I give back, until</label><select class="op-in" id="pf-give-to"></select>' +
      '<label>Note for them (optional)</label><input class="op-in" id="pf-note" style="width:100%" maxlength="200" placeholder="For example: I can do Tuesday morning instead">' +
      '<div style="margin-top:10px"><button class="op-btn pri" onclick="opsPropose(\'' + o._id + '\')">Send the proposal</button></div>' +
      '</div>';
  }

  window.opsOpenForm = function (id) { PART.openForm = id; renderPartial(); setTimeout(() => { try { window.opsGiveRange(); } catch (e) {} }, 30); };
  window.opsCloseForm = function () { PART.openForm = null; PART.counter = null; renderPartial(); };
  window.opsGiveRange = function (prefix) {
    const p = prefix || 'pf';
    const sel = document.getElementById(p + '-shift');
    if (!sel || !sel.value) return;
    const opt = sel.options[sel.selectedIndex];
    const start = Date.parse(opt.getAttribute('data-start') + ':00Z');
    let end = Date.parse(opt.getAttribute('data-end') + ':00Z');
    if (end <= start) end += 86400000;
    const f = document.getElementById(p + '-give-from'), t = document.getElementById(p + '-give-to');
    if (!f || !t) return;
    f.innerHTML = hourOptions(start, end - 3600000, wallStr(start));
    t.innerHTML = hourOptions(start + 3600000, end, wallStr(Math.min(start + 3600000, end)));
  };

  window.opsPropose = async function (offerId) {
    const takeStart = document.getElementById('pf-take-from').value;
    const takeEnd = document.getElementById('pf-take-to').value;
    const shift = document.getElementById('pf-shift').value;
    const giveStart = document.getElementById('pf-give-from').value;
    const giveEnd = document.getElementById('pf-give-to').value;
    const note = document.getElementById('pf-note').value;
    if (!shift) { alert('Pick the shift you give hours from.'); return; }
    try {
      await api('/market/claims', { method: 'POST', body: JSON.stringify({ offerId, takeStart, takeEnd, giveStart, giveEnd, claimantShiftId: shift, note }) });
      PART.openForm = null;
      await loadPartial();
    } catch (e) { alert(e.message); }
  };

  function claimCard(c) {
    const iConfirmed = (c.confirmations || []).some(x => String(x) === meId());
    const other = c.isOwner ? c.claimant : c.owner;
    const statusPill = { Proposed: 'mut', Countered: 'warn', Agreed: 'warn', Completed: '', Declined: 'mut', Withdrawn: 'mut' }[c.status] || 'mut';
    /* Agreed is not the same as done: while one side waits, the card says who it
       is waiting for rather than wearing a badge that reads like it is settled. */
    const statusText = c.status === 'Agreed'
      ? (iConfirmed ? 'Waiting for ' + other + ' to confirm' : 'Agreed - confirm your side')
      : c.status;
    let html = '<div class="op-card"><div class="op-row" style="border-bottom:0">' +
      '<div><div class="op-nm">' + (c.isOwner ? 'Your offer · ' + E(other) + ' wants part of it' : 'You asked ' + E(c.owner) + ' for part of their shift') + '</div>' +
      '<div class="op-meta">You take ' + c.take.hours + ' h (' + E(hhmm(c.take.start)) + '–' + E(hhmm(c.take.end)) + ' on ' + E(dayLabel(dstr(c.take.start))) + ') · you give ' + c.give.hours + ' h (' + E(hhmm(c.give.start)) + '–' + E(hhmm(c.give.end)) + ' on ' + E(dayLabel(dstr(c.give.start))) + ')</div></div>' +
      '<div style="flex:1"></div><span class="op-pill ' + statusPill + '">' + E(statusText) + '</span></div>';

    if (c.impact && c.impact.length) {
      html += '<div class="op-meta" style="margin:2px 0 6px">' + c.impact.map(r => E(r.user === meId() ? 'Your week' : 'Their week') + ': ' + r.before + ' h → ' + r.after + ' h' + (r.under43 ? ' <span class="op-pill warn">under 43 h, warning only</span>' : '')).join(' · ') + '</div>';
    }

    const myTurn = (c.turn === 'owner' && c.isOwner) || (c.turn === 'claimant' && c.mine);
    const live = ['Proposed', 'Countered', 'Agreed'].includes(c.status);

    if (live) {
      if (c.status === 'Agreed') {
        html += iConfirmed ? '<div class="op-s" style="margin:0">You confirmed. Waiting for ' + E(other) + ' to confirm - the roster moves when they do.</div>'
          : '<button class="op-btn pri" onclick="opsClaim(\'' + c.id + '\',\'confirm\')">Confirm and move the hours</button> ';
      } else if (myTurn) {
        html += '<button class="op-btn pri" onclick="opsClaim(\'' + c.id + '\',\'accept\')">Accept</button> ' +
          '<button class="op-btn" onclick="opsCounterOpen(\'' + c.id + '\')">Counter</button> ' +
          '<button class="op-btn dan" onclick="opsClaim(\'' + c.id + '\',\'decline\')">Decline</button> ';
      } else {
        html += '<div class="op-s" style="margin:0">Waiting for the other side to answer.</div>';
      }
      if (c.mine) html += ' <button class="op-btn" onclick="opsClaim(\'' + c.id + '\',\'withdraw\')">Withdraw</button>';
    }

    if (PART.counter === c.id) html += counterForm(c);
    if (c.history && c.history.length) {
      html += '<div class="op-hist">' + c.history.slice(-6).map(h => '<div>' + E(new Date(h.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + ' · ' + E(h.by) + ' ' + E(h.action) +
        (h.takeStart ? ' (' + hhmm(h.takeStart) + '–' + hhmm(h.takeEnd) + ' for ' + hhmm(h.giveStart) + '–' + hhmm(h.giveEnd) + ' back)' : '') + (h.note ? ' — ' + E(h.note) : '') + '</div>').join('') + '</div>';
    }
    html += '</div>';
    return html;
  }

  function counterForm(c) {
    const b = c.bounds || {};
    const os = b.offerStart || c.take.start, oe = b.offerEnd || c.take.end;
    const ss = b.shiftStart || c.give.start, se = b.shiftEnd || c.give.end;
    return '<div class="op-form">' +
      '<div class="op-s" style="margin:0">Change either side of the trade, then send it back.</div>' +
      '<label>They take, from</label><select class="op-in" id="ct-take-from">' + hourOptions(os, oe - 3600000, wallStr(c.take.start)) + '</select>' +
      '<label>They take, until</label><select class="op-in" id="ct-take-to">' + hourOptions(os + 3600000, oe, wallStr(c.take.end)) + '</select>' +
      '<label>You get back, from</label><select class="op-in" id="ct-give-from">' + hourOptions(ss, se - 3600000, wallStr(c.give.start)) + '</select>' +
      '<label>You get back, until</label><select class="op-in" id="ct-give-to">' + hourOptions(ss + 3600000, se, wallStr(c.give.end)) + '</select>' +
      '<div style="margin-top:10px"><button class="op-btn pri" onclick="opsCounterSend(\'' + c.id + '\')">Send the counter</button> ' +
      '<button class="op-btn" onclick="opsCounterOpen(\'' + c.id + '\')">Cancel</button></div></div>';
  }

  window.opsCounterOpen = function (id) { PART.counter = PART.counter === id ? null : id; renderPartial(); };
  window.opsCounterSend = async function (id) {
    const body = {
      takeStart: document.getElementById('ct-take-from').value,
      takeEnd: document.getElementById('ct-take-to').value,
      giveStart: document.getElementById('ct-give-from').value,
      giveEnd: document.getElementById('ct-give-to').value
    };
    try { await api('/market/claims/' + id + '/counter', { method: 'POST', body: JSON.stringify(body) }); PART.counter = null; await loadPartial(); }
    catch (e) { alert(e.message); }
  };
  window.opsClaim = async function (id, what) {
    if (what === 'decline' && !confirm('Decline this claim?')) return;
    if (what === 'withdraw' && !confirm('Withdraw your claim?')) return;
    try { await api('/market/claims/' + id + '/' + what, { method: 'POST', body: JSON.stringify({}) }); await loadPartial(); }
    catch (e) { alert(e.message); }
  };

  function renderPartial() {
    const b = body('partial'); if (!b) return;
    let html = '';
    html += '<div class="op-card"><div class="op-h">Open offers in your department</div>' +
      '<div class="op-s">Take any whole hours inside the offer. You name the hours you give back; the poster accepts, counters or declines.</div>';
    html += PART.offers.length ? PART.offers.map(offerCard).join('') : '<div class="op-empty">No open offers right now.</div>';
    html += '</div>';
    html += '<div class="op-card"><div class="op-h">Your negotiations</div>' +
      '<div class="op-s">Nothing moves on the roster until both sides confirm.</div>';
    html += PART.claims.length ? PART.claims.map(claimCard).join('') : '<div class="op-empty">No claims yet.</div>';
    html += '</div>';
    b.innerHTML = html;
  }

  /* ================= EXPORT AND STATISTICS ================= */
  let EXP = { period: 'this_week', from: '', to: '', data: null };

  async function loadExport() {
    const b = body('export'); if (!b) return;
    if (!EXP.data) { b.innerHTML = '<div class="op-s">Loading…</div>'; }
    await runPreview();
  }

  function exportQuery() {
    let q = 'period=' + encodeURIComponent(EXP.period);
    if (EXP.period === 'custom') q += '&from=' + encodeURIComponent(EXP.from) + '&to=' + encodeURIComponent(EXP.to);
    return q;
  }

  window.opsPeriod = function (p) {
    EXP.period = p;
    if (p === 'custom' && (!EXP.from || !EXP.to)) {
      /* nothing to fetch yet: show the two dates and wait for them */
      const b = body('export');
      if (b) b.innerHTML = periodBar() + '<div class="op-card"><div class="op-s">Pick the from and to dates, then press "Use these dates".</div></div>';
      return;
    }
    EXP.data = null;
    loadExport();
  };
  window.opsCustom = function () {
    EXP.period = 'custom';
    EXP.from = document.getElementById('ex-from').value;
    EXP.to = document.getElementById('ex-to').value;
    loadExport();
  };

  async function runPreview() {
    const b = body('export'); if (!b) return;
    try {
      const d = await api('/ops/export/preview?' + exportQuery());
      EXP.data = d;
      renderExport();
    } catch (e) {
      b.innerHTML = periodBar() + '<div class="op-err">' + E(e.message) + '</div>';
    }
  }

  function periodBar() {
    const btn = (p, label) => '<button class="op-btn' + (EXP.period === p ? ' on' : '') + '" onclick="opsPeriod(\'' + p + '\')">' + label + '</button>';
    return '<div class="op-card"><div class="op-h">Export period</div>' +
      '<div class="op-s">One choice, then one file. Weeks run Sunday to Saturday, the same as the roster.</div>' +
      '<div>' + btn('this_week', 'This week') + ' ' + btn('last_week', 'Last week') + ' ' + btn('custom', 'Custom range') + '</div>' +
      '<div style="margin-top:10px"><span class="op-meta">From</span> <input class="op-in" type="date" id="ex-from" value="' + E(EXP.from) + '"> ' +
      '<span class="op-meta">to</span> <input class="op-in" type="date" id="ex-to" value="' + E(EXP.to) + '"> ' +
      '<button class="op-btn" onclick="opsCustom()">Use these dates</button></div>' +
      '</div>';
  }

  function renderExport() {
    const b = body('export'); const d = EXP.data; if (!b || !d) return;
    const rows = d.roster || [], changes = d.changes || [], st = d.stats || {};
    let html = periodBar();
    html += '<div class="op-card"><div class="op-h">' + E(d.label) + ' · ' + E(d.from) + ' to ' + E(d.to) + '</div>' +
      '<div class="op-s">File name: <b>' + E(d.fileName) + '</b> · one sheet, one row shape: the roster as it stands after every change.</div>' +
      '<div style="font-family:ui-monospace,Menlo,monospace;font-size:12px;font-weight:700;color:#0f2740;margin:0 0 10px">' + E(d.fileName) + '</div>' +
      '<button class="op-btn pri" onclick="opsDownload()">Download the file</button>' +
      '<div class="op-s" style="margin-top:8px">Preview below is exactly what the file holds.</div></div>';

    const all = d.sheet || rows;
    html += '<div class="op-card"><div class="op-h">One sheet · ' + all.length + ' rows</div>' +
      '<div class="op-s">The roster as it stands after every change, in date order. A change is a row in the same shape: same columns, same fields, nothing set apart.</div><div class="op-scroll"><table class="op-t">' +
      '<tr><th>Date</th><th>Person</th><th>Start</th><th>End</th><th>Hours</th><th>Type</th><th>Source</th><th>Changed by</th><th>Note</th></tr>' +
      (all.length ? all.map(r => '<tr><td>' + E(r.date) + '</td><td>' + E(r.person) + '</td><td>' + E(r.start) + '</td><td>' + E(r.end) + '</td><td>' + (r.hours === '' ? '' : r.hours) + '</td><td>' + E(r.type) + '</td><td class="op-src">' + E(r.source) + '</td><td>' + E(r.changedBy) + '</td><td>' + E(r.note) + '</td></tr>').join('')
        : '<tr><td colspan="9" class="op-empty">No shifts and no changes in this period.</td></tr>') +
      '</table></div><div class="op-s" style="margin-top:8px">' + st.shiftCount + ' shifts · ' + st.totalHoursNow + ' hours · ' + (changes.length || 0) + ' changes recorded in the period.</div></div>';

    html += '<div class="op-card"><div class="op-h">Statistics · same period</div>' +
      '<div class="op-s">Hours now against hours imported, per person, plus counts. No score, no ranking, no strike list.</div>' +
      '<div class="op-tiles">' +
      '<div class="op-tile"><div class="op-tn">' + (st.swaps || 0) + '</div><div class="op-tl">Partial swaps</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + (st.lateCount || 0) + '</div><div class="op-tl">Late marks (' + (st.lateMinutes || 0) + ' min)</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + (st.noshowCount || 0) + '</div><div class="op-tl">No-shows</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + (st.totalHoursNow || 0) + '</div><div class="op-tl">Hours in the period</div></div>' +
      '</div><div class="op-scroll"><table class="op-t"><tr><th>Person</th><th>Hours now</th><th>Hours imported</th><th>Difference</th></tr>' +
      ((st.people || []).length ? st.people.map(p => '<tr><td>' + E(p.name) + '</td><td>' + p.hoursNow + '</td><td>' + (p.hoursImported === null ? '—' : p.hoursImported) + '</td><td>' + (p.difference === null ? '—' : (p.difference > 0 ? '+' : '') + p.difference) + '</td></tr>').join('')
        : '<tr><td colspan="4" class="op-empty">No shifts in this period.</td></tr>') +
      '</table></div>' +
      '<div class="op-s" style="margin-top:10px">Where each number comes from: hours now are the shifts in the roster for this period. Hours imported come from the last committed roster import that covers it' +
      (st.importedFrom ? ' (' + new Date(st.importedFrom).toISOString().slice(0, 10) + ')' : ' — none found for this period, so the column is blank') +
      '. Swaps are completed partial swaps in the period. Late and no-show counts are the marks the shift leaders made in the period.</div>' +
      '</div>';
    b.innerHTML = html;
  }

  window.opsDownload = async function () {
    try {
      const r = await fetch('/api/ops/export?' + exportQuery(), { headers: { Authorization: 'Bearer ' + tok() } });
      if (!r.ok) { let m = 'Could not build the file.'; try { m = (await r.json()).message || m; } catch (_) {} throw new Error(m); }
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (EXP.data && EXP.data.fileName) || 'systo_export.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { alert(e.message); }
  };

  /* open the screen that was already on when the page reloaded */
  setTimeout(() => {
    const on = (document.querySelector('.pg.on') || {}).id;
    if (on === 'pg-live') loadLive();
    if (on === 'pg-partial') loadPartial();
    if (on === 'pg-export') loadExport();
    if (on === 'pg-incidents') loadIncidents();
  }, 600);

  /* after signing in the app lands on the dashboard; the team starts on the live
     board instead, which answers "who is on shift" without a click */
  setTimeout(() => {
    const on = (document.querySelector('.pg.on') || {}).id;
    if (on === 'pg-dash' && typeof window.go === 'function') window.go('live');
  }, 1100);
  /* ================= WEEKLY INCIDENTS ================= */
  let WEEK = null;
  async function loadIncidents() {
    const b = body('incidents'); if (!b) return;
    b.innerHTML = '<div class="op-s">Loading this week…</div>';
    try { WEEK = await api('/ops/weekly' + (WEEK && WEEK.from ? '?week=' + WEEK.from : '')); renderIncidents(); }
    catch (e) { err('incidents', e.message); }
  }
  function renderIncidents() {
    const b = body('incidents'); if (!b || !WEEK) return;
    const t = WEEK.totals;
    let html = '<div class="op-card"><div class="op-h">' + E(dayLabel(WEEK.from)) + ' to ' + E(dayLabel(WEEK.to)) + '</div>' +
      '<div class="op-s">' + E(WEEK.department) + ' · one row per incident written on a shift this week.</div>' +
      '<div class="op-tiles">' +
      '<div class="op-tile"><div class="op-tn">' + t.incidents + '</div><div class="op-tl">Incidents</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + t.open + '</div><div class="op-tl">Still open</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + t.resolved + '</div><div class="op-tl">Resolved</div></div>' +
      '<div class="op-tile"><div class="op-tn">' + (t.minutes >= 60 ? (Math.round(t.minutes / 6) / 10) + ' h' : t.minutes + ' min') + '</div><div class="op-tl">Total time open</div></div>' +
      '</div>' +
      '<div style="margin:6px 0 0">' +
      '<button class="op-btn" onclick="opsWeek(\'prev\')">Previous week</button> ' +
      '<button class="op-btn' + (WEEK.to >= new Date().toISOString().slice(0, 10) ? ' on' : '') + '" onclick="opsWeek(\'this\')">This week</button></div>' +
      '</div>';
    html += '<div class="op-card"><div class="op-h">By system</div>' +
      (WEEK.perSystem.length
        ? '<table class="op-t"><tr><th>System</th><th>Incidents</th><th>Time open</th></tr>' +
          WEEK.perSystem.map(r => '<tr><td>' + E(r.system) + '</td><td>' + r.incidents + '</td><td>' + (r.minutes >= 60 ? (Math.round(r.minutes / 6) / 10) + ' h' : r.minutes + ' min') + '</td></tr>').join('') + '</table>'
        : '<div class="op-meta">No system incidents this week.</div>') +
      '</div>';
    html += '<div class="op-card"><div class="op-h">By category</div><table class="op-t"><tr><th>Category</th><th>Incidents</th></tr>' +
      Object.keys(WEEK.byCategory).map(c => '<tr><td>' + E(c) + '</td><td>' + WEEK.byCategory[c] + '</td></tr>').join('') + '</table>' +
      '<div class="op-s" style="margin-top:8px">Counts only. This is not a score for anyone.</div></div>';
    b.innerHTML = html;
  }
  window.opsWeek = async function (dir) {
    try {
      if (dir === 'this') { WEEK = null; await loadIncidents(); return; }
      const d = new Date(WEEK.from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7);
      WEEK = await api('/ops/weekly?week=' + d.toISOString().slice(0, 10)); renderIncidents();
    } catch (e) { err('incidents', e.message); }
  };
  window.opsLoadIncidents = loadIncidents;

})();
