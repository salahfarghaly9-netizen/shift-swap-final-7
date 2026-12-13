/* Systo extras — additions requested by Salah, December 2026.
   Loaded after roster.js and app-v2.js. Additive only:
     - who is on shift right now, on the dashboard
     - one-click week export and full data export (Excel)
     - per-person summary: nights, weekends, hours given and taken, annual leave
     - email provider settings, status and test send
     - a three-step first-run tour and an add-to-home-screen prompt */
(function () {
  'use strict';
  var CSS = `/* Systo extras — additions requested by Salah, December 2026. */
.x-card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:16px;margin:0 0 14px}
.x-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px}
.x-head h3{margin:0;font-size:16px}
.x-pill{background:#ecfdf5;color:#0f766e;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;white-space:nowrap}
.x-muted{color:#6b7280;font-size:13px;margin:4px 0}
.x-person{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid #f3f4f6}
.x-person:first-child{border-top:0}
.x-av{width:34px;height:34px;border-radius:50%;background:#0f766e;color:#fff;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;flex:0 0 34px}
.x-person b{display:block;font-size:14px;line-height:1.2}
.x-person small{color:#6b7280;font-size:12px}
.x-btn{border:0;border-radius:12px;padding:11px 14px;font-size:14px;font-weight:600;background:#0f766e;color:#fff;cursor:pointer}
.x-btn.ghost{background:#fff;color:#0f766e;border:1px solid #0f766e}
.x-btn:disabled{opacity:.55}
.x-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.x-inp{border:1px solid #d1d5db;border-radius:10px;padding:9px 10px;font-size:14px;min-width:0}
.x-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.x-stat{background:#f9fafb;border-radius:12px;padding:10px}
.x-stat span{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#6b7280}
.x-stat b{font-size:16px}
.x-person-row{border-top:1px solid #f3f4f6;padding:10px 0}
.x-person-row:first-child{border-top:0}
.x-person-row .nm{font-weight:600;font-size:14px}
.x-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.x-chip{background:#f3f4f6;border-radius:999px;padding:3px 9px;font-size:12px;color:#374151}
.x-chip.warn{background:#fef3c7;color:#92400e}
.x-chip.ok{background:#ecfdf5;color:#0f766e}
.x-tour{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center;z-index:9999;padding:16px}
.x-tour-card{background:#fff;border-radius:18px;padding:18px;max-width:420px;width:100%;box-shadow:0 20px 40px rgba(0,0,0,.2)}
.x-tour-card h4{margin:0 0 6px;font-size:17px}
.x-tour-card p{margin:0 0 14px;font-size:14px;color:#374151;line-height:1.45}
.x-tour-foot{display:flex;justify-content:space-between;align-items:center;gap:8px}
.x-dots{display:flex;gap:6px}
.x-dot{width:7px;height:7px;border-radius:50%;background:#d1d5db}
.x-dot.on{background:#0f766e}
.x-link{background:none;border:0;color:#6b7280;font-size:13px;text-decoration:underline;cursor:pointer;padding:6px}
`;
  function injectStyle() {
    if (document.getElementById('systo-extras-css')) return;
    var st = document.createElement('style');
    st.id = 'systo-extras-css'; st.textContent = CSS;
    document.head.appendChild(st);
  }
  var TOK = 'nc_token';
  function token() { return localStorage.getItem(TOK) || ''; }
  function real() { return !!token(); }
  var cachedMe = null;
  /* The app keeps the signed-in user in a script-level binding, not on window,
     so read it directly and fall back to the API if it is not there yet. */
  function me() {
    if (cachedMe) return cachedMe;
    try { if (typeof ME !== 'undefined' && ME) { cachedMe = ME; return ME; } } catch (e) {}
    return null;
  }
  async function ensureMe() {
    if (me()) return me();
    try {
      var d = await api('/auth/me');
      if (d && d.user) cachedMe = { id: d.user._id, name: d.user.name, role: d.user.role, dept: d.user.department };
    } catch (e) {}
    return cachedMe;
  }
  function isManager() { var m = me(); return !!m && m.role === 'manager'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function el(html) { var t = document.createElement('template'); t.innerHTML = String(html).trim(); return t.content.firstElementChild; }
  function initials(name) { var p = String(name || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }
  function clock(iso) { try { return new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

  async function api(path, opt) {
    opt = opt || {};
    var headers = { 'Content-Type': 'application/json' };
    if (token()) headers.Authorization = 'Bearer ' + token();
    var r = await fetch('/api' + path, Object.assign({}, opt, { headers: Object.assign(headers, opt.headers || {}) }));
    var d = {}; try { d = await r.json(); } catch (e) {}
    if (!r.ok || d.success === false) throw new Error(d.message || 'Request failed');
    return d;
  }

  async function download(path, filename) {
    var r = await fetch(path, { headers: { Authorization: 'Bearer ' + token() } });
    if (!r.ok) {
      var msg = 'Download failed';
      try { var d = await r.json(); if (d && d.message) msg = d.message; } catch (e) {}
      throw new Error(msg);
    }
    var blob = await r.blob();
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename || 'export.xlsx';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  function toast(type, text) {
    if (typeof window.toast === 'function') { try { window.toast(type, text); return; } catch (e) {} }
    console.log(type + ': ' + text);
  }

  function weekParam() {
    var v = document.getElementById('x-week');
    return v && v.value ? '?week=' + encodeURIComponent(v.value) : '';
  }
  function thisSunday() {
    var d = new Date(); d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay());
    return d.toISOString().slice(0, 10);
  }

  /* ── Who is on shift right now ─────────────────────────────────────── */
  function onNowHost(pageId) {
    var page = document.getElementById(pageId);
    if (!page) return null;
    var card = page.querySelector('.x-onnow');
    if (!card) {
      card = el('<section class="x-card x-onnow">' +
        '<div class="x-head"><h3>On shift right now</h3><span class="x-pill" data-count>—</span></div>' +
        '<div data-list><p class="x-muted">Loading…</p></div>' +
        '</section>');
      var head = page.querySelector('.ph');
      if (head && head.nextSibling) page.insertBefore(card, head.nextSibling);
      else page.insertBefore(card, page.firstChild);
    }
    return card;
  }

  async function refreshOnNow(pageId) {
    if (!real()) return;
    var card = onNowHost(pageId);
    if (!card) return;
    var list = card.querySelector('[data-list]'), count = card.querySelector('[data-count]');
    try {
      var d = await api('/extras/on-now');
      count.textContent = d.count + (d.count === 1 ? ' person' : ' people');
      if (!d.count) { list.innerHTML = '<p class="x-muted">Nobody is on shift right now.</p>'; return; }
      // short and phone-first: the names in one line, times only while they still fit
      var nm = d.on.map(function (p) { return p.name; });
      var line = nm.length === 1 ? nm[0] + ' is on shift now'
        : nm.length === 2 ? nm[0] + ' and ' + nm[1] + ' are on shift now'
        : nm.slice(0, 2).join(', ') + ' and ' + (nm.length - 2) + ' more are on shift now';
      var times = nm.length === 1 ? 'until ' + clock(d.on[0].until)
        : nm.length === 2 ? d.on.map(function (p) {
          return String(p.name).split(' ')[0] + ' until ' + clock(p.until);
        }).join(' · ') : '';
      list.innerHTML = '<p style="margin:0;font-size:14px;line-height:1.4"><b>' + esc(line) + '</b></p>' +
        (times ? '<p class="x-muted" style="margin:2px 0 0">' + esc(times) + '</p>' : '');
    } catch (e) {
      list.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>';
    }
  }

  /* ── Exports ───────────────────────────────────────────────────────── */
  function exportCard(pageId) {
    var page = document.getElementById(pageId);
    if (!page || !isManager() || page.querySelector('.x-export')) return;
    var card = el('<section class="x-card x-export">' +
      '<div class="x-head"><h3>Export</h3></div>' +
      '<p class="x-muted">Send the week to people who do not log in, or pull every record for your own records.</p>' +
      '<div class="x-row" style="margin:10px 0"><input class="x-inp" type="date" id="x-week" value="' + thisSunday() + '">' +
      '<button class="x-btn" data-act="week">Export this week (Excel)</button></div>' +
      '<div class="x-row"><button class="x-btn ghost" data-act="data">Export all data (Excel)</button></div>' +
      '<p class="x-muted" data-msg></p></section>');
    var head = page.querySelector('.ph');
    if (head && head.nextSibling) page.insertBefore(card, head.nextSibling);
    else page.insertBefore(card, page.firstChild);
    card.addEventListener('click', async function (ev) {
      var b = ev.target.closest('[data-act]');
      if (!b) return;
      var msg = card.querySelector('[data-msg]');
      b.disabled = true;
      try {
        if (b.dataset.act === 'week') {
          await download('/api/extras/export/week' + weekParam(), 'systo-week.xlsx');
          msg.textContent = 'Week exported.';
        } else {
          await download('/api/extras/export/data', 'systo-all-data.xlsx');
          msg.textContent = 'All data exported.';
        }
      } catch (e) { msg.textContent = e.message; }
      b.disabled = false;
    });
  }

  function myWeekButton(pageId) {
    var page = document.getElementById(pageId);
    if (!page || !real() || page.querySelector('.x-myweek')) return;
    var box = el('<div class="x-card x-myweek"><div class="x-head"><h3>Keep a copy</h3></div>' +
      '<p class="x-muted">Download your own week as an Excel file.</p>' +
      '<button class="x-btn" style="margin-top:8px">Download my week</button></div>');
    page.appendChild(box);
    box.querySelector('button').addEventListener('click', async function () {
      var b = this; b.disabled = true;
      try { await download('/api/extras/export/week', 'my-week.xlsx'); toast('success', 'Week downloaded'); }
      catch (e) { toast('error', e.message); }
      b.disabled = false;
    });
  }

  /* ── Summary: nights, weekends, hours, leave ───────────────────────── */
  var summaryState = { year: new Date().getFullYear(), tab: 'fair' };

  function summaryCard(pageId) {
    var page = document.getElementById(pageId);
    if (!page || !isManager()) return null;
    var card = page.querySelector('.x-summary');
    if (!card) {
      card = el('<section class="x-card x-summary">' +
        '<div class="x-head"><h3>Per person</h3><span class="x-pill" data-year></span></div>' +
        '<div class="x-row" style="margin:0 0 10px">' +
        '<button class="x-btn ghost" data-tab="fair">Nights &amp; weekends</button>' +
        '<button class="x-btn ghost" data-tab="leave">Annual leave</button></div>' +
        '<div data-body><p class="x-muted">Loading…</p></div>' +
        '<div class="x-row" data-ent style="margin-top:12px;display:none">' +
        '<label class="x-muted" style="flex:1 1 140px">Annual leave days per year' +
        '<input class="x-inp" type="number" min="0" max="60" step="1" id="x-ent" style="width:100%;margin-top:6px"></label>' +
        '<button class="x-btn" data-act="save-ent" style="align-self:flex-end">Save</button></div>' +
        '</section>');
      var head = page.querySelector('.ph');
      if (head && head.nextSibling) page.insertBefore(card, head.nextSibling);
      else page.insertBefore(card, page.firstChild);
      card.addEventListener('click', function (ev) {
        var t = ev.target.closest('[data-tab]');
        if (t) { summaryState.tab = t.dataset.tab; loadSummary(true); return; }
        var s = ev.target.closest('[data-act="save-ent"]');
        if (s) saveEntitlement(card);
      });
    }
    return card;
  }

  async function loadSummary(force) {
    if (!real() || !isManager()) return;
    var card = summaryCard('pg-reports');
    if (!card) return;
    if (card.dataset.loaded === '1' && !force) return;
    var body = card.querySelector('[data-body]'), yearPill = card.querySelector('[data-year]');
    var entRow = card.querySelector('[data-ent]');
    card.querySelectorAll('[data-tab]').forEach(function (b) { b.className = 'x-btn' + (b.dataset.tab === summaryState.tab ? '' : ' ghost'); });
    try {
      var d = await api('/extras/report/summary?year=' + summaryState.year);
      card.dataset.loaded = '1';
      yearPill.textContent = d.year;
      entRow.style.display = '';
      var inp = card.querySelector('#x-ent');
      if (inp && document.activeElement !== inp) inp.value = d.entitlement;
      var rows = (d.rows || []).filter(function (r) { return r.shifts || r.annualLeave || r.hoursGiven || r.hoursTaken; });
      if (!rows.length) { body.innerHTML = '<p class="x-muted">No shifts recorded for ' + esc(d.year) + ' yet.</p>'; return; }
      if (summaryState.tab === 'leave') {
        body.innerHTML = rows.sort(function (a, b) { return b.annualLeave - a.annualLeave; }).map(function (r) {
          return '<div class="x-person-row"><div class="nm">' + esc(r.name) + '</div><div class="x-chips">' +
            '<span class="x-chip">' + r.annualLeave + ' annual used</span>' +
            '<span class="x-chip ok">' + r.leaveRemaining + ' left of ' + r.entitlement + '</span>' +
            (r.casualLeave ? '<span class="x-chip">' + r.casualLeave + ' casual (EM)</span>' : '') +
            (r.unclassifiedLeave ? '<span class="x-chip warn">' + r.unclassifiedLeave + ' code not recorded</span>' : '') +
            (r.sickLeave ? '<span class="x-chip">' + r.sickLeave + ' sick</span>' : '') +
            '</div></div>';
        }).join('') + (d.leaveNote ? '<p class="x-muted">' + esc(d.leaveNote) + '</p>' : '');
      } else {
        body.innerHTML = rows.sort(function (a, b) { return (b.nights + b.weekends) - (a.nights + a.weekends); }).map(function (r) {
          var diff = Math.round((r.hoursGiven - r.hoursTaken) * 10) / 10;
          return '<div class="x-person-row"><div class="nm">' + esc(r.name) + '</div><div class="x-chips">' +
            '<span class="x-chip">' + r.nights + ' nights</span>' +
            '<span class="x-chip">' + r.weekends + ' weekends</span>' +
            '<span class="x-chip">' + r.hours + ' h worked</span>' +
            '<span class="x-chip ok">' + r.hoursGiven + ' h given</span>' +
            '<span class="x-chip">' + r.hoursTaken + ' h taken</span>' +
            (diff ? '<span class="x-chip' + (diff > 0 ? ' ok' : ' warn') + '">' + (diff > 0 ? '+' : '') + diff + ' h</span>' : '') +
            '</div></div>';
        }).join('') + '<p class="x-muted">Weekend is Friday and Saturday, the same way the roster counts it.</p>';
      }
    } catch (e) {
      body.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>';
    }
  }

  async function saveEntitlement(card) {
    var inp = card.querySelector('#x-ent');
    try {
      await api('/extras/report/leave-entitlement', { method: 'PUT', body: JSON.stringify({ days: Number(inp.value) }) });
      toast('success', 'Leave allowance saved');
      await loadSummary(true);
    } catch (e) { toast('error', e.message); }
  }

  /* ── Email provider settings ───────────────────────────────────────── */
  function mailCard() {
    var page = document.getElementById('pg-email');
    if (!page || !isManager() || page.querySelector('.x-mail')) return;
    var card = el('<section class="x-card x-mail">' +
      '<div class="x-head"><h3>Sending service</h3><span class="x-pill" data-state>—</span></div>' +
      '<p class="x-muted" data-note></p>' +
      '<label class="x-muted" style="display:block;margin-top:8px">Service' +
      '<select class="x-inp" id="x-mail-provider" style="width:100%;margin-top:6px">' +
      '<option value="">Choose a service</option>' +
      '<option value="brevo">Brevo (free 300 a day)</option>' +
      '<option value="resend">Resend (free 100 a day)</option>' +
      '<option value="apps_script">Google Apps Script (sends as the Gmail account)</option>' +
      '</select></label>' +
      '<label class="x-muted" style="display:block;margin-top:8px">API key <input class="x-inp" id="x-mail-key" type="password" placeholder="Leave empty to keep the saved key" style="width:100%;margin-top:6px"></label>' +
      '<label class="x-muted" data-from-row style="display:block;margin-top:8px">Fallback address <input class="x-inp" id="x-mail-from" placeholder="nc.shiftswap@gmail.com" style="width:100%;margin-top:6px"></label>' +
      '<div class="x-row" style="margin-top:12px"><button class="x-btn" data-act="save">Save service</button>' +
      '<button class="x-btn ghost" data-act="test">Send a test to me</button></div>' +
      '<p class="x-muted" data-msg></p></section>');
    page.insertBefore(card, page.firstElementChild);
    card.addEventListener('click', async function (ev) {
      var b = ev.target.closest('[data-act]'); if (!b) return;
      var msg = card.querySelector('[data-msg]'); b.disabled = true;
      try {
        if (b.dataset.act === 'save') {
          var body = { provider: card.querySelector('#x-mail-provider').value, from: card.querySelector('#x-mail-from').value };
          var k = card.querySelector('#x-mail-key').value; if (k) body.apiKey = k;
          await api('/extras/mail/config', { method: 'PUT', body: JSON.stringify(body) });
          card.querySelector('#x-mail-key').value = '';
          msg.textContent = 'Saved.';
          await loadMail();
        } else {
          var d = await api('/extras/mail/test', { method: 'POST', body: '{}' });
          msg.textContent = d.message || 'Test sent.';
        }
      } catch (e) { msg.textContent = e.message; }
      b.disabled = false;
    });
    loadMail();
  }

  async function loadMail() {
    var card = document.querySelector('.x-mail'); if (!card) return;
    try {
      var d = await api('/extras/mail/status');
      var state = card.querySelector('[data-state]'), note = card.querySelector('[data-note]');
      var names = { brevo: 'Brevo', resend: 'Resend', apps_script: 'Google Apps Script', smtp: 'SMTP account' };
      var fromRow = card.querySelector('[data-from-row]');
      var relay = d.senderMode === 'relay';
      state.textContent = (names[d.provider] || d.provider) + (d.ready === false ? ' · not ready' : d.ready ? ' · ready' : ' · off');
      if (fromRow) fromRow.style.display = relay ? 'none' : '';
      if (d.provider === 'smtp') note.textContent = 'No sending service is set, and the hosting server cannot reach SMTP, so nothing is sent. Pick Brevo or Resend below and paste the key they give you.';
      else if (d.ready === false) note.textContent = 'The service is chosen but its key is missing, so nothing is sent yet.';
      else if (relay) note.textContent = 'Sending through the Shift Swap relay, which sets the From address itself (the dedicated Shift Swap address). No address here is used for that, so nothing below changes what a recipient sees.';
      else note.textContent = 'Sending as ' + d.from + ' through ' + (names[d.provider] || d.provider) + '. Alerts go to each person who has email notifications on.';
      var sel = card.querySelector('#x-mail-provider'); if (sel && d.provider !== 'smtp') sel.value = d.provider;
      var from = card.querySelector('#x-mail-from'); if (from && !from.value) from.value = d.fallbackFrom || d.from || '';
    } catch (e) { /* manager only */ }
  }

  /* ── First-run tour and add to home screen ─────────────────────────── */
  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvent = e; });
  function isIos() { return /iPad|iPhone|iPod/.test(navigator.userAgent || ''); }
  function tourKey() { var m = me(); return 'systo_tour_v1_' + (m && m.id ? m.id : 'anon'); }

  function showTour() {
    if (!real() || document.querySelector('.x-tour')) return;
    var steps = [
      { t: 'Your week in one place', p: 'My schedule shows your shifts. Tap any shift there to offer it for a swap.' },
      { t: 'Swapping hours', p: 'On the Swap page, say which hours you can work instead. The system looks for a colleague with matching hours and both sides confirm.' },
      { t: 'Keep it on your phone', p: 'Add Systo to your home screen so it opens like an app and can send you a reminder before your shift.' }
    ];
    var i = 0;
    var overlay = el('<div class="x-tour"><div class="x-tour-card">' +
      '<h4></h4><p></p>' +
      '<div class="x-tour-foot"><div class="x-dots"><span class="x-dot on"></span><span class="x-dot"></span><span class="x-dot"></span></div>' +
      '<div class="x-row"><button class="x-link" data-act="skip">Skip</button><button class="x-btn" data-act="next">Next</button></div></div>' +
      '</div></div>');
    document.body.appendChild(overlay);
    function paint() {
      overlay.querySelector('h4').textContent = steps[i].t;
      overlay.querySelector('p').textContent = steps[i].p;
      overlay.querySelectorAll('.x-dot').forEach(function (d, n) { d.className = 'x-dot' + (n === i ? ' on' : ''); });
      var next = overlay.querySelector('[data-act="next"]');
      next.textContent = i === steps.length - 1 ? (installEvent || isIos() ? 'Add to home screen' : 'Done') : 'Next';
    }
    function close() { localStorage.setItem(tourKey(), '1'); overlay.remove(); }
    overlay.addEventListener('click', async function (ev) {
      if (ev.target === overlay) return close();
      var b = ev.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'skip') return close();
      if (i < steps.length - 1) { i++; paint(); return; }
      if (installEvent) {
        try { installEvent.prompt(); await installEvent.userChoice; } catch (e) {}
        installEvent = null; close(); return;
      }
      if (isIos()) {
        overlay.querySelector('p').innerHTML = 'In Safari, tap the Share button, then <b>Add to Home Screen</b>.';
        overlay.querySelector('[data-act="next"]').textContent = 'Got it';
        overlay.querySelector('[data-act="next"]').dataset.act = 'skip';
        return;
      }
      close();
    });
    paint();
  }

  async function maybeTour() {
    if (!real()) return;
    await ensureMe();
    if (!me()) return;
    try { if (localStorage.getItem(tourKey()) === '1') return; } catch (e) { return; }
    setTimeout(showTour, 1200);
  }

  /* ── Birthdays ─────────────────────────────────────────────────────── */
  async function birthdayCard(containerId) {
    if (!real()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-bd-card')) return;
    var d;
    try { d = await api('/users/birthdays'); } catch (e) { return; }
    if (document.getElementById('x-bd-card')) return;
    var mine = d.mine || { birthday: '', visible: false };
    var today = (d.today || []).filter(function (t) { return !t.you; });
    var lines = today.length ? today.map(function (t) {
      return '<div class="x-person-row"><div class="x-row" style="justify-content:space-between;align-items:center"><div><b>🎂 ' + esc(t.name) + '</b><br><small>birthday today' + (t.department ? ' · ' + esc(t.department) : '') + '</small></div>' +
        '<button class="x-btn" onclick="xWishBirthday(\'' + t.id + '\',\'' + esc(t.name).replace(/'/g, '') + '\')">هنّيه</button></div></div>';
    }).join('') : '<p class="x-muted">No birthdays today.</p>';
    var mineTxt = mine.birthday ? ('Your birthday is saved as ' + esc(mine.birthday) + (mine.visible ? ' and the team can see it.' : ' but hidden from the team.')) : 'You have not added your birthday yet.';
    var bdHtml = '<section class="x-card" id="x-bd-card">' +
      '<div class="x-head"><h3>Birthdays</h3><span class="x-pill">Day and month only</span></div>' +
      lines +
      '<p class="x-muted" style="margin-top:10px">' + mineTxt + '</p>' +
      '<div class="x-row"><input class="x-inp" type="date" id="x-bd-date" value="' + esc(mine.birthday || '') + '">' +
      '<label class="x-muted" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="x-bd-vis" style="width:18px;height:18px"' + (mine.visible ? ' checked' : '') + '> Show it to the team</label>' +
      '<button class="x-btn" onclick="xSaveBirthday()">Save</button></div>' +
      '<p class="x-muted">Only the day and month are used, never the year, so nobody sees an age. Hidden until you turn it on.</p>' +
      '<p class="x-muted" id="x-bd-msg"></p></section>';
    var bdHead = box.querySelector('.ph');
    if (bdHead) bdHead.insertAdjacentHTML('afterend', bdHtml); else box.insertAdjacentHTML('beforeend', bdHtml);
  }
  window.xSaveBirthday = async function () {
    var msg = document.getElementById('x-bd-msg');
    try {
      var v = document.getElementById('x-bd-date').value;
      var d = await api('/users/me/birthday', { method: 'PATCH', body: JSON.stringify({ birthday: v, visible: document.getElementById('x-bd-vis').checked }) });
      if (msg) msg.textContent = d.birthday ? ('Saved. ' + (d.visible ? 'The team will see it on the day.' : 'It stays hidden from the team.')) : 'Birthday removed.';
      toast('success', 'Birthday saved');
      var card = document.getElementById('x-bd-card'); if (card) card.remove();
      await birthdayCard('pg-dash');
    } catch (e) { if (msg) msg.textContent = e.message; }
  };
  window.xWishBirthday = async function (id, name) {
    try {
      var d = await api('/users/birthdays/' + id + '/wish', { method: 'POST', body: '{}' });
      toast('success', d.already ? 'You already wished ' + name + ' today' : 'Wish sent to ' + name);
    } catch (e) { toast('error', e.message); }
  };

  /* ── Find me a replacement ─────────────────────────────────────────── */
  async function replacementCard(containerId) {
    if (!real()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-rep-card')) return;
    var shifts = await upcomingShifts();
    if (!shifts.length) return;
    if (document.getElementById('x-rep-card')) return;
    box.insertAdjacentHTML('beforeend',
      '<section class="x-card" id="x-rep-card">' +
      '<div class="x-head"><h3>Need someone for a shift?</h3><span class="x-pill">Ask one person</span></div>' +
      '<p class="x-muted">Pick one of your shifts and Systo shows the colleagues who are actually free then, not the whole team. Asking one person is a single notification to them, not a broadcast.</p>' +
      '<select class="x-inp" id="x-rep-shift" style="width:100%">' +
      shifts.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.label) + '</option>'; }).join('') + '</select>' +
      '<div class="x-row" style="margin-top:8px"><button class="x-btn" onclick="xFindReplacement()">Find someone</button></div>' +
      '<div id="x-rep-out" style="margin-top:8px"></div></section>');
  }
  window.xFindReplacement = async function () {
    var out = document.getElementById('x-rep-out');
    var id = document.getElementById('x-rep-shift').value;
    if (out) out.innerHTML = '<p class="x-muted">Checking who is free…</p>';
    try {
      var d = await api('/replacements/' + id);
      if (!d.suggestions.length) {
        if (out) out.innerHTML = '<p class="x-muted">Nobody in your team is free for that shift. You can still ask the manager or use the swap page to offer it to everyone.</p>';
        return;
      }
      out.innerHTML = d.suggestions.map(function (s) {
        return '<div class="x-person-row"><div class="x-row" style="justify-content:space-between;align-items:center"><div><b>' + esc(s.name) + '</b><br><small>' + s.hoursThisWeek + ' hours already this week</small></div>' +
          '<button class="x-btn ghost" onclick="xAskReplacement(\'' + id + '\',\'' + s.id + '\',\'' + esc(s.name).replace(/'/g, '') + '\')">Ask ' + esc(s.name.split(' ')[0]) + '</button></div></div>';
      }).join('');
    } catch (e) { if (out) out.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>'; }
  };
  window.xAskReplacement = async function (shiftId, userId, name) {
    var out = document.getElementById('x-rep-out');
    try {
      if (!confirm('Ask ' + name + ' to cover this shift?')) return;
      var d = await api('/replacements/' + shiftId + '/ask', { method: 'POST', body: JSON.stringify({ userId: userId }) });
      if (out) out.innerHTML = '<p class="x-muted">Asked ' + esc(d.asked) + '. They have one notification, and the shift is marked as needing cover.</p>';
      toast('success', 'Asked ' + d.asked);
    } catch (e) { if (out) out.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>'; toast('error', e.message); }
  };

  /* ── Coverage map: who is on, four hours at a time ─────────────────── */
  function covColour(n) {
    if (n === 0) return '#fee2e2';
    if (n === 1) return '#fef3c7';
    if (n === 2) return '#d1fae5';
    return '#a7f3d0';
  }
  async function coverageCard(containerId) {
    if (!real() || !isManager()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-cov-card')) return;
    var covHtml = '<section class="x-card" id="x-cov-card">' +
      '<div class="x-head"><h3>Coverage map</h3><span class="x-pill">Manager</span></div>' +
      '<p class="x-muted">How many people are working in each four-hour stretch of the week. Red is nobody, amber is one person. Leave and days off are not counted.</p>' +
      '<div class="x-row"><input class="x-inp" type="date" id="x-cov-week" value="' + sundayOf(new Date().toISOString().slice(0, 10)) + '"><button class="x-btn" onclick="xLoadCoverage()">Show this week</button></div>' +
      '<div id="x-cov-out" style="margin-top:10px"></div></section>';
    var head = box.querySelector('.ph');
    if (head) head.insertAdjacentHTML('afterend', covHtml); else box.insertAdjacentHTML('beforeend', covHtml);
    await loadCoverage(sundayOf(new Date().toISOString().slice(0, 10)));
  }
  async function loadCoverage(week) {
    var out = document.getElementById('x-cov-out'); if (!out) return;
    out.innerHTML = '<p class="x-muted">Loading…</p>';
    try {
      var d = await api('/coverage?week=' + encodeURIComponent(week));
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      var head = '<tr><th></th>' + ['00', '04', '08', '12', '16', '20'].map(function (h) { return '<th style="font-size:11px;padding:2px">' + h + '</th>'; }).join('') + '</tr>';
      var body = d.days.map(function (day) {
        var dt = new Date(day.date + 'T00:00:00Z');
        var cells = day.blocks.map(function (n) {
          return '<td style="text-align:center;background:' + covColour(n) + ';border-radius:6px;padding:6px 2px;font-weight:600;font-size:13px">' + n + '</td>';
        }).join('');
        return '<tr><td style="font-size:12px;padding:2px 6px 2px 0;white-space:nowrap">' + days[dt.getUTCDay()] + ' ' + dt.getUTCDate() + ' ' + months[dt.getUTCMonth()] + '</td>' + cells + '</tr>';
      }).join('');
      var worst = d.thin.slice(0, 4).map(function (t) {
        var dt = new Date(t.date + 'T00:00:00Z');
        return days[dt.getUTCDay()] + ' ' + dt.getUTCDate() + ' ' + months[dt.getUTCMonth()] + ' ' + t.from + '-' + t.to + ' (' + t.count + ')';
      });
      out.innerHTML = '<div class="preview-scroll"><table class="tbl" style="table-layout:fixed;width:100%">' + head + '<tbody>' + body + '</tbody></table></div>' +
        (worst.length ? '<p class="x-muted">Thinnest stretches: ' + worst.join(' · ') + '</p>' : '<p class="x-muted">Every stretch of the week has at least two people on.</p>');
    } catch (e) { out.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>'; }
  }
  window.xLoadCoverage = function () {
    var v = document.getElementById('x-cov-week');
    loadCoverage(sundayOf(v && v.value ? v.value : new Date().toISOString().slice(0, 10)));
  };

  /* ── Your record: plain private counts ─────────────────────────────── */
  function recordLine(r) {
    return '<div class="x-grid">' +
      '<div class="x-stat"><span>Swaps completed</span><b>' + r.swapsCompleted + '</b></div>' +
      '<div class="x-stat"><span>Hours you gave</span><b>' + r.hoursGiven + '</b></div>' +
      '<div class="x-stat"><span>Hours you took</span><b>' + r.hoursTaken + '</b></div>' +
      '<div class="x-stat"><span>Offers posted</span><b>' + r.offersPosted + '</b></div>' +
      '</div>';
  }
  async function myRecordCard(containerId) {
    if (!real()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-rec-card')) return;
    try {
      var d = await api('/record/me');
      if (document.getElementById('x-rec-card')) return;
      box.insertAdjacentHTML('beforeend',
        '<section class="x-card" id="x-rec-card">' +
        '<div class="x-head"><h3>Your record</h3><span class="x-pill">Private to you</span></div>' +
        recordLine(d.record) +
        '<p class="x-muted">Plain counts of the swaps you actually completed. No score, no ranking, and leave or declined offers are never counted against you.</p></section>');
    } catch (e) {}
  }
  async function teamRecordCard(containerId) {
    if (!real() || !isManager()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-trec-card')) return;
    try {
      var d = await api('/record/team');
      if (document.getElementById('x-trec-card')) return;
      var rows = d.people.map(function (p) {
        return '<tr><td>' + esc(p.name) + '</td><td>' + p.swapsCompleted + '</td><td>' + p.hoursGiven + '</td><td>' + p.hoursTaken + '</td></tr>';
      }).join('');
      box.insertAdjacentHTML('beforeend',
        '<section class="x-card" id="x-trec-card">' +
        '<div class="x-head"><h3>Team record</h3><span class="x-pill">Plain counts</span></div>' +
        '<p class="x-muted">Who completed swaps and how many hours moved, in name order. No scores, no ranking, no strikes: leave and declined offers are not counted.</p>' +
        '<div class="preview-scroll"><table class="tbl"><thead><tr><th>Person</th><th>Swaps</th><th>Hours given</th><th>Hours taken</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>');
    } catch (e) {}
  }

  /* ── Diagnostics (read-only, manager only) ─────────────────────────── */
  async function diagnosticsCard(containerId) {
    if (!real() || !isManager()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-dg-card')) return;
    box.insertAdjacentHTML('beforeend',
      '<section class="x-card" id="x-dg-card">' +
      '<div class="x-head"><h3>Diagnostics</h3><span class="x-pill">Read only</span></div>' +
      '<p class="x-muted">Checks one account: whether a device notification subscription is saved, and what happened to its password reset requests. Nothing here changes anything.</p>' +
      '<div class="x-row"><input class="x-inp" id="x-dg-q" placeholder="Name or email"><button class="x-btn" onclick="xDiagnostics()">Check</button></div>' +
      '<div id="x-dg-out"></div></section>');
  }
  function when(iso) { try { return new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }); } catch (e) { return String(iso || ''); } }
  window.xDiagnostics = async function () {
    var out = document.getElementById('x-dg-out');
    var q = (document.getElementById('x-dg-q').value || '').trim();
    if (out) out.innerHTML = '<p class="x-muted">Checking…</p>';
    try {
      var d = await api('/diagnostics/accounts?q=' + encodeURIComponent(q));
      if (!d.accounts.length) { if (out) out.innerHTML = '<p class="x-muted">No account matches that name or email.</p>'; return; }
      out.innerHTML = d.accounts.map(function (a) {
        var resets = a.resets.length ? a.resets.map(function (r) {
          var mail = r.mailSent === null ? 'mail result not recorded on this older request' : (r.mailSent ? 'mail handed to the relay' : 'mail NOT handed to the relay' + (r.mailError ? ' (' + esc(r.mailError) + ')' : ''));
          return '<div class="x-person-row"><small>' + esc(when(r.requestedAt)) + ' · ' + mail + ' · ' + (r.usedAt ? 'used ' + esc(when(r.usedAt)) : 'never used') + '</small></div>';
        }).join('') : '<p class="x-muted">No password reset request on record.</p>';
        var relay = a.resetMail.length ? a.resetMail.map(function (m) {
          return '<div class="x-person-row"><small>relay log ' + esc(when(m.at)) + ' · ' + (m.sent ? 'accepted' : 'not accepted') + (m.error ? ' (' + esc(m.error) + ')' : '') + '</small></div>';
        }).join('') : '';
        return '<div class="x-person-row"><b>' + esc(a.name) + '</b><br><small>' + esc(a.email) + ' · ' + esc(a.role) + '</small>' +
          '<p class="x-muted">Device notifications saved: <b>' + (a.deviceSubscriptions ? 'yes (' + a.deviceSubscriptions + ')' : 'no') + '</b></p>' +
          resets + relay + '</div>';
      }).join('');
    } catch (e) { if (out) out.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>'; }
  };

  /* ── Report an absence from the phone ──────────────────────────────── */
  async function upcomingShifts() {
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var out = [], seen = {};
    var sunday = sundayOf(new Date().toISOString().slice(0, 10));
    var weeks = [sunday, new Date(new Date(sunday + 'T00:00:00Z').getTime() + 7 * 86400000).toISOString().slice(0, 10)];
    for (var i = 0; i < weeks.length; i++) {
      try {
        var r = await api('/shifts/my?week=' + weeks[i]);
        (r.shifts || []).forEach(function (s) {
          var key = String(s._id || s.id);
          if (seen[key]) return;
          seen[key] = 1;
          var date = String(s.date).slice(0, 10);
          var type = s.type || s.t || '';
          if (['AnnualLeave', 'SickLeave', 'Training'].indexOf(type) >= 0) return;
          var from = s.startTime || s.s || '00:00', to = s.endTime || s.e || '00:00';
          var start = new Date(date + 'T' + from + ':00Z');
          if (!(start.getTime() > Date.now())) return;
          var d = new Date(date + 'T00:00:00Z');
          out.push({ id: s._id || s.id, date: date, from: from, to: to, label: days[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' · ' + from + '-' + to });
        });
      } catch (e) {}
    }
    out.sort(function (a, b) { return (a.date + a.from) < (b.date + b.from) ? -1 : 1; });
    return out;
  }
  async function absenceCard(containerId) {
    if (!real()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-ab-card')) return;
    var shifts = await upcomingShifts();
    if (!shifts.length) return;
    if (document.getElementById('x-ab-card')) return;
    var html = '<section class="x-card" id="x-ab-card">' +
      '<div class="x-head"><h3>Can\'t come in?</h3><span class="x-pill">Tell your manager</span></div>' +
      '<p class="x-muted">Mark one of your upcoming shifts as sick or emergency leave. Your manager is told straight away; the team is told only if you also ask for cover.</p>' +
      '<label class="x-muted">Which shift</label><select class="x-inp" id="x-ab-shift" style="width:100%">' +
      shifts.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.label) + '</option>'; }).join('') + '</select>' +
      '<div class="x-row" style="margin-top:8px"><select class="x-inp" id="x-ab-kind"><option value="Sick">Sick leave</option><option value="Casual">Emergency leave</option></select>' +
      '<input class="x-inp" id="x-ab-note" placeholder="Note (optional)"></div>' +
      '<label class="x-muted" style="display:flex;align-items:center;gap:8px;margin:10px 0"><input type="checkbox" id="x-ab-cover" style="width:18px;height:18px"> Ask the team to cover it</label>' +
      '<button class="x-btn" onclick="xReportAbsence()">Report absence</button>' +
      '<p class="x-muted" id="x-ab-msg"></p></section>';
    box.insertAdjacentHTML('beforeend', html);
  }
  window.xReportAbsence = async function () {
    var msg = document.getElementById('x-ab-msg');
    var btn = document.querySelector('#x-ab-card .x-btn');
    try {
      if (btn) btn.disabled = true;
      var body = {
        shiftId: document.getElementById('x-ab-shift').value,
        kind: document.getElementById('x-ab-kind').value,
        note: document.getElementById('x-ab-note').value.trim(),
        askCoverage: document.getElementById('x-ab-cover').checked
      };
      if (!confirm('Report this absence now? Your manager will be told.')) { if (btn) btn.disabled = false; return; }
      var d = await api('/absences', { method: 'POST', body: JSON.stringify(body) });
      var dd = new Date(d.absence.date + 'T00:00:00Z');
      var dayTxt = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dd.getUTCDay()] + ' ' + dd.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getUTCMonth()];
      var line = 'Reported ' + d.absence.kind + ' for ' + dayTxt + ' ' + d.absence.startTime + '-' + d.absence.endTime + '. Your manager has been told.';
      if (d.absence.coverage) line += ' The team has been asked to cover it.';
      if (msg) msg.textContent = line;
      var head = document.querySelector('#x-ab-card .x-head h3'); if (head) head.textContent = 'Absence reported';
      var body = document.getElementById('x-ab-shift'); if (body) body.closest('select').disabled = true;
      toast('success', 'Absence reported');
    } catch (e) { if (msg) msg.textContent = e.message; toast('error', e.message); if (btn) btn.disabled = false; }
  };

  /* ── Week templates ────────────────────────────────────────────────── */
  function sundayOf(dateStr) {
    var d = dateStr ? new Date(dateStr + 'T00:00:00Z') : new Date();
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    return d.toISOString().slice(0, 10);
  }
  function nextSunday() {
    var d = new Date(sundayOf(new Date().toISOString().slice(0, 10)) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  }
  async function weekTemplatesCard(containerId) {
    if (!real() || !isManager()) return;
    var box = document.getElementById(containerId);
    if (!box || document.getElementById('x-wt-card')) return;
    var html = '<section class="x-card" id="x-wt-card">' +
      '<div class="x-head"><h3>Week templates</h3><span class="x-pill">Reuse a normal week</span></div>' +
      '<p class="x-muted">Save a week you already built as a template, then put the same pattern on a later week. Nothing already in the target week is overwritten, and only the people whose own schedule changes are told.</p>' +
      '<div class="x-row"><input class="x-inp" id="x-wt-name" placeholder="Name, e.g. Normal week"><input class="x-inp" type="date" id="x-wt-source" value="' + sundayOf(new Date().toISOString().slice(0, 10)) + '"><button class="x-btn" onclick="xSaveTemplate()">Save this week</button></div>' +
      '<p class="x-muted">The date is any day of the week you want to save; it is read as that week starting Sunday.</p>' +
      '<p class="x-muted" id="x-wt-msg"></p><div id="x-wt-list"></div></section>';
    var studio = box.querySelector('#import-studio');
    if (studio) studio.insertAdjacentHTML('afterend', html); else box.insertAdjacentHTML('beforeend', html);
    await loadWeekTemplates();
  }
  async function loadWeekTemplates() {
    var list = document.getElementById('x-wt-list'); if (!list) return;
    try {
      var d = await api('/week-templates');
      if (!d.templates.length) { list.innerHTML = '<p class="x-muted">No templates saved yet.</p>'; return; }
      list.innerHTML = d.templates.map(function (t) {
        var target = 'x-wt-target-' + t._id, prev = 'x-wt-prev-' + t._id, apply = 'x-wt-apply-' + t._id;
        return '<div class="x-person-row"><div class="x-row" style="justify-content:space-between"><div><b>' + esc(t.name) + '</b><br><small>' +
          esc(t.people) + ' people · ' + esc(t.entries) + ' entries · saved from the week of ' + esc(t.sourceWeek || '') + '</small></div>' +
          '<button class="x-btn ghost" onclick="xDeleteTemplate(\'' + t._id + '\')">Delete</button></div>' +
          '<div class="x-row" style="margin-top:8px"><input class="x-inp" type="date" id="' + target + '" value="' + nextSunday() + '">' +
          '<button class="x-btn ghost" onclick="xPreviewTemplate(\'' + t._id + '\')">Check this week</button>' +
          '<button class="x-btn" id="' + apply + '" style="display:none" onclick="xApplyTemplate(\'' + t._id + '\')">Add them</button></div>' +
          '<p class="x-muted" id="' + prev + '"></p></div>';
      }).join('');
    } catch (e) { list.innerHTML = '<p class="x-muted">' + esc(e.message) + '</p>'; }
  }
  function weekOfInput(id) {
    var v = document.getElementById(id); if (!v || !v.value) return '';
    return sundayOf(v.value);
  }
  function previewText(p) {
    var bits = [p.added + (p.added === 1 ? ' entry would be added' : ' entries would be added') + ' for ' + p.people + (p.people === 1 ? ' person' : ' people')];
    if (p.skipped) bits.push(p.skipped + ' already there, left alone');
    if (p.missing) bits.push(p.missing + ' for people no longer on the roster, skipped');
    return bits.join('. ') + '.';
  }
  window.xSaveTemplate = async function () {
    var msg = document.getElementById('x-wt-msg');
    try {
      var name = document.getElementById('x-wt-name').value.trim();
      var week = weekOfInput('x-wt-source');
      if (!week) throw new Error('Choose a week to save.');
      var d = await api('/week-templates', { method: 'POST', body: JSON.stringify({ name: name, week: week }) });
      document.getElementById('x-wt-name').value = '';
      if (msg) msg.textContent = 'Saved "' + d.template.name + '": ' + d.template.people + ' people, ' + d.template.entries + ' entries.';
      toast('success', 'Template saved');
      await loadWeekTemplates();
    } catch (e) { if (msg) msg.textContent = e.message; toast('error', e.message); }
  };
  window.xPreviewTemplate = async function (id) {
    var out = document.getElementById('x-wt-prev-' + id);
    try {
      var week = weekOfInput('x-wt-target-' + id);
      if (!week) throw new Error('Choose the week you want to fill.');
      var d = await api('/week-templates/' + id + '/preview', { method: 'POST', body: JSON.stringify({ week: week }) });
      if (out) out.textContent = previewText(d.preview) + ' Week starting ' + week + '.';
      var btn = document.getElementById('x-wt-apply-' + id);
      if (btn) btn.style.display = d.preview.added ? '' : 'none';
    } catch (e) { if (out) out.textContent = e.message; }
  };
  window.xApplyTemplate = async function (id) {
    var out = document.getElementById('x-wt-prev-' + id);
    try {
      var week = weekOfInput('x-wt-target-' + id);
      var d = await api('/week-templates/' + id + '/apply', { method: 'POST', body: JSON.stringify({ week: week }) });
      var r = d.result;
      var line = 'Added ' + r.added + ' entries for ' + r.people + (r.people === 1 ? ' person' : ' people') + '.';
      if (r.skipped) line += ' ' + r.skipped + ' left alone because that day was already filled.';
      line += r.notified ? ' ' + r.notified + (r.notified === 1 ? ' person was' : ' people were') + ' told their schedule changed.' : ' Nobody\'s schedule changed, so no notice was sent.';
      if (out) out.textContent = line;
      var msg = document.getElementById('x-wt-msg'); if (msg) msg.textContent = line;
      toast('success', 'Template applied');
    } catch (e) { if (out) out.textContent = e.message; toast('error', e.message); }
  };
  window.xDeleteTemplate = async function (id) {
    try { await api('/week-templates/' + id, { method: 'DELETE' }); await loadWeekTemplates(); toast('info', 'Template removed'); }
    catch (e) { toast('error', e.message); }
  };

  /* ── Page hooks ────────────────────────────────────────────────────── */
  var lastOnNow = 0;
  async function onPage(p) {
    if (!real()) return;
    await ensureMe();
    if (p === 'dash' || p === 'mgrdash') { refreshOnNow('pg-' + p); lastOnNow = Date.now(); birthdayCard('pg-' + p); }
    if (p === 'reports') { exportCard('pg-reports'); summaryCard('pg-reports'); loadSummary(false); teamRecordCard('pg-reports'); diagnosticsCard('pg-reports'); }
    if (p === 'shifts') { myWeekButton('pg-shifts'); absenceCard('pg-shifts'); replacementCard('pg-shifts'); myRecordCard('pg-shifts'); }
    if (p === 'email') mailCard();
    if (p === 'addshift') weekTemplatesCard('pg-addshift');
    if (p === 'team') coverageCard('pg-team');
  }

  function hookBoot() {
    if (typeof window.boot !== 'function' || window.boot.__extras) return;
    var orig = window.boot;
    window.boot = function () {
      var r = orig.apply(this, arguments);
      try { maybeTour(); onPage(currentPage()); } catch (e) {}
      return r;
    };
    window.boot.__extras = true;
  }

  function hookGo() {
    if (typeof window.go !== 'function' || window.go.__extras) return;
    var orig = window.go;
    window.go = function (p) {
      var r = orig.apply(this, arguments);
      try { onPage(p); } catch (e) { console.warn('extras page hook:', e.message); }
      return r;
    };
    window.go.__extras = true;
  }

  function currentPage() {
    var s = document.querySelector('.pg.on');
    return s && s.id ? s.id.replace(/^pg-/, '') : '';
  }

  function boot() {
    injectStyle();
    hookGo();
    hookBoot();
    maybeTour();
    var p = currentPage();
    if (p) { try { onPage(p); } catch (e) {} }
    setInterval(function () {
      var page = currentPage();
      if (page === 'dash' || page === 'mgrdash') { if (Date.now() - lastOnNow > 60000) { refreshOnNow('pg-' + page); lastOnNow = Date.now(); } }
    }, 15000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.systoExtras = { refreshOnNow: refreshOnNow, loadSummary: loadSummary, showTour: showTour };
})();
