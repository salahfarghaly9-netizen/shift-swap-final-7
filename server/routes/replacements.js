/* Find me a replacement: for one of my shifts, suggest the colleagues who are
   actually free then (not working, not on leave, enough rest either side), and
   let me ask one of them directly instead of broadcasting to the whole team. */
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

function iso(d) { return new Date(d).toISOString().slice(0, 10); }
function minutes(t) { const p = String(t || '0:0').split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); }
function absStart(shift) { return Math.floor(new Date(iso(shift.date) + 'T00:00:00Z').getTime() / 60000) + minutes(shift.startTime); }
function absEnd(shift) {
  const start = absStart(shift);
  let end = Math.floor(new Date(iso(shift.date) + 'T00:00:00Z').getTime() / 60000) + minutes(shift.endTime);
  if (end <= start) end += 1440;
  return end;
}

async function loadShift(id, user) {
  const shift = await Shift.findById(id);
  if (!shift) return { error: 404, message: 'Shift not found.' };
  if (String(shift.user) !== String(user._id) && user.role !== 'manager') return { error: 403, message: 'That is not your shift.' };
  return { shift };
}

router.get('/:shiftId', async (req, res, next) => {
  try {
    const { shift, error, message } = await loadShift(req.params.shiftId, req.user);
    if (error) return res.status(error).json({ success: false, message });
    if (LEAVE.includes(shift.type)) return res.status(400).json({ success: false, message: 'That day is leave, so there is nothing to cover.' });
    if (cairoStart(shift) <= new Date()) return res.status(400).json({ success: false, message: 'That shift has already started.' });
    const targetStart = absStart(shift), targetEnd = absEnd(shift);
    const dayFrom = new Date((targetStart - 3 * 1440) * 60000);
    const dayTo = new Date((targetEnd + 3 * 1440) * 60000);
    /* the manager approves cover, so managers are never suggested as cover */
    const people = await User.find({
      isActive: true, role: 'employee', membership: 'approved',
      department: shift.department, _id: { $ne: shift.user }
    }).select('name').lean();
    const free = [];
    for (const person of people) {
      const nearby = await Shift.find({ user: person._id, date: { $gte: dayFrom, $lte: dayTo } }).lean();
      const leave = nearby.some(s => ['AnnualLeave', 'SickLeave'].includes(s.type) && iso(s.date) === iso(shift.date));
      if (leave) continue;
      const working = nearby.filter(s => !LEAVE.includes(s.type));
      const clashes = working.some(s => absStart(s) < targetEnd && targetStart < absEnd(s));
      if (clashes) continue;
      const restBroken = working.some(s => {
        const gap = Math.max(targetStart - absEnd(s), absStart(s) - targetEnd);
        return gap > 0 && gap < REST_HOURS * 60;
      });
      if (restBroken) continue;
      const weekHours = working.reduce((n, s) => n + (absEnd(s) - absStart(s)) / 60, 0);
      free.push({ id: String(person._id), name: person.name, hoursThisWeek: Math.round(weekHours * 10) / 10 });
    }
    /* fairest first: the people carrying the fewest hours that week */
    free.sort((a, b) => a.hoursThisWeek - b.hoursThisWeek || a.name.localeCompare(b.name));
    res.json({ success: true, shift: { id: String(shift._id), date: iso(shift.date), startTime: shift.startTime, endTime: shift.endTime }, suggestions: free.slice(0, 5), checked: people.length });
  } catch (e) { next(e); }
});

router.post('/:shiftId/ask', async (req, res, next) => {
  try {
    const { shift, error, message } = await loadShift(req.params.shiftId, req.user);
    if (error) return res.status(error).json({ success: false, message });
    const person = await User.findOne({ _id: req.body.userId, isActive: true }).select('name').lean();
    if (!person) return res.status(404).json({ success: false, message: 'That person is not available.' });
    if (String(person._id) === String(shift.user)) return res.status(400).json({ success: false, message: 'That is your own shift.' });
    if (cairoStart(shift) <= new Date()) return res.status(400).json({ success: false, message: 'That shift has already started.' });
    const open = await Swap.findOne({ requesterShift: shift._id, status: { $in: ['Open', 'Proposed', 'Accepted'] } });
    if (open) return res.status(409).json({ success: false, message: 'This shift already has an open request.' });
    const day = iso(shift.date);
    const swap = await Swap.create({
      requester: shift.user, requesterShift: shift._id, mode: 'Coverage', urgency: 'Urgent',
      reason: 'Asked ' + person.name + ' directly to cover this shift'
    });
    shift.status = 'NeedsCoverage';
    await shift.save();
    const line = 'You were asked directly to cover ' + dayLabel(day) + ' ' + shift.startTime + '-' + shift.endTime + '.';
    /* notify() already delivers the device push, so calling push() here sent it twice. */
    await notify(person._id, 'swap_offer', 'Can you cover this shift?', line, swap._id);
    await Audit.create({ actor: req.user._id, action: 'replacement_asked', resource: String(shift._id), after: { asked: String(person._id), swap: String(swap._id) } });
    res.json({ success: true, asked: person.name, swap: String(swap._id) });
  } catch (e) { next(e); }
});

module.exports = router;
