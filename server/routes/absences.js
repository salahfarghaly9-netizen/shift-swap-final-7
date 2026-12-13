/* Reporting an absence from the phone.
   A person marks their own shift as sick or emergency leave in two taps.
   The manager of that team is told which day and shift; the team is only told
   when the person also asks for cover. */
const express = require('express');
const Shift = require('../models/Shift');
const User = require('../models/User');
const Swap = require('../models/SwapRequest');
const Audit = require('../models/ScheduleAudit');
const { protect } = require('../middleware/auth');
const { notify, push, cairoStart } = require('../services/notificationService');
const { dayLabel } = require('../services/scheduleChanges');

const router = express.Router();
router.use(protect);

const KINDS = {
  Sick: { type: 'SickLeave', leaveKind: 'Sick', word: 'sick leave' },
  Casual: { type: 'AnnualLeave', leaveKind: 'Casual', word: 'emergency leave' }
};
const LEAVE_TYPES = ['AnnualLeave', 'SickLeave', 'Training'];

router.post('/', async (req, res, next) => {
  try {
    const kind = KINDS[String(req.body.kind || 'Sick')];
    if (!kind) return res.status(400).json({ success: false, message: 'Choose sick leave or emergency leave.' });
    const shift = await Shift.findById(req.body.shiftId);
    if (!shift) return res.status(404).json({ success: false, message: 'Shift not found.' });
    const isOwner = String(shift.user) === String(req.user._id);
    if (!isOwner && req.user.role !== 'manager') return res.status(403).json({ success: false, message: 'That is not your shift.' });
    if (LEAVE_TYPES.includes(shift.type)) return res.status(400).json({ success: false, message: 'That day is already recorded as leave.' });
    if (cairoStart(shift) <= new Date()) return res.status(400).json({ success: false, message: 'That shift has already started. Tell your manager directly.' });

    const note = String(req.body.note || '').trim().slice(0, 300);
    const day = new Date(shift.date).toISOString().slice(0, 10);
    const before = { type: shift.type, leaveKind: shift.leaveKind, status: shift.status };
    shift.type = kind.type;
    shift.leaveKind = kind.leaveKind;
    shift.notes = note ? ('Absence reported: ' + note) : shift.notes;
    await shift.save();

    const who = await User.findById(shift.user).select('name department').lean();
    const line = (who ? who.name : 'A team member') + ' reported ' + kind.word + ' for ' + dayLabel(day) + ' ' + shift.startTime + '-' + shift.endTime + '.';
    const managers = await User.find({ isActive: true, role: 'manager', department: shift.department }).select('_id').lean();
    for (const m of managers) await notify(m._id, 'absence_reported', 'Absence reported', line + (note ? ' Note: ' + note : ''), null, null, 'absence:' + shift._id);
    for (const m of managers) push(m._id, 'Absence reported', line);

    let coverage = false;
    if (req.body.askCoverage && isOwner) {
      const open = await Swap.exists({ requesterShift: shift._id, status: { $in: ['Open', 'Proposed', 'Accepted'] } });
      if (!open) {
        const swap = await Swap.create({
          requester: shift.user, requesterShift: shift._id, mode: 'Coverage', urgency: 'Urgent',
          reason: kind.word + (note ? ' - ' + note : '')
        });
        shift.status = 'NeedsCoverage';
        await shift.save();
        const team = await User.find({ isActive: true, department: shift.department, _id: { $ne: shift.user }, $or: [{ role: 'manager' }, { membership: 'approved' }] }).select('_id').lean();
        for (const u of team) await notify(u._id, 'swap_offer', 'Cover needed', line + ' Can you cover it?', swap._id);
        coverage = true;
      }
    }

    await Audit.create({ actor: req.user._id, action: 'absence_reported', resource: String(shift._id), before, after: { type: shift.type, leaveKind: shift.leaveKind, status: shift.status, kind: req.body.kind, coverage } });
    res.json({ success: true, absence: { date: day, startTime: shift.startTime, endTime: shift.endTime, kind: kind.word, coverage }, managersTold: managers.length });
  } catch (e) { next(e); }
});

module.exports = router;
