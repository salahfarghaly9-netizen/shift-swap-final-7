/* DEMO: partial swaps with negotiation.

   Trial only. Everything on this page lives in the browser: sample people, sample
   shifts, sample offers. Nothing is sent to the server, nothing is written to the
   real roster, no real offer is created and nobody is notified. Reload and it is
   back to the start. */
(() => {
  const E = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const at = (date, hh) => Date.parse(date + 'T' + hh + ':00Z');
  const fmt = ms => { const d = new Date(ms); return DAY[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.toISOString().slice(11, 16); };
  const hm = ms => new Date(ms).toISOString().slice(11, 16);
  const h = (s, e) => Math.round((e - s) / 3600000 * 10) / 10;
  const isoHour = ms => new Date(ms).toISOString().slice(0, 13) + ':00Z';
  const DAY0 = '2026-12-21';

  const PEOPLE = {
    dana: { name: 'Dana Farouk', initials: 'DF' },
    omar: { name: 'Omar Adel', initials: 'OA' },
    sara: { name: 'Sara Hassan', initials: 'SH' }
  };

  function fresh() {
    return {
      me: 'dana',
      shifts: [
        { id: 'd1', who: 'dana', date: DAY0, s: at(DAY0, '08'), e: at(DAY0, '16'), from: 'own' },
        { id: 'o1', who: 'omar', date: '2026-12-22', s: at('2026-12-22', '08'), e: at('2026-12-22', '16'), from: 'own' },
        { id: 's1', who: 'sara', date: '2026-12-23', s: at('2026-12-23', '08'), e: at('2026-12-23', '16'), from: 'own' }
      ],
      offer: null,
      claims: [],
      log: []
    };
  }
  let S = fresh();
  let draft = null;

  /* ---------- page ---------- */
  const style = document.createElement('style');
  style.textContent = `
    #pg-demo-partial .dp-banner{background:#fffbeb;border-left:4px solid #b45309;border-radius:10px;padding:12px 14px;margin:0 0 14px;font-size:13px}
    #pg-demo-partial .dp-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:14px;margin:0 0 12px}
    #pg-demo-partial .dp-h{font-size:14px;font-weight:800;margin:0 0 6px}
    #pg-demo-partial .dp-s{font-size:12px;color:#64748b;margin:2px 0}
    #pg-demo-partial .dp-b{font-size:12px;font-weight:700;color:#0f766e;margin-top:4px}
    #pg-demo-partial select,#pg-demo-partial input{font-size:12px;padding:5px 6px;border:1px solid #cbd5e1;border-radius:8px;margin:4px 6px 4px 0}
    #pg-demo-partial button{margin:8px 6px 0 0}
    #pg-demo-partial .dp-pill{display:inline-block;background:#ccfbf1;color:#0f766e;border-radius:99px;padding:2px 9px;font-size:11px;font-weight:700;margin-left:6px}
    #pg-demo-partial .dp-warn{color:#b45309;font-weight:700}
    #pg-demo-partial table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}
    #pg-demo-partial td,#pg-demo-partial th{border-bottom:1px solid #f1f5f9;padding:5px 4px;text-align:left}
    #pg-demo-partial .dp-hist{font-size:11px;color:#64748b;margin-top:6px;border-top:1px dashed #e2e8f0;padding-top:6px}
  `;
  document.head.appendChild(style);

  const page = document.createElement('div');
  page.className = 'pg';
  page.id = 'pg-demo-partial';
  page.innerHTML = '<div class="ph"><h2>Partial swaps <span class="dp-pill">DEMO</span></h2>' +
    '<p>A trial of taking part of someone\'s hours and giving something back, with negotiation.</p></div>' +
    '<div id="dp-body"></div>';
  const anchor = document.getElementById('pg-swaps') || document.getElementById('pg-dash');
  if (anchor) anchor.parentElement.appendChild(page);

  function placeNav(id) {
    const box = document.getElementById(id);
    if (!box || box.querySelector('.ni[data-p="demo-partial"]')) return;
    const b = document.createElement('button');
    b.className = 'ni';
    b.setAttribute('data-p', 'demo-partial');
    b.setAttribute('data-more', 'demo-partial');
    b.innerHTML = '<span class="nic">🧪</span> Partial swaps <span class="dp-pill">DEMO</span>';
    b.onclick = () => go('demo-partial');
    const cov = box.querySelector('.ni[data-p="cover"]');
    if (cov && cov.nextSibling) box.insertBefore(b, cov.nextSibling); else box.appendChild(b);
  }
  ['v3-morebox', 'v3-sbquick', 'ne'].forEach(placeNav);
  setTimeout(() => ['v3-morebox', 'v3-sbquick'].forEach(placeNav), 700);
  setTimeout(() => ['v3-morebox', 'v3-sbquick'].forEach(placeNav), 2200);
  try { if (typeof TITLES === 'object' && TITLES) TITLES['demo-partial'] = 'Partial swaps (demo)'; } catch (_) {}

  /* ---------- helpers ---------- */
  const week = ms => { const d = new Date(ms); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return +d; };
  const weekHours = (who, ms) => { const w = week(ms); return S.shifts.filter(s => s.who === who && s.s >= w && s.s < w + 7 * 86400000).reduce((n, s) => n + h(s.s, s.e), 0); };
  const nameOf = who => PEOPLE[who].name;
  const remaining = () => S.offer ? S.offer.windows : [];

  function hourSelect(name, from, to, sel) {
    let out = '';
    for (let t = from; t <= to; t += 3600000) out += '<option value="' + isoHour(t) + '"' + (isoHour(t) === sel ? ' selected' : '') + '>' + hm(t) + '</option>';
    return out;
  }

  /* ---------- render ---------- */
  function paint() {
    const body = document.getElementById('dp-body');
    if (!body) return;
    const offer = S.offer;
    const me = S.me;
    let html = '<div class="dp-banner"><b>Trial only.</b> This page runs on sample people and sample shifts inside your browser. Nothing here changes anyone\'s real schedule, creates a real offer or notifies anyone. Reload to start again.</div>';

    html += '<div class="dp-card"><div class="dp-h">Acting as</div><div class="dp-s">Switch between the sample people to play each side.</div>' +
      Object.keys(PEOPLE).map(k => '<button class="btn ' + (me === k ? 'bp' : '') + '" data-me="' + k + '">' + E(PEOPLE[k].name) + '</button>').join('') +
      '<button class="btn" data-reset="1">Reset demo</button></div>';

    /* offer */
    if (!offer) {
      html += '<div class="dp-card"><div class="dp-h">No offer yet</div><div class="dp-s">Dana has a Mon 21 Dec 08:00-16:00 shift (8 h). Post it as an offer for the team.</div>' +
        '<button class="btn bp" data-post="1">Post Dana\'s 8-hour offer</button></div>';
    } else {
      const rem = offer.windows.reduce((n, w) => n + h(w.s, w.e), 0);
      html += '<div class="dp-card"><div class="dp-h">Dana\'s offer' + (rem ? ' · ' + rem + ' h still open' : ' · fully taken') + '</div>' +
        offer.windows.map(w => '<div class="dp-s">' + E(fmt(w.s) + ' – ' + hm(w.e)) + ' (' + h(w.s, w.e) + ' h)</div>').join('') +
        '<div class="dp-b">Dana\'s week: ' + weekHours('dana', at(DAY0, '08')) + ' h</div></div>';
    }

    /* claim form */
    if (offer && me !== 'dana' && remaining().length) {
      const w = remaining()[0];
      const my = S.shifts.filter(s => s.who === me).sort((a, b) => a.s - b.s)[0];
      const d = draft && draft.by === me ? draft : { by: me, takeS: isoHour(w.s), takeE: isoHour(Math.min(w.e, w.s + 2 * 3600000)), giveS: isoHour(my.s), giveE: isoHour(Math.min(my.e, my.s + 2 * 3600000)), note: '' };
      draft = d;
      const takeH = h(Date.parse(d.takeS), Date.parse(d.takeE));
      const giveH = h(Date.parse(d.giveS), Date.parse(d.giveE));
      const myAfter = weekHours(me, my.s) - giveH + takeH;
      const danaAfter = weekHours('dana', w.s) - takeH + giveH;
      html += '<div class="dp-card"><div class="dp-h">Take part of the hours · as ' + E(nameOf(me)) + '</div>' +
        '<div class="dp-s">Hours you want: <select data-f="takeS">' + hourSelect('takeS', w.s, w.e - 3600000, d.takeS) + '</select> to <select data-f="takeE">' + hourSelect('takeE', w.s + 3600000, w.e, d.takeE) + '</select> (' + takeH + ' h)</div>' +
        '<div class="dp-s">From your shift ' + E(fmt(my.s) + ' – ' + hm(my.e)) + ': <select data-f="giveS">' + hourSelect('giveS', my.s, my.e - 3600000, d.giveS) + '</select> to <select data-f="giveE">' + hourSelect('giveE', my.s + 3600000, my.e, d.giveE) + '</select> (' + giveH + ' h)</div>' +
        '<div class="dp-s"><input data-f="note" value="' + E(d.note) + '" placeholder="Note (optional)" style="width:100%"></div>' +
        '<div class="dp-b">Your week: ' + weekHours(me, my.s) + ' h → ' + Math.round(myAfter * 10) / 10 + ' h' + (myAfter < 43 ? ' <span class="dp-warn">(under 43 h, warning only)</span>' : '') + '</div>' +
        '<div class="dp-b">Dana\'s week: ' + weekHours('dana', w.s) + ' h → ' + Math.round(danaAfter * 10) / 10 + ' h' + (danaAfter < 43 ? ' <span class="dp-warn">(under 43 h, warning only)</span>' : '') + '</div>' +
        '<button class="btn bp" data-claim="1">Send the claim</button></div>';
    }

    /* claims */
    for (const c of S.claims) {
      if (c.status === 'Declined' || c.status === 'Withdrawn') continue;
      const turnOwner = c.turn === 'owner';
      const canAct = (turnOwner && me === 'dana') || (!turnOwner && me === c.by);
      const mine = me === c.by;
      const takeH = h(c.takeS, c.takeE), giveH = h(c.giveS, c.giveE);
      html += '<div class="dp-card"><div class="dp-h">' + E(nameOf(c.by)) + ' wants ' + takeH + ' h of the offer · ' + E(c.status.toLowerCase()) + '</div>' +
        '<div class="dp-s">takes ' + E(fmt(c.takeS) + ' – ' + hm(c.takeE)) + '</div>' +
        '<div class="dp-s">gives ' + E(fmt(c.giveS) + ' – ' + hm(c.giveE)) + ' (' + giveH + ' h)</div>' +
        (c.status === 'Agreed'
          ? '<div class="dp-b">Agreed. ' + (c.confirmations.length ? nameOf(c.confirmations[0]) + ' confirmed.' : 'Both sides need to confirm.') + '</div>' +
            (c.confirmations.indexOf('dana') < 0 ? '<button class="btn bp" data-confirm="' + c.id + '" data-who="dana">Confirm as Dana</button>' : '') +
            (c.confirmations.indexOf(c.by) < 0 ? '<button class="btn bp" data-confirm="' + c.id + '" data-who="' + c.by + '">Confirm as ' + E(nameOf(c.by)) + '</button>' : '')
          : '') +
        (['Proposed', 'Countered'].includes(c.status) && canAct
          ? '<button class="btn bp" data-accept="' + c.id + '">Accept</button>' +
            '<button class="btn" data-counter="' + c.id + '">Counter</button>' +
            '<button class="btn" data-decline="' + c.id + '">Decline</button>'
          : '') +
        (['Proposed', 'Countered'].includes(c.status) && !canAct ? '<div class="dp-s">Waiting for ' + E(turnOwner ? 'Dana' : nameOf(c.by)) + ' to answer.</div>' : '') +
        (draft && draft.counterId === c.id
          ? '<div style="margin-top:8px;border-top:1px dashed #e2e8f0;padding-top:8px">' +
              '<div class="dp-s">They take: <select data-cf="takeS">' + hourSelect('takeS', c.offerS, c.offerE - 3600000, draft.takeS) + '</select> to <select data-cf="takeE">' + hourSelect('takeE', c.offerS + 3600000, c.offerE, draft.takeE) + '</select></div>' +
              '<div class="dp-s">They give: <select data-cf="giveS">' + hourSelect('giveS', c.myS, c.myE - 3600000, draft.giveS) + '</select> to <select data-cf="giveE">' + hourSelect('giveE', c.myS + 3600000, c.myE, draft.giveE) + '</select></div>' +
              '<button class="btn bp" data-sendcounter="' + c.id + '">Send counter</button>' +
              '<button class="btn" data-cancelcounter="1">Cancel</button>' +
            '</div>' : '') +
        '<div class="dp-hist">' + c.history.map(x => '<div>' + E(x) + '</div>').join('') + '</div>' +
        '</div>';
    }

    /* roster */
    html += '<div class="dp-card"><div class="dp-h">Demo roster</div>' +
      Object.keys(PEOPLE).map(k => {
        const rows = S.shifts.filter(s => s.who === k).sort((a, b) => a.s - b.s);
        return '<div class="dp-s" style="margin-top:8px"><b>' + E(PEOPLE[k].name) + '</b> · week ' + weekHours(k, rows[0] ? rows[0].s : at(DAY0, '08')) + ' h</div>' +
          '<table><tbody>' + rows.map(s => '<tr><td>' + E(fmt(s.s)) + ' – ' + hm(s.e) + '</td><td>' + h(s.s, s.e) + ' h</td><td>' + E(s.from === 'own' ? 'own shift' : 'from ' + nameOf(s.from)) + '</td></tr>').join('') + '</tbody></table>';
      }).join('') + '</div>';

    body.innerHTML = html;
    wire(body);
  }

  function wire(body) {
    body.querySelectorAll('[data-me]').forEach(b => b.onclick = () => { S.me = b.getAttribute('data-me'); draft = null; paint(); });
    body.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => { S = fresh(); draft = null; paint(); });
    body.querySelectorAll('[data-post]').forEach(b => b.onclick = () => {
      S.offer = { owner: 'dana', windows: [{ s: at(DAY0, '08'), e: at(DAY0, '16') }] };
      S.log.push('Dana posted an 8 h offer for Mon 21 Dec 08:00-16:00.');
      paint();
    });
    body.querySelectorAll('[data-f]').forEach(el => el.onchange = () => {
      const f = el.getAttribute('data-f');
      if (draft) draft[f] = el.value;
      paint();
    });
    body.querySelectorAll('[data-cf]').forEach(el => el.onchange = () => {
      const f = el.getAttribute('data-cf');
      if (draft) draft[f] = el.value;
      paint();
    });
    body.querySelectorAll('[data-claim]').forEach(b => b.onclick = () => {
      const w = remaining()[0];
      const c = {
        id: 'c' + (S.claims.length + 1), by: draft.by, status: 'Proposed', turn: 'owner',
        takeS: Date.parse(draft.takeS), takeE: Date.parse(draft.takeE), giveS: Date.parse(draft.giveS), giveE: Date.parse(draft.giveE),
        offerS: w.s, offerE: w.e,
        myS: S.shifts.filter(s => s.who === draft.by)[0].s, myE: S.shifts.filter(s => s.who === draft.by)[0].e,
        confirmations: [], history: [nameOf(draft.by) + ' claimed ' + h(Date.parse(draft.takeS), Date.parse(draft.takeE)) + ' h and offered ' + h(Date.parse(draft.giveS), Date.parse(draft.giveE)) + ' h back' + (draft.note ? ' · ' + draft.note : '')]
      };
      S.claims.push(c); draft = null; paint();
    });
    body.querySelectorAll('[data-accept]').forEach(b => b.onclick = () => {
      const c = S.claims.find(x => x.id === b.getAttribute('data-accept'));
      c.status = 'Agreed'; c.confirmations = [];
      c.history.push((S.me === 'dana' ? 'Dana' : nameOf(c.by)) + ' accepted');
      paint();
    });
    body.querySelectorAll('[data-decline]').forEach(b => b.onclick = () => {
      const c = S.claims.find(x => x.id === b.getAttribute('data-decline'));
      c.status = 'Declined'; c.history.push((S.me === 'dana' ? 'Dana' : nameOf(c.by)) + ' declined');
      paint();
    });
    body.querySelectorAll('[data-counter]').forEach(b => b.onclick = () => {
      const c = S.claims.find(x => x.id === b.getAttribute('data-counter'));
      draft = { counterId: c.id, takeS: isoHour(c.takeS), takeE: isoHour(c.takeE), giveS: isoHour(c.giveS), giveE: isoHour(c.giveE) };
      paint();
    });
    body.querySelectorAll('[data-cancelcounter]').forEach(b => b.onclick = () => { draft = null; paint(); });
    body.querySelectorAll('[data-sendcounter]').forEach(b => b.onclick = () => {
      const c = S.claims.find(x => x.id === b.getAttribute('data-sendcounter'));
      c.takeS = Date.parse(draft.takeS); c.takeE = Date.parse(draft.takeE);
      c.giveS = Date.parse(draft.giveS); c.giveE = Date.parse(draft.giveE);
      c.status = 'Countered'; c.turn = c.turn === 'owner' ? 'claimant' : 'owner';
      c.history.push((S.me === 'dana' ? 'Dana' : nameOf(c.by)) + ' countered: ' + h(c.takeS, c.takeE) + ' h for ' + h(c.giveS, c.giveE) + ' h back');
      draft = null; paint();
    });
    body.querySelectorAll('[data-confirm]').forEach(b => b.onclick = () => {
      const c = S.claims.find(x => x.id === b.getAttribute('data-confirm'));
      const who = b.getAttribute('data-who');
      if (c.confirmations.indexOf(who) < 0) c.confirmations.push(who);
      if (c.confirmations.length === 2) complete(c);
      paint();
    });
  }

  /* the split: only the claimed slice moves, the rest of the offer stays open */
  function splitShift(shiftId, sliceStart, sliceEnd, toWho) {
    const i = S.shifts.findIndex(s => s.id === shiftId);
    const s = S.shifts[i];
    const pieces = [];
    if (s.s < sliceStart) pieces.push({ ...s, id: s.id + 'a', e: sliceStart });
    pieces.push({ id: s.id + 'm' + Math.random().toString(36).slice(2, 6), who: toWho, date: s.date, s: sliceStart, e: sliceEnd, from: s.who });
    if (sliceEnd < s.e) pieces.push({ ...s, id: s.id + 'b', s: sliceEnd });
    S.shifts.splice(i, 1, ...pieces);
  }

  function complete(c) {
    const danaShift = S.shifts.filter(s => s.who === 'dana' && s.s <= c.takeS && c.takeE <= s.e)[0];
    const theirShift = S.shifts.filter(s => s.who === c.by && s.s <= c.giveS && c.giveE <= s.e)[0];
    if (!danaShift || !theirShift) { c.history.push('The shifts changed, so nothing moved.'); return; }
    splitShift(danaShift.id, c.takeS, c.takeE, c.by);
    splitShift(theirShift.id, c.giveS, c.giveE, 'dana');
    /* the rest of the offer stays open, minus the slice that moved */
    const win = S.offer.windows[0];
    const rest = [];
    if (win.s < c.takeS) rest.push({ s: win.s, e: c.takeS });
    if (c.takeE < win.e) rest.push({ s: c.takeE, e: win.e });
    S.offer.windows = rest;
    c.status = 'Done';
    c.history.push('Both confirmed. ' + h(c.takeS, c.takeE) + ' h moved to ' + nameOf(c.by) + ' and ' + h(c.giveS, c.giveE) + ' h moved to Dana. ' + rest.reduce((n, w) => n + h(w.s, w.e), 0) + ' h of the offer is still open.');
  }

  if (typeof window.go === 'function' && !window.go.__demoPartial) {
    const base = window.go;
    window.go = function (p) { base(p); if (p === 'demo-partial') setTimeout(paint, 40); };
    window.go.__demoPartial = true;
  }
})();
