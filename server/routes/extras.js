/* Additions for the Nextcare precert team (December 2026):
   - who is on shift right now
   - one-click week export and a full data export for the manager
   - per-person summary: nights, weekends, hours given and taken, annual leave
   - HTTPS email provider settings, status and test send

   Additive only: no existing route or model behaviour is changed here. */
const express = require('express');
const ExcelJS = require('exceljs');
const Shift = require('../models/Shift');
const User = require('../models/User');
const Swap = require('../models/SwapRequest');
const Offer = require('../models/MarketOffer');
const Balance = require('../models/HourBalance');
const Setting = require('../models/AppSetting');
const RosterPerson = require('../models/RosterPerson');
const { protect, managerOnly } = require('../middleware/auth');
const { notify } = require('../services/notificationService');
const { cairoStart } = require('../services/notificationService');
const { LEAVE_TYPES } = require('../services/dayRules');
const mailer = require('../services/mailer');

const router = express.Router();
router.use(protect);

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TYPE_LABEL = {
  Morning: 'Morning', Afternoon: 'Afternoon', Night: 'Night', Half: 'Half',
  AnnualLeave: 'Annual leave', SickLeave: 'Sick leave', Training: 'Training'
};

function dayName(d) { return DAYS[new Date(d).getUTCDay()]; }
function label(t) { return TYPE_LABEL[t] || t || ''; }
/* A day recorded as EM is stored as AnnualLeave so the swap rules do not change,
   but it is not annual leave: name it for what it is wherever we print it. */
function leaveLabelOf(s) {
  if (s.type === 'AnnualLeave' && s.leaveKind === 'Casual') return 'Casual leave (EM)';
  if (s.type === 'AnnualLeave' && !s.leaveKind) return 'Leave (code not recorded)';
  return label(s.type);
}

/* A shift's real start and end as timestamps. Roster dates and times are Cairo
   wall-clock values, and an end time at or before the start means it runs into
   the next morning (a 22:00-06:00 night shift). */
function shiftWindow(s) {
  const start = +cairoStart(s);
  const [sh, sm] = String(s.startTime).split(':').map(Number);
  const [eh, em] = String(s.endTime).split(':').map(Number);
  let mins = (eh * 60 + em) - (sh * 60 + sm);
  if (mins <= 0) mins += 1440;
  return { start, end: start + mins * 60000 };
}
function hoursOf(s) {
  if (LEAVE_TYPES.includes(s.type)) return 0;
  const w = shiftWindow(s);
  return Math.round((w.end - w.start) / 360000) / 10;
}
function round1(n) { return Math.round((n || 0) * 10) / 10; }
function weekStartOf(v) {
  const base = v ? new Date(v + 'T00:00:00Z') : new Date();
  const s = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  s.setUTCDate(s.getUTCDate() - s.getUTCDay());
  return s;
}
function isNight(s) {
  if (s.type === 'Night') return true;
  const h = Number(String(s.startTime).slice(0, 2));
  return h >= 20 || h < 6;
}
/* The team's week runs Sunday to Saturday and the weekend is Friday and
   Saturday, which is how the imported roster counts it. */
function isWeekend(s) { const d = new Date(s.date).getUTCDay(); return d === 5 || d === 6; }

/* Only one account is linked to a roster name, so the other people's schedule
   lives on the roster row, not on shift records. Anything that reports on the
   team has to read both or most of the team disappears. */
async function unlinkedRosterPeople() {
  const all = await RosterPerson.find().lean();
  return all.filter(p => !p.linkedUser);
}
/* HR codes are what tell two people with the same name apart, so every export
   and the per-person report carries one. */
async function hrCodeByUser() {
  const map = new Map();
  const people = await RosterPerson.find({ linkedUser: { $ne: null } }).select('hrCode linkedUser').lean();
  for (const p of people) map.set(String(p.linkedUser), p.hrCode || '');
  return map;
}
function entryInRange(e, fromISO, toISO) {
  return !!e && typeof e.date === 'string' && e.date >= fromISO && e.date < toISO;
}

async function workbookResponse(res, wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', 'attachment; filename="' + filename + '"');
  res.set('Cache-Control', 'no-store');
  res.send(Buffer.from(buf));
}

/* ── Who is on shift right now ───────────────────────────────────────────── */
router.get('/on-now', async (req, res) => {
  try {
    const now = Date.now();
    const filter = { date: { $gte: new Date(now - 36 * 3600000) }, type: { $nin: LEAVE_TYPES }, status: { $ne: 'Swapped' } };
    if (req.user.role !== 'manager') filter.department = req.user.department;
    else if (req.query.department) filter.department = req.query.department;
    const shifts = await Shift.find(filter).populate('user', 'name department role');
    const on = [];
    for (const s of shifts) {
      const w = shiftWindow(s);
      if (w.start <= now && now < w.end) {
        on.push({
          id: String(s._id),
          name: s.user && s.user.name ? s.user.name : '—',
          department: s.department,
          workMode: s.workMode || 'Unspecified',
          type: s.type,
          startTime: s.startTime,
          endTime: s.endTime,
          until: new Date(w.end).toISOString()
        });
      }
    }
    on.sort((a, b) => a.until.localeCompare(b.until));
    res.json({ success: true, now: new Date(now).toISOString(), count: on.length, on });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/* ── Export one week (Excel) ─────────────────────────────────────────────── */
router.get('/export/week', async (req, res) => {
  try {
    if (req.query.week && !/^\d{4}-\d{2}-\d{2}$/.test(req.query.week)) return res.status(400).json({ success: false, message: 'Invalid week date' });
    const start = weekStartOf(req.query.week);
    const end = new Date(start); end.setUTCDate(start.getUTCDate() + 7);
    const filter = { date: { $gte: start, $lt: end } };
    if (req.user.role !== 'manager') filter.user = req.user._id;
    else if (req.query.department) filter.department = req.query.department;
    const shifts = await Shift.find(filter).populate('user', 'name department').sort({ department: 1, date: 1, startTime: 1 });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Nextcare Shift Swap — Salah Farghaly';
    const ws = wb.addWorksheet('Week ' + start.toISOString().slice(0, 10));
    ws.columns = [
      { header: 'Employee', key: 'name', width: 28 },
      { header: 'HR code', key: 'hrCode', width: 10 },
      { header: 'Department', key: 'department', width: 24 },
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Day', key: 'day', width: 11 },
      { header: 'Start', key: 'start', width: 8 },
      { header: 'End', key: 'end', width: 8 },
      { header: 'Hours', key: 'hours', width: 8 },
      { header: 'Type', key: 'type', width: 14 },
      { header: 'Work mode', key: 'mode', width: 12 },
      { header: 'Status', key: 'status', width: 14 }
    ];
    ws.getRow(1).font = { bold: true };
    const hrWeek = await hrCodeByUser();
    for (const s of shifts) {
      ws.addRow({
        name: (s.user && s.user.name) || '—',
        hrCode: hrWeek.get(String(s.user && s.user._id)) || '',
        department: s.department,
        date: new Date(s.date).toISOString().slice(0, 10),
        day: dayName(s.date),
        start: s.startTime,
        end: s.endTime,
        hours: hoursOf(s),
        type: leaveLabelOf(s),
        mode: s.workMode || 'Unspecified',
        status: s.status
      });
    }
    /* People whose roster name is not linked to an account have no shift records.
       Their week comes from the imported roster rows, or they vanish from the file. */
    let rosterHours = 0;
    if (req.user.role === 'manager') {
      const fromISO = start.toISOString().slice(0, 10), toISO = end.toISOString().slice(0, 10);
      const people = await unlinkedRosterPeople();
      const extra = [];
      for (const p of people) for (const e of (p.entries || [])) {
        if (!entryInRange(e, fromISO, toISO)) continue;
        if (req.query.department && String(p.department || '') !== String(req.query.department)) continue;
        extra.push({ p, e });
      }
      extra.sort((a, b) => a.p.name.localeCompare(b.p.name) || a.e.date.localeCompare(b.e.date) || String(a.e.startTime).localeCompare(String(b.e.startTime)));
      for (const { p, e } of extra) {
        /* An OFF row is a day off, not a 24-hour shift. */
        const h = e.type === 'Off' ? 0 : hoursOf(e);
        rosterHours += h;
        ws.addRow({
          name: p.name,
          hrCode: p.hrCode || '',
          department: p.department || '—',
          date: e.date,
          day: dayName(e.date),
          start: e.startTime,
          end: e.endTime,
          hours: h,
          type: leaveLabelOf(e),
          mode: e.workMode || 'Unspecified',
          status: 'From roster'
        });
      }
    }
    const totalRow = ws.addRow({ name: 'Total', hours: round1(shifts.reduce((n, s) => n + hoursOf(s), 0) + rosterHours) });
    totalRow.font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    await workbookResponse(res, wb, 'systo-week-' + start.toISOString().slice(0, 10) + '.xlsx');
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/* ── Full data export for the manager ───────────────────────────────────── */
router.get('/export/data', managerOnly, async (req, res) => {
  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Nextcare Shift Swap — Salah Farghaly';

    const shifts = await Shift.find({}).populate('user', 'name department').sort({ date: -1, startTime: 1 });
    const ws = wb.addWorksheet('Shifts');
    const hrData = await hrCodeByUser();
    ws.columns = [
      { header: 'Employee', key: 'name', width: 28 },
      { header: 'HR code', key: 'hrCode', width: 10 },
      { header: 'Department', key: 'department', width: 24 },
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Day', key: 'day', width: 11 },
      { header: 'Start', key: 'start', width: 8 },
      { header: 'End', key: 'end', width: 8 },
      { header: 'Hours', key: 'hours', width: 8 },
      { header: 'Type', key: 'type', width: 14 },
      { header: 'Work mode', key: 'mode', width: 12 },
      { header: 'Status', key: 'status', width: 14 }
    ];
    ws.getRow(1).font = { bold: true };
    for (const s of shifts) {
      ws.addRow({
        name: (s.user && s.user.name) || '—', hrCode: hrData.get(String(s.user && s.user._id)) || '', department: s.department,
        date: new Date(s.date).toISOString().slice(0, 10), day: dayName(s.date),
        start: s.startTime, end: s.endTime, hours: hoursOf(s), type: leaveLabelOf(s),
        mode: s.workMode || 'Unspecified', status: s.status
      });
    }
    ws.views = [{ state: 'frozen', ySplit: 1 }];

    const swaps = await Swap.find({}).populate('requester', 'name department').populate('acceptor', 'name').populate('requesterShift').sort({ createdAt: -1 });
    const ws2 = wb.addWorksheet('Swap requests');
    ws2.columns = [
      { header: 'Created', key: 'created', width: 12 },
      { header: 'Requester', key: 'requester', width: 26 },
      { header: 'Taken by', key: 'acceptor', width: 26 },
      { header: 'Mode', key: 'mode', width: 12 },
      { header: 'Shift date', key: 'date', width: 12 },
      { header: 'Shift', key: 'shift', width: 16 },
      { header: 'Urgency', key: 'urgency', width: 10 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Reason', key: 'reason', width: 40 }
    ];
    ws2.getRow(1).font = { bold: true };
    for (const s of swaps) {
      const rs = s.requesterShift || {};
      ws2.addRow({
        created: new Date(s.createdAt).toISOString().slice(0, 10),
        requester: (s.requester && s.requester.name) || '—',
        acceptor: (s.acceptor && s.acceptor.name) || '',
        mode: s.mode, date: rs.date ? new Date(rs.date).toISOString().slice(0, 10) : '',
        shift: rs.startTime ? rs.startTime + '-' + rs.endTime : '',
        urgency: s.urgency, status: s.status, reason: s.reason || ''
      });
    }

    const offers = await Offer.find({}).populate('owner', 'name department').sort({ createdAt: -1 });
    const ws3 = wb.addWorksheet('Swap market');
    ws3.columns = [
      { header: 'Created', key: 'created', width: 12 },
      { header: 'Owner', key: 'owner', width: 26 },
      { header: 'Department', key: 'department', width: 24 },
      { header: 'Offered from', key: 'start', width: 16 },
      { header: 'Offered to', key: 'end', width: 16 },
      { header: 'Hours', key: 'hours', width: 8 },
      { header: 'Status', key: 'status', width: 12 }
    ];
    ws3.getRow(1).font = { bold: true };
    for (const o of offers) {
      ws3.addRow({
        created: new Date(o.createdAt).toISOString().slice(0, 10),
        owner: (o.owner && o.owner.name) || '—',
        department: o.department,
        start: new Date(o.start).toISOString().slice(0, 16).replace('T', ' '),
        end: new Date(o.end).toISOString().slice(0, 16).replace('T', ' '),
        hours: round1((o.end - o.start) / 3600000),
        status: o.status
      });
    }

    const balances = await Balance.find({}).populate('user', 'name department').sort({ balance: -1 });
    const ws4 = wb.addWorksheet('Hour balances');
    ws4.columns = [
      { header: 'Employee', key: 'name', width: 26 },
      { header: 'Department', key: 'department', width: 24 },
      { header: 'Balance', key: 'balance', width: 10 },
      { header: 'Hours given', key: 'earned', width: 12 },
      { header: 'Hours taken', key: 'spent', width: 12 }
    ];
    ws4.getRow(1).font = { bold: true };
    for (const b of balances) {
      ws4.addRow({
        name: (b.user && b.user.name) || '—', department: (b.user && b.user.department) || '',
        balance: round1(b.balance), earned: round1(b.totalEarned), spent: round1(b.totalSpent)
      });
    }

    await workbookResponse(res, wb, 'systo-all-data-' + new Date().toISOString().slice(0, 10) + '.xlsx');
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/* ── Per-person summary: nights, weekends, hours, leave ─────────────────── */
router.get('/report/summary', managerOnly, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getUTCFullYear();
    const from = new Date(Date.UTC(year, 0, 1));
    const to = new Date(Date.UTC(year + 1, 0, 1));
    const ent = (await Setting.findOne({ key: 'leaveEntitlement' }))?.value?.days ?? 21;
    const users = await User.find({ isActive: true, $or: [{ role: 'manager' }, { membership: 'approved' }] }).sort({ name: 1 });
    const hrSum = await hrCodeByUser();
    const shifts = await Shift.find({ date: { $gte: from, $lt: to } });
    const balances = await Balance.find({});
    const rows = users.map(u => {
      const own = shifts.filter(s => String(s.user) === String(u._id));
      const worked = own.filter(s => !LEAVE_TYPES.includes(s.type));
      const annual = own.filter(s => s.type === 'AnnualLeave' && s.leaveKind === 'Annual').length;
      const casual = own.filter(s => s.type === 'AnnualLeave' && s.leaveKind === 'Casual').length;
      /* Rows imported before the code was recorded cannot be told apart. They are
         reported, never guessed at, and never counted against the balance. */
      const unclassified = own.filter(s => s.type === 'AnnualLeave' && !s.leaveKind).length;
      const b = balances.find(x => String(x.user) === String(u._id));
      return {
        id: String(u._id),
        name: u.name,
        hrCode: hrSum.get(String(u._id)) || '',
        department: u.department,
        shifts: worked.length,
        hours: round1(worked.reduce((n, s) => n + hoursOf(s), 0)),
        nights: worked.filter(isNight).length,
        weekends: worked.filter(isWeekend).length,
        annualLeave: annual,
        casualLeave: casual,
        unclassifiedLeave: unclassified,
        sickLeave: own.filter(s => s.type === 'SickLeave').length,
        entitlement: ent,
        leaveRemaining: Math.max(0, ent - annual),
        hoursGiven: round1(b ? b.totalEarned : 0),
        hoursTaken: round1(b ? b.totalSpent : 0),
        balance: round1(b ? b.balance : 0)
      };
    });
    /* The same gap here: the report walked accounts only, so the roster people
       without an account had no row at all. Their year is read from the roster. */
    const fromISO = from.toISOString().slice(0, 10), toISO = to.toISOString().slice(0, 10);
    const unlinked = await unlinkedRosterPeople();
    for (const p of unlinked) {
      const own = (p.entries || []).filter(e => entryInRange(e, fromISO, toISO));
      const worked = own.filter(e => e.type !== 'Off' && !LEAVE_TYPES.includes(e.type));
      const annual = own.filter(e => e.type === 'AnnualLeave' && e.leaveKind === 'Annual').length;
      const casual = own.filter(e => e.type === 'AnnualLeave' && e.leaveKind === 'Casual').length;
      rows.push({
        id: 'roster:' + String(p._id),
        name: p.name,
        hrCode: p.hrCode || '',
        department: p.department || '',
        shifts: worked.length,
        hours: round1(worked.reduce((n, e) => n + hoursOf(e), 0)),
        nights: worked.filter(isNight).length,
        weekends: worked.filter(isWeekend).length,
        annualLeave: annual,
        casualLeave: casual,
        unclassifiedLeave: own.filter(e => e.type === 'AnnualLeave' && !e.leaveKind).length,
        sickLeave: own.filter(e => e.type === 'SickLeave').length,
        entitlement: ent,
        leaveRemaining: Math.max(0, ent - annual),
        hoursGiven: 0,
        hoursTaken: 0,
        balance: 0,
        source: 'roster'
      });
    }
    rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const anyUnclassified = rows.some(r => r.unclassifiedLeave > 0);
    res.json({
      success: true, year, entitlement: ent, weekendDays: 'Friday and Saturday', rows,
      leaveNote: 'Annual leave counts AN days only. EM (casual) days are counted separately and do not touch the balance.' +
        (anyUnclassified ? ' Days imported before the leave code was recorded are listed as not recorded and are not counted.' : '')
    });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/report/leave-entitlement', managerOnly, async (req, res) => {
  const days = Number(req.body.days);
  if (!Number.isFinite(days) || days < 0 || days > 60) return res.status(400).json({ success: false, message: 'Enter a number of days between 0 and 60.' });
  await Setting.updateOne({ key: 'leaveEntitlement' }, { $set: { value: { days } } }, { upsert: true });
  res.json({ success: true, days });
});

/* ── Email provider settings and test send ─────────────────────────────── */
router.get('/mail/status', managerOnly, async (req, res) => {
  try { res.json(Object.assign({ success: true }, await mailer.providerInfo())); }
  catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/mail/config', managerOnly, async (req, res) => {
  try {
    await mailer.saveProviderConfig(req.body || {});
    res.json(Object.assign({ success: true }, await mailer.providerInfo()));
  } catch (e) { res.status(400).json({ success: false, message: e.message }); }
});

router.post('/mail/test', managerOnly, async (req, res) => {
  const to = String(req.body.to || req.user.email || '').trim();
  if (!to) return res.status(400).json({ success: false, message: 'No recipient address.' });
  try {
    await mailer.sendMail(to, 'Shift Swap test email', 'This is a test from the Nextcare shift swap system. If you can read this, email delivery works.');
    res.json({ success: true, message: 'Test email sent to ' + to });
  } catch (e) { res.status(400).json({ success: false, message: e.message }); }
});

/* ── Background checks: keep the market honest ─────────────────────────
   1. An exchange offer whose offered hours have already started is closed, so
      the board never shows something nobody can take.
   2. An urgent swap request still open a few hours before the shift starts is
      escalated to the manager once.
   Both are safe to repeat: notifications carry a deliveryKey, so the same
   alert is never sent twice. */
/* The two alerts this file sends are new. Until the team is rolled out they are
   in-app only: no email, no device notification. Flipping the setting
   extrasExternalAlerts to {on:true} is what turns external delivery on, and that
   is a rollout decision, not a code change. */
const Notification = require('../models/Notification');
async function externalAlertsOn() {
  const s = await Setting.findOne({ key: 'extrasExternalAlerts' });
  return !!(s && s.value && s.value.on === true);
}
async function alert(user, type, title, message, key, relatedSwap) {
  if (await externalAlertsOn()) return notify(user, type, title, message, relatedSwap || null, null, key);
  const u = await User.findById(user);
  if (!u || !u.isActive || (u.role !== 'manager' && u.membership !== 'approved')) return null;
  try {
    const [n] = await Notification.create([{ user, type, title, message, relatedSwap: relatedSwap || null, deliveryKey: key }]);
    return n;
  } catch (e) { if (e.code === 11000) return null; throw e; }
}

const ESCALATE_HOURS = 6;
const CLOSED_TITLE = 'Exchange offer closed';
const CLOSED_TEXT = 'The hours in this offer had already started, so it was closed. Post a new offer for a future shift.';

/* Swap times are stored as the wall clock read as UTC, so the stored number is not a
   real instant. Convert to the real Cairo moment before comparing with the clock. */
function wallToInstant(n) {
  const d = new Date(n).toISOString();
  return +cairoStart({ date: d.slice(0, 10), startTime: d.slice(11, 16) });
}

async function expireOffers(now = new Date()) {
  const t = +now;
  /* widen the query, then decide on the real start so a stored wall clock is not read as an instant */
  const stale = (await Offer.find({ status: { $in: ['Open', 'Matched'] }, start: { $lte: t + 6 * 3600000 } }).limit(400))
    .filter(o => wallToInstant(o.start) <= t);
  let closed = 0;
  for (const o of stale) {
    if (o.partner) {
      const partner = await Offer.findById(o.partner);
      if (partner && ['Open', 'Matched'].includes(partner.status)) {
        partner.status = 'Expired';
        partner.partner = null;
        partner.confirmations = [];
        await partner.save();
        await alert(partner.owner, 'market_expired', CLOSED_TITLE, CLOSED_TEXT, 'expired:' + partner._id);
      }
    }
    o.status = 'Expired';
    o.partner = null;
    o.confirmations = [];
    await o.save();
    await alert(o.owner, 'market_expired', CLOSED_TITLE, CLOSED_TEXT, 'expired:' + o._id);
    closed++;
  }
  return closed;
}

const REMIND_TITLE = 'Your swap offer lapses tomorrow';
const REMIND_TEXT = 'The shift you offered starts tomorrow. If nobody completes the exchange by then, the offer closes on its own and the hours stay yours.';

/* P4: one reminder the day before the offered shift starts. */
async function remindExpiring(now = new Date()) {
  const t = +now;
  const from = t + 23 * 3600000, to = t + 25 * 3600000;
  const soon = (await Offer.find({ status: { $in: ['Open', 'Matched'] }, start: { $gte: from - 6 * 3600000, $lte: to + 6 * 3600000 }, reminderSentAt: null }).limit(400))
    .filter(o => { const real = wallToInstant(o.start); return real >= from && real <= to; });
  let sent = 0;
  for (const o of soon) {
    await alert(o.owner, 'market_expiring', REMIND_TITLE, REMIND_TEXT, 'remind:' + o._id);
    if (o.partner) {
      const p = await Offer.findById(o.partner);
      if (p && ['Open', 'Matched'].includes(p.status) && !p.reminderSentAt) {
        p.reminderSentAt = new Date();
        await p.save();
        await alert(p.owner, 'market_expiring', REMIND_TITLE, REMIND_TEXT, 'remind:' + p._id);
      }
    }
    o.reminderSentAt = new Date();
    await o.save();
    sent++;
  }
  return sent;
}

async function escalateUrgent(now = new Date()) {
  const horizon = +now + ESCALATE_HOURS * 3600000;
  const open = await Swap.find({ status: { $in: ['Open', 'Proposed'] }, urgency: 'Urgent' })
    .populate('requesterShift').populate('requester', 'name department').limit(100);
  let sent = 0;
  for (const s of open) {
    const shift = s.requesterShift;
    if (!shift || !shift.startTime) continue;
    const start = +cairoStart(shift);
    if (start <= +now || start > horizon) continue;
    const hoursLeft = Math.max(1, Math.round((start - +now) / 3600000));
    const when = new Date(shift.date).toISOString().slice(0, 10) + ' ' + shift.startTime + '-' + shift.endTime;
    const managers = await User.find({ role: 'manager', isActive: true, department: shift.department });
    for (const m of managers) {
      const n = await alert(m._id, 'urgent_uncovered', 'Urgent request still uncovered',
        (s.requester && s.requester.name ? s.requester.name : 'An employee') + ' asked for cover on ' + when +
        ' (Cairo time). It starts in about ' + hoursLeft + ' hour' + (hoursLeft === 1 ? '' : 's') + ' and nobody has taken it yet.',
        'urgent:' + s._id + ':' + m._id, s._id);
      if (n) sent++;
    }
  }
  return sent;
}

async function tick() {
  const [closed, escalated, reminded] = await Promise.all([expireOffers(), escalateUrgent(), remindExpiring()]);
  return { closed, escalated, reminded };
}

function startLifecycle() {
  const run = () => tick().catch(e => console.warn('Lifecycle check:', e.message));
  run();
  const t = setInterval(run, 5 * 60 * 1000);
  t.unref();
}

module.exports = router;
module.exports.expireOffers = expireOffers;
module.exports.escalateUrgent = escalateUrgent;
module.exports.remindExpiring = remindExpiring;
module.exports.tick = tick;
module.exports.startLifecycle = startLifecycle;
module.exports.ESCALATE_HOURS = ESCALATE_HOURS;
