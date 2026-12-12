/* demo.js — Demo preview that mirrors the real app with fake staff.
   Everything here is sample data held in memory: no request reaches the server,
   nothing is saved, and no real staff record is read or written. */
(() => {
if (window.__DEMO_LOADED) return; window.__DEMO_LOADED = true;

const pad = n => String(n).padStart(2,'0');
const isoOf = d => d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate());
function startOfWeek(){
  const n = new Date();
  const d = new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay()+6)%7));
  return d;
}
const addD = (d,n) => { const x = new Date(d.getTime()); x.setUTCDate(x.getUTCDate()+n); return x; };
const stamp = (dateStr, hm) => Date.parse(dateStr+'T'+hm+':00');

const DAYSETS = [[0,1,2,3,4],[1,2,3,4,6],[0,2,3,5,6],[0,1,3,4,5],[2,3,4,5,6],[1,2,4,5,6]];
const SLOTS = [['09:00','17:00','Morning'],['14:00','22:00','Afternoon'],['22:00','06:00','Night'],['08:00','16:00','Morning']];

let BUILT = null;
function build(){
  if (BUILT) return BUILT;
  const src = (typeof USERS !== 'undefined' && Array.isArray(USERS)) ? USERS : [];
  const people = src.map(u => ({
    _id: u.id, name: u.name, email: u.email, department: u.dept,
    role: u.role === 'manager' ? 'manager' : 'employee',
    membership: 'approved', isActive: true,
    swapStats: { sent: (u.sw&&u.sw.s)||0, received: (u.sw&&u.sw.r)||0, completed: (u.sw&&u.sw.c)||0 }
  }));
  const w0 = startOfWeek();
  const shifts = [], roster = [];
  people.forEach((p, i) => {
    const days = DAYSETS[i % DAYSETS.length];
    const slot = SLOTS[i % SLOTS.length];
    const entries = [];
    for (let w = 0; w < 3; w++) {
      const wk = addD(w0, w*7);
      for (let d = 0; d < 7; d++) {
        const date = isoOf(addD(wk, d));
        const works = days.includes(d);
        const leave = (i === 2 && w === 0 && d === 3);
        if (leave) {
          entries.push({ date, startTime:'00:00', endTime:'00:00', type:'AnnualLeave', workMode:'Unspecified' });
          continue;
        }
        if (!works) { entries.push({ date, startTime:'00:00', endTime:'00:00', type:'Off', workMode:'Unspecified' }); continue; }
        const workMode = (d % 3 === 0) ? 'Office' : 'Home';
        entries.push({ date, startTime: slot[0], endTime: slot[1], type: slot[2], workMode });
        shifts.push({ _id: 'sh-'+p._id+'-'+date, user: p._id, date, startTime: slot[0], endTime: slot[1],
          type: slot[2], status: 'Confirmed', department: p.department, workMode });
      }
    }
    roster.push({ _id: 'rp-'+p._id, name: p.name, hrCode: 'NC-' + (1001 + i), linkedUser: p._id, entries });
  });

  const byId = id => people.find(x => x._id === id);
  const nextWeek = addD(w0, 7);
  const offer = (ownerId, dayOffset, fromH, toH, wantFromH, wantToH, wantDay) => {
    const date = isoOf(addD(nextWeek, dayOffset));
    const wdate = isoOf(addD(nextWeek, wantDay));
    return {
      _id: 'of-'+ownerId,
      owner: { _id: ownerId, name: byId(ownerId).name, department: byId(ownerId).department },
      department: byId(ownerId).department,
      start: stamp(date, pad(fromH)+':00'), end: stamp(date, pad(toH)+':00'),
      wantStart: stamp(wdate, pad(wantFromH)+':00'), wantEnd: stamp(wdate, pad(wantToH)+':00'),
      returnOptions: [{ start: stamp(wdate, pad(wantFromH)+':00'), end: stamp(wdate, pad(wantToH)+':00') }],
      status: 'Open', partner: null, confirmations: [], createdAt: Date.now() - 3600000,
      shift: { _id: 'sh-'+ownerId+'-'+date, workMode: 'Home' }
    };
  };

  const openOffer = offer('u3', 2, 14, 22, 9, 17, 4);
  const a = offer('u4', 1, 9, 17, 9, 17, 5);
  const b = offer('u8', 5, 9, 17, 9, 17, 1);
  a.status = b.status = 'Matched';
  a.partner = b._id; b.partner = a._id;
  a.confirmations = ['u4']; b.confirmations = [];

  const accepted = {
    _id: 'sw-u6', mode: 'Exchange', status: 'Accepted', urgency: 'Normal',
    requester: { _id: 'u6', name: byId('u6').name, department: byId('u6').department },
    requesterShift: { date: isoOf(addD(nextWeek, 2)), startTime: '09:00', endTime: '17:00', type: 'Morning', department: byId('u6').department },
    acceptor: { _id: 'u9', name: byId('u9').name },
    acceptorShift: { date: isoOf(addD(nextWeek, 5)), startTime: '09:00', endTime: '17:00', type: 'Morning', department: byId('u9').department },
    reason: 'Clinic appointment', availableTimes: 'Friday day shift',
    createdAt: Date.now() - 1800000, updatedAt: Date.now() - 900000
  };
  const swaps = [accepted, {
    _id: 'sw-u5', mode: 'Coverage', status: 'Open', urgency: 'Medium',
    requester: { _id: 'u5', name: byId('u5').name, department: byId('u5').department },
    requesterShift: { date: isoOf(addD(nextWeek, 3)), startTime: '14:00', endTime: '22:00', type: 'Afternoon', department: byId('u5').department },
    reason: 'Family event', availableTimes: 'Any afternoon that week',
    createdAt: Date.now() - 7200000, updatedAt: Date.now() - 7200000
  }];

  BUILT = { people, shifts, roster, offers: [openOffer, a, b], swaps,
    policy: { managerApproval: false, minRestHours: null },
    notifications: [
      { _id:'n1', title:'Swap offer published', message:'Your offer is open to the team. You will be told when someone matches it.', type:'market', createdAt: Date.now()-3600000, isRead:false },
      { _id:'n2', title:'Schedule reminder', message:'Your shifts for this week are in My schedule.', type:'reminder', createdAt: Date.now()-90000000, isRead:true }
    ],
    settings: { reminderMinutes: 30, emailNotifications: true, pushEnabled: false, timezone: 'Africa/Cairo' },
    email: { enabled: true, host: '', port: 465, user: 'nc.shiftswap@gmail.com', from: 'nc.shiftswap@gmail.com', hasPassword: true },
    breaks: null
  };
  return BUILT;
}

const ok = o => Object.assign({ success: true }, o || {});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const myId = () => (window.__DEMO_ME || 'u1');
const me = () => build().people.find(p => p._id === myId()) || build().people[0];

async function demoApi(path, opt) {
  opt = opt || {};
  const method = (opt.method || 'GET').toUpperCase();
  const body = opt.body ? JSON.parse(opt.body) : {};
  const qIndex = path.indexOf('?');
  const p = qIndex === -1 ? path : path.slice(0, qIndex);
  const q = new URLSearchParams(qIndex === -1 ? '' : path.slice(qIndex + 1));
  const D = build();
  await sleep(90);

  /* ---- session ---- */
  if (p === '/auth/me') return ok({ user: me() });

  /* ---- people ---- */
  if (p === '/users' && method === 'GET') return ok({ count: D.people.length, users: D.people });
  if (/^\/users\/[^/]+\/reset-password$/.test(p)) return ok({ message: 'Demo preview: no password is changed.' });
  if (/^\/users\/[^/]+$/.test(p) && method === 'PATCH') {
    const id = p.split('/')[2];
    const u = D.people.find(x => x._id === id);
    if (u) { if (body.department) u.department = body.department; if (body.membership) u.membership = body.membership; if (body.isActive !== undefined) u.isActive = body.isActive; if (body.role) u.role = body.role; }
    return ok({ user: u });
  }
  if (/^\/users\/[^/]+$/.test(p)) { const u = D.people.find(x => x._id === p.split('/')[2]); return u ? ok({ user: u }) : Promise.reject(new Error('Not found')); }

  /* ---- shifts ---- */
  if (p === '/shifts/my') {
    const week = q.get('week');
    let list = D.shifts.filter(s => s.user === myId());
    if (week) { const days = new Set(Array.from({length:7},(_,i)=>isoOf(addD(new Date(week+'T00:00:00Z'), i)))); list = list.filter(s => days.has(s.date)); }
    return ok({ shifts: list });
  }
  if (p === '/shifts') {
    const uid = q.get('userId');
    const list = D.shifts.filter(s => !uid || s.user === uid);
    return ok({ shifts: list });
  }

  /* ---- team roster ---- */
  if (p === '/team-roster') return ok({ people: D.roster });
  if (p === '/team-roster/me-status') return ok({ linked: true, hasShifts: D.shifts.some(s => s.user === myId()) });
  if (/^\/team-roster\/[^/]+\/link$/.test(p)) return ok({ shifts: 0 });

  /* ---- market ---- */
  if (p === '/market' && method === 'GET') return ok({ offers: D.offers, policy: D.policy, restChecks: {}, weeklyHours: {} });
  if (p === '/market/policy' && method === 'GET') return ok({ policy: D.policy });
  if (p === '/market/policy' && method === 'PUT') { D.policy = { managerApproval: !!body.managerApproval, minRestHours: body.minRestHours }; return ok(); }
  if (p === '/market/summary/weekly') {
    const approved = D.offers.filter(o => o.status === 'Approved');
    return ok({ weekStart: isoOf(startOfWeek()), marketExchanges: approved.length/2,
      marketHours: approved.reduce((n,o)=>n+(o.end-o.start),0)/7200000/2,
      swapsApproved: 0, awaitingConfirmation: Math.floor(D.offers.filter(o=>o.status==='Matched').length/2) });
  }
  if (p === '/market' && method === 'POST') {
    const shift = D.shifts.find(s => s._id === body.shiftId);
    if (!shift) return Promise.reject(new Error('Choose one of your own shifts.'));
    const opts = Array.isArray(body.returnOptions) && body.returnOptions.length ? body.returnOptions
      : [{ start: body.wantStart, end: body.wantEnd }];
    const o = {
      _id: 'of-'+myId()+'-'+Date.now(), owner: { _id: myId(), name: me().name, department: me().department },
      department: me().department, start: Date.parse(body.start), end: Date.parse(body.end),
      wantStart: Date.parse(opts[0].start), wantEnd: Date.parse(opts[0].end),
      returnOptions: opts.map(w => ({ start: Date.parse(w.start), end: Date.parse(w.end) })),
      status: 'Open', partner: null, confirmations: [], createdAt: Date.now(),
      shift: { _id: shift._id, workMode: shift.workMode }
    };
    const hours = (o.end - o.start) / 3600000;
    const match = D.offers.find(x => x.status === 'Open' && x.owner._id !== myId()
      && x.department === o.department && Math.abs((x.end - x.start)/3600000 - hours) < 0.01);
    D.offers.unshift(o);
    if (match) { o.status = 'Matched'; match.status = 'Matched'; o.partner = match._id; match.partner = o._id; }
    return ok({ matched: !!match, offer: o });
  }
  if (/^\/market\/[^/]+\/(withdraw|decline|confirm|approve|reject)$/.test(p)) {
    const [, , id, action] = p.split('/');
    const o = D.offers.find(x => x._id === id);
    if (!o) return Promise.reject(new Error('That offer is no longer available.'));
    const partner = D.offers.find(x => x._id === o.partner);
    if (action === 'withdraw') { o.status = 'Withdrawn'; o.confirmations = []; if (partner) { partner.status='Open'; partner.partner=null; partner.confirmations=[]; } return ok(); }
    if (action === 'reject') { o.status = 'Rejected'; if (partner) partner.status = 'Rejected'; return ok(); }
    if (action === 'decline') { o.status='Open'; o.partner=null; o.confirmations=[]; if (partner) { partner.status='Open'; partner.partner=null; partner.confirmations=[]; } return ok(); }
    if (action === 'approve') { o.status='Approved'; if (partner) partner.status='Approved'; return ok(); }
    if (!o.confirmations.includes(myId())) o.confirmations.push(myId());
    const otherOk = partner && (partner.confirmations||[]).some(x => x === partner.owner._id);
    const both = o.confirmations.some(x => x === o.owner._id) && otherOk;
    if (both) { o.status='Approved'; partner.status='Approved'; }
    return ok({ complete: !!both });
  }

  /* ---- whole-shift swap requests ---- */
  if (p === '/swaps' && method === 'GET') {
    let list = D.swaps;
    if (q.get('status')) list = list.filter(s => s.status === q.get('status'));
    if (q.get('mine') === 'true') list = list.filter(s => s.requester._id === myId());
    return ok({ swaps: list });
  }
  if (p === '/swaps/stats/summary') {
    const s = D.swaps;
    return ok({ stats: { open: s.filter(x=>x.status==='Open').length, accepted: s.filter(x=>x.status==='Accepted').length,
      approved: s.filter(x=>x.status==='Approved').length, rejected: s.filter(x=>x.status==='Rejected').length,
      total: s.length, urgent: s.filter(x=>x.urgency==='Urgent'&&x.status==='Open').length } });
  }
  if (p === '/swaps' && method === 'POST') {
    const shift = D.shifts.find(s => s._id === body.shiftId);
    if (!shift) return Promise.reject(new Error('Choose one of your own shifts.'));
    D.swaps.unshift({ _id:'sw-'+Date.now(), mode: body.mode||'Coverage', status:'Open', urgency: body.urgency||'Normal',
      requester: { _id: myId(), name: me().name, department: me().department },
      requesterShift: { date: shift.date, startTime: shift.startTime, endTime: shift.endTime, type: shift.type, department: shift.department },
      reason: body.reason||'', availableTimes: body.availableTimes||'', createdAt: Date.now(), updatedAt: Date.now() });
    return ok();
  }

  /* ---- notifications ---- */
  if (p === '/notifications') return ok({ notifications: D.notifications });
  if (p === '/notifications/settings') return method === 'PUT' ? ok() : ok(D.settings);
  if (p === '/notifications/email-settings') return ok({ settings: D.email });

  /* ---- misc pages ---- */
  if (p === '/breaks') return ok({ session: D.breaks });
  if (p.indexOf('/breaks/') === 0) return ok();
  if (p === '/calendar-feed/settings') return ok({ enabled: false });
  if (p === '/quotes/daily') return ok({ quote: { text: 'Small habits, steady shifts.', author: 'Nextcare' }, saved: false });
  if (p === '/imports/mappings') return ok({ mappings: [] });
  if (p.indexOf('/imports') === 0) return Promise.reject(new Error('Import is off in Demo preview. Nothing is saved there.'));
  if (p.indexOf('/calendar') === 0) return ok({ events: [] });

  return ok();
}

/* ---- take over the data layer while in demo ---- */
const realApi = window.api;
window.api = function (path, opt) {
  if (localStorage.getItem('nc_token') === 'demo') return demoApi(path, opt);
  return realApi(path, opt);
};

function markDemo() {
  const a = document.getElementById('dpDemo'); if (a) a.style.display = '';
  const b = document.getElementById('hdDemo'); if (b) b.style.display = '';
  const g = document.getElementById('gsb');
  if (g) g.textContent = new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'}) + ' · Demo preview — sample data, nothing is saved';
}

function startDemo(key) {
  const D = build();
  let u = D.people.find(x => x._id === key || x.email === String(key).toLowerCase());
  if (!u) u = D.people.find(x => x.role === 'employee') || D.people[0];
  window.__DEMO_ME = u._id;
  localStorage.setItem('nc_token', 'demo');
  REAL = true;
  ME = mapUser(u);
  loadReal().then(() => { boot(); markDemo(); })
    .catch(err => { try { toast('error', err.message); } catch (_) {} });
}

window.loginAs = startDemo;
window.loginEmail = function () { startDemo(document.getElementById('lei').value.trim().toLowerCase()); };
window.logout = function () { localStorage.removeItem('nc_token'); location.reload(); };

/* restore a demo session on reload */
if (localStorage.getItem('nc_token') === 'demo') {
  const pick = window.__DEMO_ME || (function(){ try { return JSON.parse(localStorage.getItem('nc_demo_user')||'null'); } catch(_) { return null; } })();
  const ls = document.getElementById('ls');
  setTimeout(() => {
    if (ls && ls.style.display !== 'none') startDemo(pick || 'u2');
    else markDemo();
  }, 60);
}
})();
