/* ops.js - the live board, lateness and no-show marks, the manager roll-up,
   the Excel export with a period, and the statistics panel.

   Rules this file keeps:
   - A mark can only be set by the shift leader of that exact shift, or a manager.
   - A mark is never returned to the person who was marked.
   - The export always carries every shift in the period and always two sheets.
     If nothing changed, the Changes sheet still comes out with one line. */
const express   = require('express');
const mongoose  = require('mongoose');
const ExcelJS   = require('exceljs');
const Shift     = require('../models/Shift');
const User      = require('../models/User');
const Audit     = require('../models/ScheduleAudit');
const RosterImport = require('../models/RosterImport');
const Offer     = require('../models/MarketOffer');
const Claim     = require('../models/MarketClaim');
const Swap      = require('../models/SwapRequest');
const { ShiftLeader, ShiftMark } = require('../models/LiveBoard');
const ShiftNote = require('../models/ShiftNote');
const backup = require('../services/backup');
const { protect, managerOnly } = require('../middleware/auth');
const { cairoStart, notify } = require('../services/notificationService');

const router = express.Router();
router.use(protect);

const DAY_MS = 86400000;
const NO_HOURS = ['AnnualLeave', 'SickLeave', 'Training'];

/* ---------- Cairo wall-clock helpers ---------- */
function cairoToday() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return p.year + '-' + p.month + '-' + p.day;
}
function addDays(dstr, n) {
  const d = new Date(dstr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekStartOf(dstr) {
  const d = new Date(dstr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}
function dateOf(s) { return new Date(s.date).toISOString().slice(0, 10); }
/* the wall clock the team reads, not UTC */
function cairoHHMM(v) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(v));
}
function hoursOf(s) {
  if (NO_HOURS.includes(s.type)) return 0;
  const [sh, sm] = String(s.startTime).split(':').map(Number);
  const [eh, em] = String(s.endTime).split(':').map(Number);
  let d = (eh * 60 + em) - (sh * 60 + sm);
  if (d < 0) d += 1440;
  return Math.round(d / 60 * 10) / 10;
}
/* Real instants for a roster shift: the roster stores Cairo wall clock. */
function realWindow(dateStr, startTime, endTime) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const s = +cairoStart({ date: d, startTime });
  let e = +cairoStart({ date: d, startTime: endTime });
  if (e <= s) e += DAY_MS;
  return [s, e];
}
function hhmm(ms) { return new Date(ms).toISOString().slice(11, 16); }
function dstr(ms) { return new Date(ms).toISOString().slice(0, 10); }
function fmtMinutes(m) { return m >= 60 ? (m / 60) + ' h' : m + ' min'; }

function periodOf(q) {
  const today = cairoToday();
  const thisWeek = weekStartOf(today);
  if (q.period === 'last_week') return { from: addDays(thisWeek, -7), to: addDays(thisWeek, -1), label: 'Last week' };
  if (q.period === 'custom') {
    const from = String(q.from || ''), to = String(q.to || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('Pick a from date and a to date.');
    if (to < from) throw new Error('The "to" date must be on or after the "from" date.');
    const span = (new Date(to + 'T00:00:00Z') - new Date(from + 'T00:00:00Z')) / DAY_MS;
    if (span > 62) throw new Error('Pick a range of 9 weeks or less.');
    return { from, to, label: from + ' to ' + to };
  }
  return { from: thisWeek, to: addDays(thisWeek, 6), label: 'This week' };
}
function departmentOf(req) {
  const q = String(req.query.department || '').trim();
  return req.user.role === 'manager' && q ? q : req.user.department;
}
/* Departments were typed by hand over time, so "Precertification" and
   "precertification" are the same team. Match without case everywhere. */
function deptMatch(dept) {
  return new RegExp('^' + String(dept || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
}
function slug(s) { return String(s || 'roster').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'roster'; }

/* Is the caller the shift leader for this exact shift window? */
async function leaderFor(dept, dateStr, startTime, endTime) {
  return ShiftLeader.findOne({ department: dept, date: dateStr, startTime, endTime }).lean();
}

/* ================= LIVE BOARD ================= */
router.get('/live', async (req, res, next) => {
  try {
    const dept = departmentOf(req);
    const today = cairoToday();
    const days = [addDays(today, -1), today];
    const deptRe = deptMatch(dept);
    const shifts = await Shift.find({
      department: deptRe,
      date: { $in: days.map(d => new Date(d + 'T00:00:00Z')) },
      type: { $nin: ['AnnualLeave', 'SickLeave'] }
    }).sort({ date: 1, startTime: 1 }).lean();

    const now = Date.now();
    const userIds = [...new Set(shifts.map(s => String(s.user)))];
    const people = await User.find({ _id: { $in: userIds } }).select('name role department membership isActive').lean();
    /* the manager writes incidents too, so their name must resolve even when they hold no shift */
    if (!people.some(p => String(p._id) === String(req.user._id))) people.push({ _id: req.user._id, name: req.user.name });
    const nameOf = id => (people.find(p => String(p._id) === String(id)) || {}).name || 'Employee';
    const leaders = await ShiftLeader.find({ department: deptRe, date: { $in: days } }).lean();
    const marks = await ShiftMark.find({ department: deptRe, date: { $in: days } }).lean();
    /* Shift notes are handover information: everyone in the department reads them,
       while only the shift leader and the manager write them. */
    const noteDocs = await ShiftNote.find({ shift: { $in: shifts.map(x => x._id) } }).lean();
    const me = String(req.user._id);
    const shapeNote = (n, shiftId, carriedFrom) => ({
      id: String(n._id), shiftId: String(shiftId), text: n.content, action: n.action || '',
      category: n.category || 'Other', urgent: !!n.isUrgent, photo: n.photo || '',
      status: n.status === 'resolved' ? 'resolved' : 'open',
      resolvedAt: n.resolvedAt || null, resolvedBy: n.resolvedBy ? nameOf(n.resolvedBy) : null,
      by: nameOf(n.author), byId: String(n.author),
      at: n.happenedAt || n.createdAt, until: n.untilAt || null, writtenAt: n.createdAt,
      mine: String(n.author) === me, carriedFrom: carriedFrom || null
    });
    const notesOf = (shiftId) => {
      const doc = noteDocs.find(n => String(n.shift) === String(shiftId));
      return doc ? (doc.notes || []).map(n => shapeNote(n, shiftId, null)) : [];
    };
    /* An incident left open on an earlier shift is shown on today's shift, marked as
       carried over, so the incoming leader sees it without hunting for it. */
    const olderShifts = await Shift.find({ department: deptRe, date: { $gte: new Date(Date.now() - 7 * DAY_MS), $lt: new Date(days[1] + 'T00:00:00Z') } }).select('_id date startTime endTime').lean();
    const olderNotes = olderShifts.length ? await ShiftNote.find({ shift: { $in: olderShifts.map(x => x._id) } }).lean() : [];
    const carried = [];
    for (const doc of olderNotes) {
      const sh = olderShifts.find(x => String(x._id) === String(doc.shift));
      for (const n of (doc.notes || [])) {
        if (n.status === 'resolved') continue;
        carried.push(shapeNote(n, doc.shift, sh ? dateOf(sh) + ' ' + sh.startTime + '-' + sh.endTime : null));
      }
    }
    const isManager = req.user.role === 'manager';

    const rows = shifts.map(s => {
      const dateStr = dateOf(s);
      const [start, end] = realWindow(dateStr, s.startTime, s.endTime);
      const lead = leaders.find(l => l.date === dateStr && l.startTime === s.startTime && l.endTime === s.endTime) || null;
      const canMark = isManager || (lead && String(lead.user) === me);
      const mark = marks.find(m => String(m.shift) === String(s._id)) || null;
      const mine = String(s.user) === me;
      return {
        id: String(s._id), date: dateStr, name: nameOf(s.user), userId: String(s.user),
        startTime: s.startTime, endTime: s.endTime, hours: hoursOf(s), type: s.type, status: s.status,
        start, end, onNow: start <= now && now < end, upcoming: start > now, ended: end <= now,
        leader: lead ? { id: String(lead.user), name: nameOf(lead.user) } : null,
        canMark: !!canMark, canNote: !!canMark, mine,
        notes: notesOf(s._id),
        openCount: notesOf(s._id).filter(n => n.status === 'open').length,
        carried: dateStr === today ? carried : [],
        /* the mark is only ever included for the leader of that shift and managers */
        mark: canMark && mark ? { id: String(mark._id), kind: mark.kind, minutes: mark.minutes, note: mark.note || '', by: nameOf(mark.markedBy), at: mark.markedAt } : null
      };
    });

    const team = await User.find({ department: deptRe, isActive: true, $or: [{ role: 'manager' }, { membership: 'approved' }] })
      .select('name role').sort({ name: 1 }).lean();

    res.json({
      success: true, department: dept, today, now: new Date(now).toISOString(),
      isManager, me: { id: me, name: req.user.name },
      shifts: rows,
      team: team.map(u => ({ id: String(u._id), name: u.name, role: u.role }))
    });
  } catch (e) { next(e); }
});

/* Set or change the shift leader. The manager can do it on any shift; a leader
   can hand their own shift over. */
router.post('/live/leader', async (req, res, next) => {
  try {
    const shift = await Shift.findById(req.body.shiftId);
    if (!shift) return res.status(404).json({ success: false, message: 'Shift not found.' });
    const dateStr = dateOf(shift);
    const lead = await leaderFor(shift.department, dateStr, shift.startTime, shift.endTime);
    const isManager = req.user.role === 'manager';
    const isLeader = lead && String(lead.user) === String(req.user._id);
    if (!isManager && !isLeader) return res.status(403).json({ success: false, message: 'Only the manager or the current shift leader can change this.' });
    const person = await User.findById(req.body.userId).select('name department isActive membership role').lean();
    if (!person || !person.isActive) return res.status(400).json({ success: false, message: 'Choose an active member of the team.' });
    if (String(person.department).toLowerCase() !== String(shift.department).toLowerCase()) return res.status(400).json({ success: false, message: 'The shift leader must be in the same department.' });
    if (person.role !== 'manager' && person.membership !== 'approved') return res.status(400).json({ success: false, message: 'That account is not approved yet.' });
    await ShiftLeader.findOneAndUpdate(
      { department: shift.department, date: dateStr, startTime: shift.startTime, endTime: shift.endTime },
      { $set: { user: person._id, setBy: req.user._id } },
      { upsert: true, new: true }
    );
    await Audit.create({ actor: req.user._id, action: 'shift_leader_set', resource: String(shift._id), after: { person: String(person._id), name: person.name, date: dateStr, startTime: shift.startTime, endTime: shift.endTime } });
    res.json({ success: true, leader: { id: String(person._id), name: person.name } });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

/* Mark lateness or a no-show. Leader of that shift or manager only. */
router.post('/live/mark', async (req, res, next) => {
  try {
    const shift = await Shift.findById(req.body.shiftId);
    if (!shift) return res.status(404).json({ success: false, message: 'Shift not found.' });
    const dateStr = dateOf(shift);
    const isManager = req.user.role === 'manager';
    const lead = await leaderFor(shift.department, dateStr, shift.startTime, shift.endTime);
    if (!isManager && !(lead && String(lead.user) === String(req.user._id))) {
      return res.status(403).json({ success: false, message: 'Only the shift leader of this shift or the manager can mark it.' });
    }
    const kind = req.body.kind === 'noshow' ? 'noshow' : 'late';
    let minutes = 0;
    if (kind === 'late') {
      minutes = Number(req.body.minutes);
      if (!Number.isFinite(minutes) || minutes < 5 || minutes > 720) return res.status(400).json({ success: false, message: 'Pick how late: 15 minutes up to 12 hours.' });
      minutes = Math.round(minutes);
    }
    const note = String(req.body.note || '').slice(0, 200);
    const mark = await ShiftMark.findOneAndUpdate(
      { shift: shift._id },
      { $set: { user: shift.user, department: shift.department, date: dateStr, startTime: shift.startTime, endTime: shift.endTime, kind, minutes, note, markedBy: req.user._id, markedAt: new Date() } },
      { upsert: true, new: true }
    );
    await Audit.create({ actor: req.user._id, action: kind === 'noshow' ? 'mark_noshow' : 'mark_late', resource: String(shift._id), after: { kind, minutes, person: String(shift.user), date: dateStr, startTime: shift.startTime, endTime: shift.endTime } });
    res.json({ success: true, mark: { id: String(mark._id), kind: mark.kind, minutes: mark.minutes, note: mark.note } });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.delete('/live/mark/:id', async (req, res, next) => {
  try {
    const mark = await ShiftMark.findById(req.params.id);
    if (!mark) return res.status(404).json({ success: false, message: 'Mark not found.' });
    const isManager = req.user.role === 'manager';
    const lead = await leaderFor(mark.department, mark.date, mark.startTime, mark.endTime);
    if (!isManager && !(lead && String(lead.user) === String(req.user._id))) return res.status(403).json({ success: false, message: 'Only the shift leader or the manager can undo this.' });
    await ShiftMark.deleteOne({ _id: mark._id });
    await Audit.create({ actor: req.user._id, action: 'mark_undone', resource: String(mark.shift), after: { kind: mark.kind, minutes: mark.minutes, person: String(mark.user) } });
    res.json({ success: true });
  } catch (e) { next(e); }
});

/* Manager roll-up: today, and per person for the month. Counts only. */
router.get('/rollup', managerOnly, async (req, res, next) => {
  try {
    const dept = departmentOf(req);
    const today = cairoToday();
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : today.slice(0, 7);
    const monthStart = month + '-01';
    const [my, mm] = month.split('-').map(Number);
    const monthEnd = month + '-' + String(new Date(Date.UTC(my, mm, 0)).getUTCDate()).padStart(2, '0');
    const deptRe = deptMatch(dept);
    const marks = await ShiftMark.find({ department: deptRe, date: { $gte: monthStart, $lte: monthEnd } }).lean();
    const people = await User.find({ _id: { $in: [...new Set(marks.map(m => String(m.user)))] } }).select('name').lean();
    const nameOf = id => (people.find(p => String(p._id) === String(id)) || {}).name || 'Employee';

    const perPerson = {};
    for (const m of marks) {
      const k = String(m.user);
      perPerson[k] = perPerson[k] || { id: k, name: nameOf(k), lateCount: 0, lateMinutes: 0, noshowCount: 0 };
      if (m.kind === 'noshow') perPerson[k].noshowCount += 1;
      else { perPerson[k].lateCount += 1; perPerson[k].lateMinutes += m.minutes || 0; }
    }

    const shifts = await Shift.find({ department: deptRe, date: new Date(today + 'T00:00:00Z'), type: { $nin: ['AnnualLeave', 'SickLeave'] } }).sort({ startTime: 1 }).lean();
    const su = await User.find({ _id: { $in: shifts.map(s => String(s.user)) } }).select('name').lean();
    const leaders = await ShiftLeader.find({ department: deptRe, date: today }).lean();
    const marksToday = marks.filter(m => m.date === today);
    const todayRows = shifts.map(s => {
      const lead = leaders.find(l => l.startTime === s.startTime && l.endTime === s.endTime);
      const mark = marksToday.find(m => String(m.shift) === String(s._id));
      return {
        id: String(s._id), name: (su.find(u => String(u._id) === String(s.user)) || {}).name || 'Employee',
        startTime: s.startTime, endTime: s.endTime, type: s.type, hours: hoursOf(s),
        leader: lead ? ((su.find(u => String(u._id) === String(lead.user)) || {}).name || 'Team member') : null,
        mark: mark ? { kind: mark.kind, minutes: mark.minutes } : null
      };
    });

    const lateToday = todayRows.filter(r => r.mark && r.mark.kind === 'late');
    const noshowToday = todayRows.filter(r => r.mark && r.mark.kind === 'noshow');

    res.json({
      success: true, department: dept, today, month,
      lateToday, noshowToday,
      people: Object.values(perPerson).sort((a, b) => b.lateCount + b.noshowCount - (a.lateCount + a.noshowCount) || a.name.localeCompare(b.name)),
      shiftsToday: todayRows,
      totals: { lateToday: lateToday.length, noshowToday: noshowToday.length, lateMonth: marks.filter(m => m.kind === 'late').length, noshowMonth: marks.filter(m => m.kind === 'noshow').length }
    });
  } catch (e) { next(e); }
});

/* ---- incidents on the live board ---- */
const CATEGORIES = ['System outage', 'Outlook', 'Lag', 'Staff issue', 'Shift handover', 'Other'];

async function leaderOrManager(req, shift) {
  if (req.user.role === 'manager') return true;
  const lead = await leaderFor(shift.department, dateOf(shift), shift.startTime, shift.endTime);
  return !!(lead && String(lead.user) === String(req.user._id));
}

router.post('/live/note', async (req, res) => {
  try {
    const shift = await Shift.findById(req.body.shiftId);
    if (!shift) return res.status(404).json({ success: false, message: 'Shift not found.' });
    if (!(await leaderOrManager(req, shift))) return res.status(403).json({ success: false, message: 'Only the shift leader of this shift or the manager can write on it.' });
    const text = String(req.body.text || '').trim().slice(0, 1000);
    if (!text) return res.status(400).json({ success: false, message: 'Say what happened first.' });
    const category = CATEGORIES.includes(req.body.category) ? req.body.category : 'Other';
    /* an incident time is a Cairo wall clock on the shift's own date, so a note
       written about last night's shift keeps last night's date */
    const anchorDate = new Date(shift.date);
    const at = v => {
      if (!v) return null;
      const m = String(v).match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
      if (m) return new Date(+cairoStart({ date: anchorDate, startTime: m[1].padStart(2, '0') + ':' + m[2] }));
      const d = new Date(v);
      return isNaN(d.getTime()) ? null : d;
    };
    const from = at(req.body.from) || new Date();
    let until = at(req.body.until);
    if (until && until.getTime() <= from.getTime()) until = new Date(until.getTime() + DAY_MS);
    let doc = await ShiftNote.findOne({ shift: shift._id });
    if (!doc) doc = new ShiftNote({ shift: shift._id, notes: [] });
    doc.notes.push({
      content: text, author: req.user._id, category,
      action: String(req.body.action || '').trim().slice(0, 1000),
      happenedAt: isNaN(from.getTime()) ? new Date() : from,
      untilAt: until && !isNaN(until.getTime()) ? until : null,
      status: until ? 'resolved' : 'open',
      resolvedAt: until ? (isNaN(until.getTime()) ? new Date() : until) : null,
      resolvedBy: until ? req.user._id : null,
      photo: String(req.body.photo || '').slice(0, 400000),
      isUrgent: !!req.body.urgent
    });
    doc.lastUpdated = new Date();
    await doc.save();
    res.status(201).json({ success: true });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.patch('/live/note/:shiftId/:noteId', async (req, res, next) => {
  try {
    const doc = await ShiftNote.findOne({ shift: req.params.shiftId });
    const note = doc && doc.notes.id(req.params.noteId);
    if (!note) return res.status(404).json({ success: false, message: 'Note not found.' });
    if (String(note.author) !== String(req.user._id) && req.user.role !== 'manager') {
      return res.status(403).json({ success: false, message: 'Only the person who wrote it or the manager can change it.' });
    }
    if (typeof req.body.text === 'string') {
      const t = req.body.text.trim().slice(0, 1000);
      if (!t) return res.status(400).json({ success: false, message: 'The note cannot be empty.' });
      if (t !== note.content) note.editHistory.push({ content: note.content, editedAt: new Date() });
      note.content = t;
    }
    if (typeof req.body.action === 'string') note.action = req.body.action.trim().slice(0, 1000);
    if (CATEGORIES.includes(req.body.category)) note.category = req.body.category;
    if (typeof req.body.urgent === 'boolean') note.isUrgent = req.body.urgent;
    if (typeof req.body.photo === 'string') note.photo = req.body.photo.slice(0, 400000);
    if (req.body.until !== undefined) {
      const u = req.body.until ? new Date(req.body.until) : null;
      note.untilAt = u && !isNaN(u.getTime()) ? u : null;
      if (note.untilAt) { note.status = 'resolved'; note.resolvedAt = note.untilAt; note.resolvedBy = req.user._id; }
    }
    note.updatedAt = new Date();
    doc.lastUpdated = new Date();
    await doc.save();
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.post('/live/note/:shiftId/:noteId/resolve', async (req, res) => {
  try {
    const shift = await Shift.findById(req.params.shiftId);
    if (!shift) return res.status(404).json({ success: false, message: 'Shift not found.' });
    if (!(await leaderOrManager(req, shift))) return res.status(403).json({ success: false, message: 'Only the shift leader of this shift or the manager can resolve it.' });
    const doc = await ShiftNote.findOne({ shift: shift._id });
    const note = doc && doc.notes.id(req.params.noteId);
    if (!note) return res.status(404).json({ success: false, message: 'Note not found.' });
    const when = req.body.until ? new Date(req.body.until) : new Date();
    note.status = 'resolved';
    note.resolvedAt = isNaN(when.getTime()) ? new Date() : when;
    note.untilAt = note.resolvedAt;
    note.resolvedBy = req.user._id;
    note.updatedAt = new Date();
    doc.lastUpdated = new Date();
    await doc.save();
    res.json({ success: true });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.delete('/live/note/:shiftId/:noteId', async (req, res, next) => {
  try {
    const doc = await ShiftNote.findOne({ shift: req.params.shiftId });
    const note = doc && doc.notes.id(req.params.noteId);
    if (!note) return res.status(404).json({ success: false, message: 'Note not found.' });
    if (String(note.author) !== String(req.user._id) && req.user.role !== 'manager') {
      return res.status(403).json({ success: false, message: 'Only the person who wrote it or the manager can delete it.' });
    }
    note.deleteOne();
    doc.lastUpdated = new Date();
    await doc.save();
    res.json({ success: true });
  } catch (e) { next(e); }
});

/* ---- end of shift: the handover summary ---- */
router.get('/handover', async (req, res, next) => {
  try {
    const shift = await Shift.findById(req.query.shiftId).lean();
    if (!shift) return res.status(404).json({ success: false, message: 'Shift not found.' });
    if (!(await leaderOrManager(req, shift))) return res.status(403).json({ success: false, message: 'Only the shift leader of this shift or the manager can open the handover.' });
    const dateStr = dateOf(shift);
    const dayShifts = await Shift.find({ department: shift.department, date: new Date(dateStr + 'T00:00:00Z'), type: { $nin: ['AnnualLeave', 'SickLeave'] } }).lean();
    const ids = dayShifts.map(x => x._id);
    const marks = await ShiftMark.find({ shift: { $in: ids } }).lean();
    const noteDocs = await ShiftNote.find({ shift: { $in: ids } }).lean();
    const claims = await Claim.find({ status: 'Completed', completedAt: { $gte: new Date(dateStr + 'T00:00:00Z'), $lte: new Date(new Date(dateStr + 'T00:00:00Z').getTime() + DAY_MS - 1) } }).lean();
    const people = await User.find({ _id: { $in: [...new Set(dayShifts.map(x => String(x.user)).concat(marks.map(m => String(m.user))))] } }).select('name').lean();
    const nameOf = id => (people.find(u => String(u._id) === String(id)) || {}).name || 'Employee';
    const late = marks.filter(m => m.kind === 'late').map(m => ({ name: nameOf(m.user), minutes: m.minutes }));
    const absent = marks.filter(m => m.kind === 'noshow').map(m => ({ name: nameOf(m.user) }));
    const incidents = [];
    for (const doc of noteDocs) {
      const sh = dayShifts.find(x => String(x._id) === String(doc.shift));
      for (const n of (doc.notes || [])) {
        incidents.push({ at: n.happenedAt || n.createdAt, by: nameOf(n.author), category: n.category || 'Other', text: n.content, action: n.action || '', status: n.status === 'resolved' ? 'resolved' : 'open', until: n.untilAt || null });
      }
    }
    const swaps = claims.map(c => ({ owner: nameOf(c.owner), claimant: nameOf(c.claimant), take: (c.takeEnd - c.takeStart) / 3600000, give: (c.giveEnd - c.giveStart) / 3600000, at: c.completedAt }));
    const olderShifts = await Shift.find({ department: shift.department, date: { $gte: new Date(Date.now() - 7 * DAY_MS), $lt: new Date(dateStr + 'T00:00:00Z') } }).select('_id date startTime').lean();
    const olderNotes = olderShifts.length ? await ShiftNote.find({ shift: { $in: olderShifts.map(x => x._id) } }).lean() : [];
    const openItems = [];
    for (const doc of olderNotes) {
      const sh = olderShifts.find(x => String(x._id) === String(doc.shift));
      for (const n of (doc.notes || [])) if (n.status !== 'resolved') openItems.push({ from: sh ? dateOf(sh) : '', by: nameOf(n.author), category: n.category || 'Other', text: n.content, action: n.action || '' });
    }
    res.json({
      success: true,
      shift: { id: String(shift._id), date: dateStr, startTime: shift.startTime, endTime: shift.endTime, department: shift.department },
      counts: { late: late.length, absent: absent.length, incidents: incidents.length, swaps: swaps.length },
      late, absent, incidents, swaps, openItems
    });
  } catch (e) { next(e); }
});


/* ---- demo data: a filled board he can look at, removable in one step ---- */
async function clearDemo(dept) {
  const demo = await User.find({ department: dept, name: /^DEMO / }).select('_id').lean();
  const ids = demo.map(u => u._id);
  if (!ids.length) return { users: 0, shifts: 0 };
  const shifts = await Shift.find({ user: { $in: ids } }).select('_id').lean();
  const sids = shifts.map(s => s._id);
  await ShiftNote.deleteMany({ shift: { $in: sids } });
  await ShiftMark.deleteMany({ $or: [{ shift: { $in: sids } }, { user: { $in: ids } }] });
  await ShiftLeader.deleteMany({ user: { $in: ids } });
  await Shift.deleteMany({ _id: { $in: sids } });
  await User.deleteMany({ _id: { $in: ids } });
  return { users: ids.length, shifts: sids.length };
}

router.post('/demo/seed', managerOnly, async (req, res, next) => {
  try {
    const dept = departmentOf(req);
    await clearDemo(dept);
    const today = cairoToday(), yest = addDays(today, -1);
    const names = ['Nour', 'Hany', 'Mona', 'Tarek', 'Salma'];
    const users = [];
    for (let i = 0; i < names.length; i++) {
      users.push(await User.create({
        name: 'DEMO ' + names[i],
        email: 'demo.' + names[i].toLowerCase() + '.' + Date.now() + '@example.invalid',
        password: 'Demo!' + Math.random().toString(36).slice(2, 12),
        role: 'employee', department: dept, membership: 'approved', isActive: true
      }));
    }
    const mkShift = (u, date, startTime, endTime, type) => Shift.create({
      user: u._id, date: new Date(date + 'T00:00:00Z'), startTime, endTime, department: dept, type
    });
    /* today: three people on shift at this minute, two starting later */
    await mkShift(users[0], today, '00:00', '08:00', 'Night');
    await mkShift(users[1], today, '00:00', '08:00', 'Night');
    await mkShift(users[2], today, '01:00', '09:00', 'Night');
    await mkShift(users[3], today, '09:00', '18:00', 'Morning');
    await mkShift(users[4], today, '14:00', '22:00', 'Afternoon');
    /* yesterday: two finished demo shifts, so there is something to mark and carry */
    /* the demo shifts use windows no real shift shares, so a demo leader can never
       appear on somebody's real shift */
    const y1 = await mkShift(users[3], yest, '08:00', '17:00', 'Morning');
    const y2 = await mkShift(users[4], yest, '13:00', '21:00', 'Afternoon');
    const lead = (date, startTime, endTime, u) => ShiftLeader.findOneAndUpdate(
      { department: dept, date, startTime, endTime },
      { $set: { user: u._id, setBy: req.user._id } }, { upsert: true, new: true });
    await lead(today, '00:00', '08:00', users[0]);
    await lead(today, '01:00', '09:00', users[2]);
    await lead(yest, '08:00', '17:00', users[3]);
    await ShiftMark.findOneAndUpdate({ shift: y1._id }, {
      $set: { user: users[3]._id, department: dept, date: yest, startTime: '08:00', endTime: '17:00', kind: 'late', minutes: 20, markedBy: req.user._id }
    }, { upsert: true });
    await ShiftMark.findOneAndUpdate({ shift: y2._id }, {
      $set: { user: users[4]._id, department: dept, date: yest, startTime: '13:00', endTime: '21:00', kind: 'late', minutes: 45, markedBy: req.user._id }
    }, { upsert: true });
    const at = (date, hhmm) => new Date(+cairoStart({ date: new Date(date + 'T00:00:00Z'), startTime: hhmm }));
    /* two incidents on one shift: one resolved, one still open so it carries over */
    await ShiftNote.findOneAndUpdate({ shift: y1._id }, {
      $set: {
        lastUpdated: new Date(),
        notes: [
          { content: 'DEMO - Queue screen froze, nobody could log in', author: req.user._id, category: 'System outage', action: 'Called IT, restarted the queue server, access back', status: 'resolved', happenedAt: at(yest, '10:15'), untilAt: at(yest, '11:00'), resolvedAt: at(yest, '11:00'), resolvedBy: req.user._id },
          { content: 'DEMO - Mailbox very slow opening large attachments', author: req.user._id, category: 'Outlook', action: 'Cleared the local cache, still slow on two PCs', status: 'open', happenedAt: at(yest, '14:20') }
        ]
      }
    }, { upsert: true });
    res.json({ success: true, added: { users: names.map(n => 'DEMO ' + n), shifts: 7, leaders: 3, marks: 2, incidents: 2 } });
  } catch (e) { next(e); }
});

router.post('/demo/clear', managerOnly, async (req, res, next) => {
  try {
    const dept = departmentOf(req);
    const removed = await clearDemo(dept);
    res.json({ success: true, removed });
  } catch (e) { next(e); }
});

/* ---- weekly incidents ---- */
router.get('/weekly', managerOnly, async (req, res, next) => {
  try {
    const dept = departmentOf(req);
    const base = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.week || '')) ? String(req.query.week) : cairoToday();
    const from = weekStartOf(base), to = addDays(from, 6);
    const shifts = await Shift.find({ department: deptMatch(dept), date: { $gte: new Date(from + 'T00:00:00Z'), $lte: new Date(to + 'T00:00:00Z') } }).select('_id').lean();
    const docs = shifts.length ? await ShiftNote.find({ shift: { $in: shifts.map(x => x._id) } }).lean() : [];
    const items = [];
    for (const doc of docs) for (const n of (doc.notes || [])) {
      const start = new Date(n.happenedAt || n.createdAt).getTime();
      const end = n.untilAt ? new Date(n.untilAt).getTime() : Date.now();
      items.push({ category: n.category || 'Other', status: n.status === 'resolved' ? 'resolved' : 'open', minutes: Math.max(0, Math.round((end - start) / 60000)), urgent: !!n.isUrgent });
    }
    const byCategory = {};
    for (const c of CATEGORIES) byCategory[c] = 0;
    for (const i of items) byCategory[i.category] = (byCategory[i.category] || 0) + 1;
    const systemOf = c => (c === 'System outage' ? 'Work system / queue' : c === 'Outlook' ? 'Outlook' : c === 'Lag' ? 'Lag' : null);
    const perSystem = {};
    for (const i of items) {
      const sys = systemOf(i.category);
      if (!sys) continue;
      perSystem[sys] = perSystem[sys] || { system: sys, incidents: 0, minutes: 0 };
      perSystem[sys].incidents += 1;
      perSystem[sys].minutes += i.minutes;
    }
    res.json({
      success: true, department: dept, from, to,
      totals: { incidents: items.length, minutes: items.reduce((n, i) => n + i.minutes, 0), open: items.filter(i => i.status === 'open').length, resolved: items.filter(i => i.status === 'resolved').length },
      perSystem: Object.values(perSystem).sort((a, b) => b.minutes - a.minutes),
      byCategory
    });
  } catch (e) { next(e); }
});





router.get('/error-alert/status', managerOnly, async (req, res) => {
  const s = require('../services/errorAlert').status();
  res.json({ success: true, ...s });
});

/* A deliberate server error, so the manager can see the alert arrive. */
router.post('/error-test', managerOnly, async (req, res, next) => {
  next(new Error('Test error raised on purpose from the Live board to check error monitoring.'));
});

/* ---- backups: the dump leaves the server by email, once a day ---- */
router.get('/backup/status', managerOnly, async (req, res) => {
  res.json({ success: true, ...backup.status() });
});

router.post('/backup/run', managerOnly, async (req, res) => {
  try {
    const result = await backup.runBackup({ recipients: req.user.email ? [req.user.email] : undefined });
    res.json({ success: true, result });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.post('/backup/verify', managerOnly, async (req, res, next) => {
  try {
    const zlib = require('zlib');
    const held = backup.lastDump();
    const info = held ? null : await backup.buildDump();
    const gz = held ? held.gz : info.gz;
    const dbName = mongoose.connection.db.databaseName + '_restore_check';
    const restored = await backup.restoreInto(zlib.gunzipSync(gz), dbName);
    res.json({
      success: true,
      verifiedFile: held ? 'systo-' + held.stamp + '.json.gz' : 'a fresh dump (no backup has been emailed in this process yet)',
      bytes: gz.length,
      restored,
      live: info ? info.counts : lastRunCounts(),
      total: info ? info.total : null
    });
  } catch (e) { next(e); }
});
function lastRunCounts() {
  const s = backup.status();
  return s && s.lastRun ? s.lastRun.counts : null;
}

/* ---- audit rows: read and prune test debris (manager only) ---- */
router.get('/audit/list', managerOnly, async (req, res, next) => {
  try {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? String(req.query.from) : addDays(cairoToday(), -7);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? String(req.query.to) : cairoToday();
    const d0 = new Date(from + 'T00:00:00Z');
    const d1 = new Date(new Date(to + 'T00:00:00Z').getTime() + DAY_MS - 1);
    const rows = await Audit.find({ createdAt: { $gte: d0, $lte: d1 } }).sort({ createdAt: 1 }).lean();
    res.json({
      success: true,
      rows: rows.map(a => ({
        id: String(a._id), action: a.action, when: a.createdAt, actor: String(a.actor || ''),
        user: String((a.after && a.after.user) || (a.before && a.before.user) || ''),
        name: (a.after && a.after.name) || '',
        date: ((a.after && a.after.date) || (a.before && a.before.date) || ''),
        startTime: (a.after && a.after.startTime) || (a.before && a.before.startTime) || '',
        endTime: (a.after && a.after.endTime) || (a.before && a.before.endTime) || ''
      }))
    });
  } catch (e) { next(e); }
});

router.post('/audit/delete', managerOnly, async (req, res, next) => {
  try {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).filter(x => /^[0-9a-fA-F]{24}$/.test(String(x)));
    if (!ids.length) return res.status(400).json({ success: false, message: 'No audit rows chosen.' });
    const r = await Audit.deleteMany({ _id: { $in: ids } });
    res.json({ success: true, deleted: r.deletedCount });
  } catch (e) { next(e); }
});

/* ================= EXPORT AND STATISTICS ================= */
/* A readable "what changed" for the audit rows that touch one shift. */
function shiftChangeText(a) {
  const s = a.after && (a.after.startTime ? a.after : (a.before && a.before.startTime ? null : null)) || (a.before && a.before.startTime ? a.before : null);
  const when = (x) => x && x.startTime ? String(x.date || '').slice(0, 10) + ' ' + x.startTime + '-' + x.endTime : '';
  if (a.action === 'shift_leader_set' && a.after && a.after.name) return a.after.name + ' on ' + a.after.startTime + '-' + a.after.endTime;
  if (a.after && a.after.startTime) return when(a.after);
  if (a.before && a.before.startTime) return when(a.before);
  if (a.after && a.after.count) return a.after.count + ' shifts';
  return '-';
}
/* Which person a change touched, so the Person column is filled on every row that
   concerns somebody. A whole-team event (an import, a week published) has no single
   person and says so. Hours stay empty on change rows on purpose: the hours already
   sit on the shift row, and repeating them would make the column add up wrongly. */
function auditPerson(a, nameOf) {
  if (a.action === 'shift_leader_set' && a.after && a.after.name) return a.after.name;
  const src = (a.after && a.after.user) ? a.after : ((a.before && a.before.user) ? a.before : null);
  if (src) return nameOf(src.user);
  if (a.action === 'roster_published' || a.action === 'team_week_published') return 'whole team';
  return '-';
}
function claimWindow(ms) { return dstr(ms) + '|' + hhmm(ms); }
function shiftKey(s) { return dateOf(s) + '|' + s.startTime; }

async function buildReport(dept, from, to) {
  const d0 = new Date(from + 'T00:00:00Z');
  const d1 = new Date(to + 'T00:00:00Z');
  const shifts = await Shift.find({ department: deptMatch(dept), date: { $gte: d0, $lte: d1 } }).sort({ date: 1, startTime: 1 }).lean();
  const shiftIds = shifts.map(s => s._id);
  const marks = await ShiftMark.find({ shift: { $in: shiftIds } }).lean();
  const noteDocs = await ShiftNote.find({ shift: { $in: shiftIds } }).lean();
  const claims = await Claim.find({ status: 'Completed', completedAt: { $gte: d0, $lte: new Date(d1.getTime() + DAY_MS - 1) } }).lean();
  const swaps = await Swap.find({ status: 'Completed', mode: 'Exchange', updatedAt: { $gte: d0, $lte: new Date(d1.getTime() + DAY_MS - 1) } }).lean();
  const audits = await Audit.find({ createdAt: { $gte: d0, $lte: new Date(d1.getTime() + DAY_MS - 1) }, action: { $in: ['roster_published', 'shift_created', 'shift_updated', 'shift_deleted', 'market_exchange_approved', 'team_week_published', 'shift_leader_set'] } }).sort({ createdAt: -1 }).lean();

  const ids = new Set();
  shifts.forEach(s => ids.add(String(s.user)));
  marks.forEach(m => ids.add(String(m.markedBy)));
  claims.forEach(c => { ids.add(String(c.owner)); ids.add(String(c.claimant)); });
  audits.forEach(a => {
    if (a.actor) ids.add(String(a.actor));
    const p = (a.after && a.after.user) || (a.before && a.before.user);
    if (p) ids.add(String(p));
  });
  noteDocs.forEach(n => (n.notes || []).forEach(x => ids.add(String(x.author))));
  const users = await User.find({ _id: { $in: [...ids] } }).select('name').lean();
  /* A change row can outlive the account it touched. Say so plainly instead of
     printing a generic "Employee" that reads like a bug. */
  const nameOf = id => {
    const u = users.find(x => String(x._id) === String(id));
    if (u && u.name) return u.name;
    const raw = String(id == null ? '' : id);
    if (!raw) return '-';
    return /^[0-9a-fA-F]{24}$/.test(raw) ? 'removed account' : raw;
  };

  const takeByKey = {}, giveByKey = {};
  for (const c of claims) {
    takeByKey[claimWindow(c.takeStart)] = { claim: c, other: nameOf(c.owner), user: String(c.claimant) };
    giveByKey[claimWindow(c.giveStart)] = { claim: c, other: nameOf(c.claimant), user: String(c.owner) };
  }
  const swapShifts = new Set();
  for (const w of swaps) { if (w.requesterShift) swapShifts.add(String(w.requesterShift)); if (w.acceptorShift) swapShifts.add(String(w.acceptorShift)); }

  const roster = shifts.map(s => {
    const mark = marks.find(m => String(m.shift) === String(s._id));
    const key = shiftKey(s);
    let source = 'Imported', changedBy = '-', note = 'original roster';
    if (mark) {
      source = mark.kind === 'noshow' ? 'No-show' : 'Lateness mark';
      changedBy = nameOf(mark.markedBy);
      note = mark.kind === 'noshow' ? 'did not come' : 'arrived ' + fmtMinutes(mark.minutes) + ' late' + (mark.note ? ' - ' + mark.note : '');
    } else if (takeByKey[key] && takeByKey[key].user === String(s.user)) {
      source = 'Partial swap'; changedBy = 'both confirmed'; note = 'slice from ' + takeByKey[key].other;
    } else if (giveByKey[key] && giveByKey[key].user === String(s.user)) {
      source = 'Swap back'; changedBy = 'both confirmed'; note = 'hours given back to ' + giveByKey[key].other;
    } else if (swapShifts.has(String(s._id))) {
      source = 'Swap'; changedBy = 'both confirmed'; note = 'exchanged hours';
    }
    return {
      date: dateOf(s), person: nameOf(s.user), start: s.startTime, end: s.endTime,
      hours: hoursOf(s), type: s.type, source, changedBy, note, userId: String(s.user)
    };
  });

  const AUDIT_LABEL = {
    roster_published: 'Roster import', shift_created: 'Shift added', shift_updated: 'Shift edited',
    shift_deleted: 'Shift removed', market_exchange_approved: 'Swap completed',
    team_week_published: 'Roster week published', shift_leader_set: 'Shift leader set'
  };
  const changes = [];
  for (const m of marks) {
    changes.push({
      when: m.markedAt, person: nameOf(m.user), what: m.kind === 'noshow' ? 'No-show' : 'Lateness mark', who: nameOf(m.markedBy),
      from: '-', to: m.kind === 'noshow' ? 'did not come' : fmtMinutes(m.minutes) + ' late'
    });
  }
  for (const c of claims) {
    changes.push({
      when: c.completedAt, person: nameOf(c.owner) + ' + ' + nameOf(c.claimant), what: 'Partial swap', who: nameOf(c.owner) + ' + ' + nameOf(c.claimant),
      from: nameOf(c.owner) + ' ' + hhmm(c.takeStart) + '-' + hhmm(c.takeEnd),
      to: nameOf(c.claimant) + ' gave ' + hhmm(c.giveStart) + '-' + hhmm(c.giveEnd)
    });
  }
  for (const a of audits) {
    if (a.action === 'market_claim_completed') continue;
    changes.push({
      when: a.createdAt, person: auditPerson(a, nameOf), what: AUDIT_LABEL[a.action] || a.action, who: a.actor ? nameOf(a.actor) : 'System',
      from: '-',
      to: shiftChangeText(a)
    });
  }
  changes.sort((a, b) => new Date(b.when) - new Date(a.when));

  /* hours imported: from the newest committed roster import that covers this period */
  const imports = await RosterImport.find({ committedAt: { $ne: null }, undoneAt: null }).sort({ committedAt: -1 }).limit(10).lean();
  const imported = {};
  let importedFrom = null;
  for (const imp of imports) {
    const rows = (imp.rows || []).filter(r => {
      const d = new Date(r.date).toISOString().slice(0, 10);
      return d >= from && d <= to;
    });
    if (!rows.length) continue;
    for (const r of rows) {
      const k = String(r.user);
      imported[k] = (imported[k] || 0) + hoursOf({ type: r.type, startTime: r.startTime, endTime: r.endTime });
    }
    importedFrom = imp.committedAt;
    break;
  }

  const hoursNow = {};
  for (const r of roster) hoursNow[r.userId] = Math.round(((hoursNow[r.userId] || 0) + r.hours) * 10) / 10;
  const names = {};
  for (const r of roster) names[r.userId] = r.person;
  const people = Object.keys(hoursNow).sort((a, b) => names[a].localeCompare(names[b])).map(id => ({
    id, name: names[id], hoursNow: hoursNow[id],
    hoursImported: imported[id] === undefined ? null : Math.round(imported[id] * 10) / 10,
    difference: imported[id] === undefined ? null : Math.round((hoursNow[id] - imported[id]) * 10) / 10
  }));

  /* One table, one shape. The roster as it stands after every change, in date
     order; every row - a shift or a change - carries the same nine fields. A
     change that a roster row already shows is not repeated as a second line. */
  const sheet = roster.map(r => ({
    date: r.date, person: r.person, start: r.start, end: r.end, hours: r.hours,
    type: r.type, source: r.source, changedBy: r.changedBy, note: r.note
  }));
  /* Each incident is its own row in the same nine columns: the author as the person,
     its own from and until times, the category as the type, the text in the note. */
  for (const doc of noteDocs) {
    const sh = shifts.find(x => String(x._id) === String(doc.shift));
    if (!sh) continue;
    for (const n of (doc.notes || [])) {
      const start = new Date(n.happenedAt || n.createdAt);
      sheet.push({
        date: dateOf(sh), person: nameOf(n.author), start: cairoHHMM(start),
        end: n.untilAt ? cairoHHMM(n.untilAt) : '', hours: '',
        type: n.category || 'Other', source: n.status === 'resolved' ? 'Incident resolved' : 'Incident open',
        changedBy: nameOf(n.author),
        note: n.content + (n.action ? ' | Action: ' + n.action : '') + (n.status === 'resolved' ? '' : ' | still open')
      });
    }
  }
  const shown = new Set(roster.map(r => r.date + '|' + r.person + '|' + r.source));
  for (const c of changes) {
    const d = new Date(c.when).toISOString().slice(0, 10);
    const key = d + '|' + (c.person || '-') + '|' + c.what;
    if (shown.has(key)) continue;
    shown.add(key);
    sheet.push({
      date: d, person: c.person || '-', start: '', end: '', hours: '',
      type: '-', source: c.what, changedBy: c.who,
      note: (c.from && c.from !== '-' ? c.from + ' -> ' : '') + c.to
    });
  }
  /* By date, and within a day the shifts first, then what happened around them. */
  sheet.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const aShift = a.start ? 0 : 1, bShift = b.start ? 0 : 1;
    if (aShift !== bShift) return aShift - bShift;
    return String(a.start || '').localeCompare(String(b.start || ''));
  });

  return {
    department: dept, from, to,
    roster, changes, sheet,
    stats: {
      people,
      importedFrom,
      swaps: claims.length,
      lateCount: marks.filter(m => m.kind === 'late').length,
      lateMinutes: marks.filter(m => m.kind === 'late').reduce((n, m) => n + (m.minutes || 0), 0),
      noshowCount: marks.filter(m => m.kind === 'noshow').length,
      totalHoursNow: Math.round(roster.reduce((n, r) => n + r.hours, 0) * 10) / 10,
      shiftCount: roster.length
    }
  };
}

router.get('/export/preview', managerOnly, async (req, res, next) => {
  try {
    const p = periodOf(req.query);
    const report = await buildReport(departmentOf(req), p.from, p.to);
    res.json({ success: true, ...report, label: p.label, fileName: 'systo_' + slug(report.department) + '_' + p.from + '_to_' + p.to + '.xlsx' });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.get('/export', managerOnly, async (req, res, next) => {
  try {
    const p = periodOf(req.query);
    const report = await buildReport(departmentOf(req), p.from, p.to);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Systo';
    wb.created = new Date();

    const ws = wb.addWorksheet('Export');
    ws.columns = [
      { header: 'Date', key: 'date', width: 12 }, { header: 'Person', key: 'person', width: 26 },
      { header: 'Start', key: 'start', width: 8 }, { header: 'End', key: 'end', width: 8 },
      { header: 'Hours', key: 'hours', width: 8 }, { header: 'Type', key: 'type', width: 12 },
      { header: 'Source', key: 'source', width: 16 }, { header: 'Changed by', key: 'changedBy', width: 22 },
      { header: 'Note', key: 'note', width: 46 }
    ];
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF3F6' } };
    if (report.sheet.length) report.sheet.forEach(r => ws.addRow(r));
    else ws.addRow({ date: '-', person: 'No shifts and no changes in this period', start: '-', end: '-', hours: '', type: '-', source: '-', changedBy: '-', note: '-' });
    ws.addRow([]);
    ws.addRow({ date: 'Total', person: '', start: '', end: '', hours: report.stats.totalHoursNow, type: '', source: report.stats.shiftCount + ' shifts', changedBy: '', note: report.department + ' \u00b7 ' + report.from + ' to ' + report.to + ' \u00b7 ' + report.changes.length + ' changes' });

    const buf = await wb.xlsx.writeBuffer();
    const name = 'systo_' + slug(report.department) + '_' + p.from + '_to_' + p.to + '.xlsx';
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="' + name + '"',
      'Cache-Control': 'no-store'
    });
    res.send(Buffer.from(buf));
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

router.get('/statistics', managerOnly, async (req, res, next) => {
  try {
    const p = periodOf(req.query);
    const report = await buildReport(departmentOf(req), p.from, p.to);
    res.json({ success: true, department: report.department, from: report.from, to: report.to, label: p.label, stats: report.stats });
  } catch (e) { res.status(409).json({ success: false, message: e.message }); }
});

/* Removing a test or stray record. A claim or a swap that was made by mistake
   cannot be undone from the screens, so the manager can delete it here. Only the
   record goes: shifts are never touched, and the removal is written to the audit. */
router.delete('/claim/:id', managerOnly, async (req, res, next) => {
  try {
    const claim = await Claim.findById(req.params.id);
    if (!claim) return res.status(404).json({ success: false, message: 'Claim not found.' });
    await Claim.deleteOne({ _id: claim._id });
    await Audit.create({ actor: req.user._id, action: 'claim_removed', resource: String(claim._id), before: { status: claim.status, owner: String(claim.owner), claimant: String(claim.claimant) } });
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.delete('/swap/:id', managerOnly, async (req, res, next) => {
  try {
    const swap = await Swap.findById(req.params.id);
    if (!swap) return res.status(404).json({ success: false, message: 'Swap record not found.' });
    await Swap.deleteOne({ _id: swap._id });
    await Audit.create({ actor: req.user._id, action: 'swap_record_removed', resource: String(swap._id), before: { status: swap.status, mode: swap.mode } });
    res.json({ success: true });
  } catch (e) { next(e); }
});



/* the daily backup timer starts with the app */
try { backup.start(); } catch (e) { console.error('backup scheduler did not start:', e.message); }

module.exports = router;
