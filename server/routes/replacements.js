/* Find cover: for one of my shifts, work out which colleagues can actually take it,
   using their own shifts and leave, and let me ask one or several of them directly
   instead of posting to the whole team.

   The ranking is about hours and history only: nothing here scores reliability.
   Order is: nobody pushed over the 43 hour target first, then the lightest week,
   then people who have swapped with me before, then name. */
const express = require('express');
const Shift = require('../models/Shift');
const User = require('../models/User');
const Swap = require('../models/SwapRequest');
const Audit = require('../models/ScheduleAudit');
const { protect } = require('../middleware/auth');
const { notify, cairoStart } = require('../services/notificationService');
const { dayLabel } = require('../services/scheduleChanges');

const router = express.Router();
router.use(protect);

const LEAVE = ['AnnualLeave', 'SickLeave', 'Training', 'Off'];
const REST_HOURS = 11;
const TARGET_HOURS = 43;
const DAY = 86400000;

function iso(d) { return new Date(d).toISOString().slice(0, 10); }
function minutes(t) { const p = String(t || '0:0').split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); }
function absStart(shift) { return Math.floor(new Date(iso(shift.date) + 'T00:00:00Z').getTime() / 60000) + minutes(shift.startTime); }
function absEnd(shift) {
  const start = absStart(shift);
  let end = Math.floor(new Date(iso(shift.date) + 'T00:00:00Z').getTime() / 60000) + minutes(shift.endTime);
  if (end <= start) end += 1440;
  return end;
}
function sundayOf(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return iso(d);
}
function addDays(dateStr, n) { return iso(new Date(new Date(dateStr + 'T00:00:00Z').getTime() + n * DAY)); }
function clock(t) { return String(t || ''); }
/* Departments are typed by hand in two places, so compare them case and space blind. */
function normDept(v) { return String(v || '').trim().toLowerCase(); }
function hours(n) { return Math.round(n * 10) / 10; }

async function loadShift(id, user) {
  const shift = await Shift.findById(id);
  if (!shift) return { error: 404, message: 'Shift not found.' };
  if (String(shift.user) !== String(user._id) && user.role !== 'manager') return { error: 403, message: 'That is not your shift.' };
  return { shift };
}

/* Everyone who could take this shift, with the reason each one fits, and the
   people who were checked and ruled out so the answer is never a bare empty list. */
async function workOut(shift) {
  const targetStart = absStart(shift), targetEnd = absEnd(shift);
  const shiftHours = (targetEnd - targetStart) / 60;
  const day = iso(shift.date);
  const week = sundayOf(day);
  const weekFrom = new Date(week + 'T00:00:00Z');
  const weekTo = new Date(addDays(week, 6) + 'T23:59:59Z');
  const winFrom = new Date(Math.min(weekFrom.getTime(), (targetStart - 3 * 1440) * 60000));
  const winTo = new Date(Math.max(weekTo.getTime(), (targetEnd + 3 * 1440) * 60000));

  /* the manager approves cover, so managers are never suggested as cover */
  const sameDept = normDept(shift.department);
  const people = (await User.find({
    isActive: true, role: 'employee', membership: 'approved', _id: { $ne: shift.user }
  }).select('name department').lean()).filter(p => normDept(p.department) === sameDept);

  /* What the roster says about that moment, so an empty answer can tell the
     difference between "nobody has an account" and "everybody is busy". */
  const Person = require('../models/RosterPerson');
  const rosterPeople = await Person.find({}).select('name entries linkedUser').lean();
  let rosterOnShift = 0, rosterLinked = 0;
  for (const p of rosterPeople) {
    if (p.linkedUser) rosterLinked++;
    for (const e of (p.entries || [])) {
      if (LEAVE.includes(e.type) || !e.date || !e.startTime || !e.endTime) continue;
      const es = absStart(e), ee = absEnd(e);
      if (es < targetEnd && targetStart < ee) { rosterOnShift++; break; }
    }
  }

  const ids = people.map(p => p._id);
  const rows = ids.length ? await Shift.find({ user: { $in: ids }, date: { $gte: winFrom, $lte: winTo } }).lean() : [];
  const byUser = {};
  for (const s of rows) { const k = String(s.user); (byUser[k] = byUser[k] || []).push(s); }

  /* what a two-way swap needs: my own other shifts, and theirs further out */
  const today = iso(new Date());
  const horizon = addDays(today, 45);
  const from = new Date(today + 'T00:00:00Z'), to = new Date(horizon + 'T23:59:59Z');
  const myRows = await Shift.find({ user: shift.user, date: { $gte: from, $lte: to } }).lean();
  const myOther = myRows.filter(s => !LEAVE.includes(s.type) && String(s._id) !== String(shift._id));
  const weekOf = d => sundayOf(String(d).slice(0, 10));
  const inWeekOf = (d, w) => { const x = String(d).slice(0, 10); return x >= w && x <= addDays(w, 6); };
  const sumHours = rows => hours(rows.filter(s => !LEAVE.includes(s.type)).reduce((n, s) => n + (absEnd(s) - absStart(s)) / 60, 0));
  const wide = ids.length ? await Shift.find({ user: { $in: ids }, date: { $gte: from, $lte: to } }).lean() : [];
  const wideBy = {};
  for (const s of wide) { const k = String(s.user); (wideBy[k] = wideBy[k] || []).push(s); }

  const past = ids.length ? await Swap.find({
    status: 'Approved',
    $or: [{ requester: shift.user, acceptor: { $in: ids } }, { requester: { $in: ids }, acceptor: shift.user }]
  }).select('requester acceptor').lean() : [];
  const partners = {};
  for (const s of past) {
    const other = String(s.requester) === String(shift.user) ? String(s.acceptor) : String(s.requester);
    partners[other] = (partners[other] || 0) + 1;
  }

  const open = await Swap.find({ requesterShift: shift._id, status: { $in: ['Open', 'Proposed', 'Accepted'] } }).select('askedUser').lean();
  const asked = new Set(open.map(o => String(o.askedUser || '')).filter(Boolean));

  const candidates = [], skipped = [];
  for (const person of people) {
    const mine = byUser[String(person._id)] || [];
    const working = mine.filter(s => !LEAVE.includes(s.type));
    const onLeave = mine.some(s => ['AnnualLeave', 'SickLeave'].includes(s.type) && iso(s.date) === day);
    if (onLeave) { skipped.push({ name: person.name, reason: 'On leave that day' }); continue; }

    const clash = working.find(s => absStart(s) < targetEnd && targetStart < absEnd(s));
    if (clash) { skipped.push({ name: person.name, reason: 'Already working ' + clock(clash.startTime) + '-' + clock(clash.endTime) }); continue; }

    const tight = working.find(s => {
      const gap = Math.max(targetStart - absEnd(s), absStart(s) - targetEnd);
      return gap > 0 && gap < REST_HOURS * 60;
    });
    if (tight) { skipped.push({ name: person.name, reason: 'Under ' + REST_HOURS + ' hours rest around the shift' }); continue; }

    const inWeek = working.filter(s => { const d = iso(s.date); return d >= week && d <= addDays(week, 6); });
    const before = hours(inWeek.reduce((n, s) => n + (absEnd(s) - absStart(s)) / 60, 0));
    const after = hours(before + shiftHours);
    const over = after > TARGET_HOURS;

    const reasons = ['Free on ' + dayLabel(day)];
    if (over) reasons.push('Would be at ' + after + ' h that week, over the ' + TARGET_HOURS + ' h target');
    else reasons.push('Would be at ' + after + ' h that week, ' + hours(TARGET_HOURS - after) + ' h under the ' + TARGET_HOURS + ' h target');
    if (before === 0) reasons.push('Nothing else on their schedule that week');
    const withMe = partners[String(person._id)] || 0;
    if (withMe) reasons.push('Has swapped with you ' + withMe + (withMe === 1 ? ' time' : ' times') + ' before');

    /* Shifts of theirs the requester could take in return, so this is a swap
       and not just giving the shift away. */
    const returns = [];
    for (const t of (wideBy[String(person._id)] || [])) {
      if (LEAVE.includes(t.type) || t.status !== 'Confirmed') continue;
      if (iso(t.date) <= today) continue;
      const ts = absStart(t), te = absEnd(t);
      if (ts < targetEnd && targetStart < te) continue;
      if (myOther.some(s => absStart(s) < te && ts < absEnd(s))) continue;
      if (myOther.some(s => { const gap = Math.max(ts - absEnd(s), absStart(s) - te); return gap > 0 && gap < REST_HOURS * 60; })) continue;
      const tHours = (te - ts) / 60;
      /* Each side is measured in the week it actually lands in: I take their shift
         in that shift's week, they take mine in mine. */
      const myWeekAfter = sumHours(myOther.filter(s => inWeekOf(s.date, weekOf(t.date)))) + tHours;
      const theirWeekAfter = sumHours((wideBy[String(person._id)] || []).filter(s => String(s._id) !== String(t._id) && inWeekOf(s.date, week))) + shiftHours;
      returns.push({
        id: String(t._id), date: iso(t.date), startTime: t.startTime, endTime: t.endTime, type: t.type,
        hours: hours(tHours),
        myWeekAfter: hours(myWeekAfter),
        theirWeekAfter: hours(theirWeekAfter)
      });
    }
    returns.sort((a, b) => Math.abs(a.myWeekAfter - TARGET_HOURS) - Math.abs(b.myWeekAfter - TARGET_HOURS) || a.date.localeCompare(b.date));
    const best = returns.slice(0, 3);

    candidates.push({
      id: String(person._id), name: person.name,
      hoursBefore: before, hoursAfter: after, over, partners: withMe,
      reasons, asked: asked.has(String(person._id)),
      returns: best, returnCount: returns.length
    });
  }

  candidates.sort((a, b) =>
    Number(a.over) - Number(b.over) ||
    a.hoursAfter - b.hoursAfter ||
    b.partners - a.partners ||
    a.name.localeCompare(b.name)
  );

  return {
    candidates, skipped, checked: people.length, shiftHours, day,
    roster: { onShift: rosterOnShift, identities: rosterPeople.length, linked: rosterLinked }
  };
}

router.get('/:shiftId', async (req, res, next) => {
  try {
    const { shift, error, message } = await loadShift(req.params.shiftId, req.user);
    if (error) return res.status(error).json({ success: false, message });
    if (LEAVE.includes(shift.type)) return res.status(400).json({ success: false, message: 'That day is leave, so there is nothing to cover.' });
    if (cairoStart(shift) <= new Date()) return res.status(400).json({ success: false, message: 'That shift has already started.' });
    const out = await workOut(shift);
    res.json({
      success: true,
      shift: { id: String(shift._id), date: out.day, startTime: shift.startTime, endTime: shift.endTime, department: shift.department, hours: out.shiftHours },
      candidates: out.candidates,
      skipped: out.skipped.slice(0, 10),
      skippedCount: out.skipped.length,
      checked: out.checked,
      roster: out.roster
    });
  } catch (e) { next(e); }
});

/* Ask one person, or several at once. Each person gets their own request so the
   first yes wins and the others are closed automatically (see swapRequests accept). */
router.post('/:shiftId/ask', async (req, res, next) => {
  try {
    const { shift, error, message } = await loadShift(req.params.shiftId, req.user);
    if (error) return res.status(error).json({ success: false, message });
    if (LEAVE.includes(shift.type)) return res.status(400).json({ success: false, message: 'That day is leave, so there is nothing to cover.' });
    if (cairoStart(shift) <= new Date()) return res.status(400).json({ success: false, message: 'That shift has already started.' });
    const wanted = Array.isArray(req.body.userIds) ? req.body.userIds : (req.body.userId ? [req.body.userId] : []);
    const ids = [...new Set(wanted.map(String))];
    if (!ids.length) return res.status(400).json({ success: false, message: 'Choose at least one person to ask.' });
    if (ids.length > 5) return res.status(400).json({ success: false, message: 'Ask up to five people at once.' });

    const out = await workOut(shift);
    const fits = {};
    for (const c of out.candidates) fits[c.id] = c;
    const people = await User.find({ _id: { $in: ids } }).select('name department isActive').lean();

    const asked = [], refused = [];
    for (const person of people) {
      const name = person.name || 'This person';
      if (String(person._id) === String(shift.user)) { refused.push({ name, reason: 'That is your own shift.' }); continue; }
      if (person.isActive === false) { refused.push({ name, reason: 'Their account is not active.' }); continue; }
      if (person.department !== shift.department) { refused.push({ name, reason: 'Different department.' }); continue; }
      if (!fits[String(person._id)]) { refused.push({ name, reason: 'Not free for this shift any more.' }); continue; }
      const exists = await Swap.findOne({ requesterShift: shift._id, askedUser: person._id, status: { $in: ['Open', 'Proposed', 'Accepted'] } });
      if (exists) { refused.push({ name, reason: 'Already asked about this shift.' }); continue; }

      /* A chosen return shift makes this a real exchange: both shifts are named
         up front, the colleague accepts, then the requester confirms. */
      const back = req.body.returnShiftId && String(person._id) === String(req.body.userId) ? await Shift.findOne({ _id: req.body.returnShiftId, user: person._id, status: 'Confirmed' }) : null;
      if (req.body.returnShiftId && !back) { refused.push({ name, reason: 'That shift of theirs is no longer available.' }); continue; }
      if (back) {
        const swapEx = await Swap.create({
          requester: shift.user, requesterShift: shift._id, mode: 'Exchange',
          acceptor: person._id, acceptorShift: back._id, askedUser: person._id, urgency: 'Normal',
          reason: 'Asked ' + name + ' directly for a two-way swap'
        });
        const lineEx = 'You were asked directly to swap: your ' + dayLabel(iso(back.date)) + ' ' + back.startTime + '-' + back.endTime +
          ' for their ' + dayLabel(out.day) + ' ' + shift.startTime + '-' + shift.endTime + '. Open Swap to accept.';
        await notify(person._id, 'swap_offer', 'Exchange request', lineEx, swapEx._id);
        asked.push({ name, id: String(swapEx._id), mode: 'Exchange' });
        continue;
      }

      const swap = await Swap.create({
        requester: shift.user, requesterShift: shift._id, mode: 'Coverage', urgency: 'Urgent',
        askedUser: person._id, reason: 'Asked ' + name + ' directly to cover this shift'
      });
      const line = 'You were asked directly to cover ' + dayLabel(out.day) + ' ' + shift.startTime + '-' + shift.endTime + '. Open Swap Requests to accept.';
      await notify(person._id, 'swap_offer', 'Can you cover this shift?', line, swap._id);
      asked.push({ name, id: String(swap._id) });
    }

    if (asked.length) {
      shift.status = 'NeedsCoverage';
      await shift.save();
      await Audit.create({
        actor: req.user._id, action: 'replacement_asked', resource: String(shift._id),
        after: { asked: asked.map(a => a.id), people: asked.map(a => a.name) }
      });
    }
    res.json({ success: true, asked, refused });
  } catch (e) { next(e); }
});

module.exports = router;
