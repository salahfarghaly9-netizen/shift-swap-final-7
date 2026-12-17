/* Find cover — its own section, separate from Swap Requests and the Swap Market.
   Pick one of your shifts, and Systo checks the team roster and everyone's own
   shifts, then shows the colleagues who can actually take it, with the reason
   each one fits. You can ask one person or several at once; the first yes goes
   to the manager for approval exactly like a normal swap. */
(() => {
  if (document.getElementById('pg-cover')) return;

  const E = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LEAVE = ['AnnualLeave', 'SickLeave', 'Training', 'Off'];
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const iso = d => d.toISOString().slice(0, 10);
  const fmtDate = v => { const x = new Date(String(v).slice(0, 10) + 'T00:00:00Z'); return DAY[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
  const initials = n => String(n || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();

  let SHIFTS = [];
  let CHOSEN = '';
  let DATA = null;
  const PICKED = new Set();

  /* ---------- the page and its sidebar entry ---------- */
  const style = document.createElement('style');
  style.textContent = `
    #pg-cover .cv-row{display:flex;gap:12px;align-items:flex-start;border:1px solid #e2e8f0;border-radius:16px;padding:12px;margin:0 0 10px;background:#fff}
    #pg-cover .cv-row.on{border-color:#0f766e;box-shadow:0 0 0 1px #0f766e inset}
    #pg-cover .cv-av{width:34px;height:34px;border-radius:50%;background:#0f766e;color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex:0 0 auto}
    #pg-cover .cv-name{font-size:14px;font-weight:700;line-height:1.2}
    #pg-cover .cv-hours{font-size:12px;color:#0f766e;font-weight:700;margin-top:2px}
    #pg-cover .cv-why{font-size:12px;color:#64748b;margin:5px 0 0;line-height:1.45}
    #pg-cover .cv-why span{display:block}
    #pg-cover .cv-pick{width:22px;height:22px;margin:6px 2px 0 0;flex:0 0 auto;accent-color:#0f766e}
    #pg-cover .cv-chip{display:inline-block;font-size:11px;font-weight:700;background:#ccfbf1;color:#0f766e;border-radius:99px;padding:2px 9px;margin-left:6px}
    #pg-cover .cv-warn{display:inline-block;font-size:11px;font-weight:700;background:#fffbeb;color:#b45309;border-radius:99px;padding:2px 9px;margin-left:6px}
    #pg-cover .cv-note{font-size:12px;color:#64748b;margin:10px 0 0}
    #pg-cover .cv-ret{display:block;width:100%;text-align:left;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:9px 11px;margin:0 0 6px;font-size:12px;font-weight:700;color:#0f172a;cursor:pointer}
    #pg-cover .cv-ret span{display:block;font-weight:500;color:#64748b;margin-top:2px}
    #pg-cover .cv-ret:hover{border-color:#0f766e}
    #pg-cover .cv-link{background:none;border:0;color:#0f766e;font-weight:700;font-size:11px;text-decoration:underline;padding:0;cursor:pointer}
    @media(max-width:768px){#pg-cover .cv-row{padding:11px}}
  `;
  document.head.appendChild(style);

  const page = document.createElement('div');
  page.className = 'pg';
  page.id = 'pg-cover';
  page.innerHTML = `
    <div class="ph"><h2>Find cover</h2>
      <p>Pick a shift you cannot work. Systo checks the team roster and your colleagues' own shifts, then shows who is actually free and why. Ask one person or several at once.</p></div>
    <section class="card" style="padding:18px;margin-bottom:14px">
      <label class="fl" for="cover-shift">Shift you need covered</label>
      <select class="fsl" id="cover-shift"><option value="">Loading your shifts…</option></select>
      <button class="btn bp" id="cover-find" style="margin-top:14px;width:100%">Find who can cover</button>
      <p class="cv-note" id="cover-hint"></p>
    </section>
    <div id="cover-out"></div>`;

  const anchor = document.getElementById('pg-swaps') || document.getElementById('pg-dash');
  anchor.parentElement.appendChild(page);

  const navBtn = document.createElement('button');
  navBtn.className = 'ni';
  navBtn.setAttribute('data-p', 'cover');
  navBtn.innerHTML = '<span class="nic">🔎</span> Find Cover';
  navBtn.onclick = () => go('cover');
  const empNav = document.getElementById('ne');
  if (empNav) {
    const trade = empNav.querySelector('.ni[data-p="trade"]');
    if (trade && trade.nextSibling) empNav.insertBefore(navBtn, trade.nextSibling);
    else empNav.appendChild(navBtn);
  }

  try { if (typeof TITLES === 'object' && TITLES) TITLES.cover = 'Find cover'; } catch (_) {}
  if (typeof window.go === 'function' && !window.go.__cover) {
    const base = window.go;
    window.go = function (p) { base(p); if (p === 'cover') setTimeout(initCover, 30); if (p === 'swaps' || p === 'trade') setTimeout(paintIncoming, 500); };
    window.go.__cover = true;
  }

  /* ---------- data ---------- */
  async function loadShifts(force) {
    if (SHIFTS.length && !force) return SHIFTS;
    const today = iso(new Date());
    const to = iso(new Date(Date.now() + 60 * 86400000));
    const d = await api('/shifts?from=' + today + '&to=' + to);
    const now = Date.now();
    SHIFTS = (d.shifts || [])
      .filter(s => s.status === 'Confirmed' && !LEAVE.includes(s.type))
      .filter(s => {
        const day = String(s.date).slice(0, 10);
        const end = new Date(day + 'T' + (s.endTime || '23:59') + ':00Z').getTime();
        return end > now || day > today;
      })
      .map(s => ({ id: s._id, date: String(s.date).slice(0, 10), startTime: s.startTime, endTime: s.endTime, type: s.type, department: s.department }))
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
    return SHIFTS;
  }

  function paintShiftPicker() {
    const sel = document.getElementById('cover-shift');
    if (!sel) return;
    if (!SHIFTS.length) {
      sel.innerHTML = '<option value="">No upcoming shift to cover</option>';
      document.getElementById('cover-hint').textContent = 'You have no confirmed shift ahead that can be covered. Ask your manager to add your schedule first.';
      document.getElementById('cover-find').disabled = true;
      return;
    }
    sel.innerHTML = SHIFTS.map(s => '<option value="' + s.id + '">' + E(fmtDate(s.date) + ' · ' + s.startTime + '-' + s.endTime + ' · ' + s.type) + '</option>').join('');
    sel.value = CHOSEN && SHIFTS.some(s => s.id === CHOSEN) ? CHOSEN : SHIFTS[0].id;
    CHOSEN = sel.value;
    document.getElementById('cover-hint').textContent = 'Only your own confirmed shifts that have not started are listed.';
    document.getElementById('cover-find').disabled = false;
  }

  async function initCover() {
    const out = document.getElementById('cover-out');
    if (typeof REAL !== 'undefined' && !REAL) {
      out.innerHTML = '<section class="card" style="padding:18px"><p>Real team data is not included in Demo Preview.</p></section>';
      return;
    }
    try {
      await loadShifts();
      paintShiftPicker();
      if (DATA && DATA.shift && DATA.shift.id === CHOSEN) paintResults();
      else out.innerHTML = '';
    } catch (e) { toast('error', e.message); }
  }

  /* The roster is the real schedule; accounts are what Systo can actually ask. */
  function rosterLine(r) {
    if (!r || !r.onShift) return 'The team roster shows nobody working that time either.';
    return 'The roster shows ' + r.onShift + (r.onShift === 1 ? ' person' : ' people') + ' working that time' +
      (r.linked ? '.' : ', but none of them has an approved account yet.');
  }

  function paintResults() {
    const out = document.getElementById('cover-out');
    if (!DATA) { out.innerHTML = ''; return; }
    const s = DATA.shift;
    const list = DATA.candidates || [];
    const open = list.filter(c => !c.asked);
    const asked = list.filter(c => c.asked);
    PICKED.clear();

    const head = '<p class="cv-note" style="margin:0 0 10px">' + E(fmtDate(s.date) + ' · ' + s.startTime + '-' + s.endTime + ' · ' + s.hours + ' h') +
      ' · checked ' + DATA.checked + ' colleague' + (DATA.checked === 1 ? '' : 's') + ' in your department</p>';

    const row = c => {
      const on = PICKED.has(c.id);
      return '<div class="cv-row' + (on ? ' on' : '') + '" data-id="' + E(c.id) + '">' +
        '<input class="cv-pick" type="checkbox" id="pick-' + E(c.id) + '"' + (on ? ' checked' : '') + ' aria-label="Choose ' + E(c.name) + '">' +
        '<div class="cv-av">' + E(initials(c.name)) + '</div>' +
        '<div style="flex:1;min-width:0">' +
          '<div class="cv-name">' + E(c.name) +
            (c.over ? '<span class="cv-warn">over ' + 43 + ' h</span>' : '') +
            (c.asked ? '<span class="cv-chip">asked</span>' : '') +
          '</div>' +
          '<div class="cv-hours">' + c.hoursBefore + ' h this week → ' + c.hoursAfter + ' h with your shift</div>' +
          '<div class="cv-why">' + (c.reasons || []).map(r => '<span>✓ ' + E(r) + '</span>').join('') + '</div>' +
          ((c.returns && c.returns.length)
            ? '<div style="margin-top:9px;border-top:1px dashed #e2e8f0;padding-top:9px">' +
                '<div style="font-size:12px;font-weight:800;color:#0f766e;margin-bottom:6px">Swap instead: take one of their shifts</div>' +
                c.returns.map(r => '<button type="button" class="cv-ret" data-ret="' + E(r.id) + '" data-person="' + E(c.id) + '">' +
                  E(fmtDate(r.date) + ' · ' + r.startTime + '-' + r.endTime + ' · ' + r.hours + ' h') +
                  '<span>your week ' + r.myWeekAfter + ' h · theirs ' + r.theirWeekAfter + ' h</span></button>').join('') +
                '<div style="font-size:11px;color:#64748b;margin-top:6px">Or ask them to just take it: ' +
                  '<button type="button" class="cv-link" data-oneway="' + E(c.id) + '">give this shift away</button></div>' +
              '</div>'
            : '<div style="margin-top:9px;border-top:1px dashed #e2e8f0;padding-top:9px;font-size:11px;color:#64748b">' +
                'No shift of theirs to take back in the next 45 days. ' +
                '<button type="button" class="cv-link" data-oneway="' + E(c.id) + '">Ask them to take it instead</button></div>') +
        '</div></div>';
    };

    const body = list.length
      ? '<section class="card" style="padding:18px">' + head +
        (open.length ? open.map(row).join('') : '<p class="cv-note" style="margin:0">Everyone who can take this shift has already been asked.</p>') +
        (asked.length ? '<p class="cv-note" style="margin:14px 0 8px;font-weight:700">Already asked</p>' + asked.map(row).join('') : '') +
        (open.length ? '<button class="btn bp" id="cover-ask" style="width:100%;margin-top:12px" disabled>Choose who to ask</button>' +
          '<p class="cv-note">They get one notification each and can accept from Swap Requests. The first yes goes to the manager for approval, and the other asks close automatically.</p>' : '') +
        '</section>'
      : (DATA.checked === 0
        ? '<section class="card" style="padding:18px">' +
            '<p style="font-size:14px;font-weight:700;margin:0 0 6px">No colleague has an approved account yet</p>' +
            '<p class="cv-note" style="margin:0 0 8px">Systo compared 0 colleagues, so it has nobody to suggest. ' + rosterLine(DATA.roster) + '</p>' +
            '<p class="cv-note" style="margin:0 0 10px">Link roster names to accounts in Team, or have staff register and you approve them.</p>' +
            '<button class="btn" type="button" onclick="go(\'team\')">Open Team</button>' +
          '</section>'
        : '<section class="card" style="padding:18px">' +
            '<p style="font-size:14px;font-weight:700;margin:0 0 6px">Nobody is free for this shift</p>' +
            '<p class="cv-note" style="margin:0 0 8px">Compared ' + DATA.checked + (DATA.checked === 1 ? ' colleague' : ' colleagues') + ': everyone is working, on leave, or short of rest. ' + rosterLine(DATA.roster) + '</p>' +
            '<p class="cv-note" style="margin:0">You can still post it to the Swap Market so the whole team sees it.</p>' +
          '</section>');

    const skipped = (DATA.skipped && DATA.skipped.length)
      ? '<details style="margin-top:14px"><summary style="cursor:pointer;font-size:13px;font-weight:700;color:#0f766e">Who was checked and not suggested (' + DATA.skippedCount + ')</summary>' +
        '<div style="margin-top:8px">' + DATA.skipped.map(p => '<div style="font-size:12px;color:#64748b;padding:6px 0;border-bottom:1px solid #f1f5f9">' + E(p.name) + ' · ' + E(p.reason) + '</div>').join('') + '</div></details>'
      : '';

    out.innerHTML = body + skipped;

    out.querySelectorAll('button[data-ret]').forEach(b => {
      b.onclick = () => askExchange(b.getAttribute('data-person'), b.getAttribute('data-ret'), b);
    });
    out.querySelectorAll('button[data-oneway]').forEach(b => {
      b.onclick = () => ask([b.getAttribute('data-oneway')]);
    });
    out.querySelectorAll('.cv-row').forEach(r => {
      const id = r.getAttribute('data-id');
      const box = r.querySelector('.cv-pick');
      if (!box || box.disabled) return;
      box.onchange = () => {
        if (box.checked) PICKED.add(id); else PICKED.delete(id);
        r.classList.toggle('on', box.checked);
        paintAskButton();
      };
    });
    paintAskButton();
  }

  function paintAskButton() {
    const btn = document.getElementById('cover-ask');
    if (!btn) return;
    const n = PICKED.size;
    btn.disabled = n === 0;
    btn.textContent = n === 0 ? 'Choose who to ask' : 'Ask ' + n + (n === 1 ? ' person' : ' people');
  }

  async function find() {
    const btn = document.getElementById('cover-find');
    const out = document.getElementById('cover-out');
    CHOSEN = document.getElementById('cover-shift').value;
    if (!CHOSEN) return;
    btn.disabled = true; btn.textContent = 'Checking the roster…';
    try {
      DATA = await api('/replacements/' + CHOSEN);
      paintResults();
    } catch (e) {
      out.innerHTML = '';
      toast('error', e.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Find who can cover';
    }
  }

  /* One colleague, one of their shifts: a real exchange request. */
  async function askExchange(personId, returnShiftId, btn) {
    if (!DATA) return;
    if (btn) btn.disabled = true;
    try {
      const r = await api('/replacements/' + DATA.shift.id + '/ask', { method: 'POST', body: JSON.stringify({ userId: personId, returnShiftId: returnShiftId }) });
      const names = (r.asked || []).map(a => a.name);
      DATA = await api('/replacements/' + DATA.shift.id);
      paintResults();
      showBanner(names.length
        ? 'Swap asked: ' + names.join(', ') + ' sees both shifts and can accept. You confirm after they do, then it goes through like any other swap.'
        : 'That ask did not go through. ' + (((r.refused || [])[0] || {}).reason || ''));
    } catch (e) { toast('error', e.message); if (btn) btn.disabled = false; }
  }

  /* After a swap moves on, reload the page state so nothing keeps showing a
     request that is already accepted or finished. */
  async function refreshAll() {
    try { if (typeof realReload === 'function') await realReload(); } catch (_) {}
  }

  function showBanner(text) {
    const out = document.getElementById('cover-out');
    if (!out) return;
    const old = document.getElementById('cv-banner');
    if (old) old.remove();
    out.insertAdjacentHTML('afterbegin', '<section class="card" id="cv-banner" style="padding:16px;margin-bottom:14px;border-left:4px solid #0f766e"><p style="font-size:14px;font-weight:700;margin:0">' + E(text) + '</p></section>');
  }

  async function ask(idsArg) {
    if (!DATA) return;
    const ids = idsArg || [...PICKED];
    if (!ids.length) return;
    const btn = document.getElementById('cover-ask');
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    try {
      const r = await api('/replacements/' + DATA.shift.id + '/ask', { method: 'POST', body: JSON.stringify({ userIds: ids }) });
      const names = (r.asked || []).map(a => a.name);
      DATA = await api('/replacements/' + DATA.shift.id);
      paintResults();
      const out = document.getElementById('cover-out');
      const msg = names.length
        ? 'Asked ' + names.join(', ') + '. They can accept from Swap Requests, then the manager approves it like any other swap.'
        : 'Nobody new was asked.';
      const refused = (r.refused || []).map(f => f.name + ' · ' + f.reason).join(' · ');
      out.insertAdjacentHTML('afterbegin', '<section class="card" style="padding:16px;margin-bottom:14px;border-left:4px solid #0f766e"><p style="font-size:14px;font-weight:700;margin:0">' + E(msg) + '</p>' + (refused ? '<p class="cv-note" style="margin:6px 0 0">' + E(refused) + '</p>' : '') + '</section>');
    } catch (e) {
      toast('error', e.message);
      if (btn) { btn.disabled = false; paintAskButton(); }
    }
  }


  /* ---------- the Swap page: asks to answer, and swaps to confirm ----------
     A direct ask creates a normal swap request, so both sides need one obvious
     place: the person asked accepts there, the requester confirms after them. */
  async function paintIncoming() {
    const host = document.getElementById('pg-swaps') || document.getElementById('pg-trade');
    if (!host || !host.classList.contains('on')) return;
    let box = document.getElementById('cv-incoming');
    try {
      const me = (typeof ME !== 'undefined' && ME) ? String(ME.id) : '';
      const openD = await api('/swaps?status=Open');
      const propD = await api('/swaps?status=Proposed');
      const open = (openD.swaps || []).filter(s => s.requester && String(s.requester._id) !== me);
      const waiting = (propD.swaps || []).filter(s => s.status === 'Proposed' && s.requester && String(s.requester._id) === me);
      const byShift = {};
      for (const s of open) { const k = s.requesterShift ? String(s.requesterShift._id) : String(s._id); if (!byShift[k]) byShift[k] = s; }
      const asks = Object.values(byShift);
      if (!asks.length && !waiting.length) { if (box) box.remove(); return; }

      const leg = sh => sh ? E(fmtDate(sh.date) + ' · ' + sh.startTime + '-' + sh.endTime) : '';
      const askRow = s => {
        const theirs = s.requesterShift || {};
        const mineSh = s.acceptorShift;
        const swap = s.mode === 'Exchange' && mineSh;
        return '<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #f1f5f9;flex-wrap:wrap">' +
          '<div style="flex:1;min-width:180px">' +
            '<div style="font-size:13px;font-weight:700">' + E(s.requester.name) + (swap ? ' wants to swap' : ' needs cover') + '</div>' +
            '<div style="font-size:12px;color:#64748b">their ' + leg(theirs) + '</div>' +
            (swap ? '<div style="font-size:12px;color:#64748b">your ' + leg(mineSh) + ' in return</div>' : '') +
          '</div>' +
          '<button class="btn bp" data-accept="' + E(s._id) + '" data-shift="' + E(swap ? mineSh._id : '') + '" style="flex:0 0 auto">' + (swap ? 'Accept swap' : 'Cover this shift') + '</button>' +
        '</div>';
      };
      const waitRow = s => {
        const theirs = s.requesterShift || {};
        return '<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #f1f5f9;flex-wrap:wrap">' +
          '<div style="flex:1;min-width:180px">' +
            '<div style="font-size:13px;font-weight:700">' + E((s.acceptor && s.acceptor.name) || 'Your colleague') + ' accepted</div>' +
            '<div style="font-size:12px;color:#64748b">your ' + leg(theirs) + ' for their ' + leg(s.acceptorShift) + '</div>' +
          '</div>' +
          '<button class="btn bp" data-confirm="' + E(s._id) + '" style="flex:0 0 auto">Confirm the swap</button>' +
        '</div>';
      };

      const html = '<section class="card" id="cv-incoming" style="padding:16px;margin:0 0 14px;border-left:4px solid #0f766e">' +
        (asks.length ? '<p style="font-size:13px;font-weight:800;margin:0 0 4px">Asked to cover or swap</p>' + asks.map(askRow).join('') : '') +
        (waiting.length ? '<p style="font-size:13px;font-weight:800;margin:' + (asks.length ? '12px' : '0') + ' 0 4px">Waiting for your confirmation</p>' + waiting.map(waitRow).join('') : '') +
        '<p class="cv-note" style="margin:8px 0 0">Accepting a swap sends it back to the other person to confirm, then it completes like any other swap.</p></section>';

      if (box) box.outerHTML = html; else host.insertAdjacentHTML('afterbegin', html);
      box = document.getElementById('cv-incoming');
      box.querySelectorAll('button[data-accept]').forEach(b => {
        b.onclick = async () => {
          b.disabled = true; b.textContent = 'Working…';
          try {
            const body = b.getAttribute('data-shift') ? { shiftId: b.getAttribute('data-shift') } : {};
            await api('/swaps/' + b.getAttribute('data-accept') + '/accept', { method: 'POST', body: JSON.stringify(body) });
            toast('success', 'Accepted — the other person confirms next');
            await refreshAll();
            paintIncoming();
          } catch (e) { toast('error', e.message); b.disabled = false; b.textContent = 'Try again'; }
        };
      });
      box.querySelectorAll('button[data-confirm]').forEach(b => {
        b.onclick = async () => {
          b.disabled = true; b.textContent = 'Confirming…';
          try {
            const r = await api('/swaps/' + b.getAttribute('data-confirm') + '/consent', { method: 'POST', body: JSON.stringify({}) });
            toast('success', r && r.auto ? 'Swap completed — both schedules are updated' : 'Confirmed — waiting for the manager');
            await refreshAll();
            paintIncoming();
          } catch (e) { toast('error', e.message); b.disabled = false; b.textContent = 'Try again'; }
        };
      });
    } catch (e) { /* the Swap page is not the place to report this */ }
  }

  document.getElementById('cover-find').onclick = find;
  document.getElementById('cover-shift').onchange = () => { CHOSEN = document.getElementById('cover-shift').value; DATA = null; document.getElementById('cover-out').innerHTML = ''; };
  document.addEventListener('click', e => { if (e.target && e.target.id === 'cover-ask') ask(); });
})();
