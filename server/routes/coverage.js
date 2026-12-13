/* Coverage map: for one week, how many people are working in each part of the
   day, so thin spots are visible at a glance. Manager only, read-only.
   Leave days and days off are not coverage. */
const express = require('express');
const Person = require('../models/RosterPerson');
const Shift = require('../models/Shift');
const { protect, managerOnly } = require('../middleware/auth');

const router = express.Router();
router.use(protect, managerOnly);

const DAY = 86400000;
const BLOCK = 240; // four-hour blocks: 00-04, 04-08, 08-12, 12-16, 16-20, 20-24
const LEAVE = ['AnnualLeave', 'SickLeave', 'Training', 'Off'];

function iso(d) { return new Date(d).toISOString().slice(0, 10); }
function addDays(week, n) { return iso(new Date(week + 'T00:00:00Z').getTime() + n * DAY); }
function sundayOf(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return iso(d);
}
function minutes(t) { const p = String(t || '0:0').split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); }

router.get('/', async (req, res, next) => {
  try {
    const asked = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.week || '')) ? String(req.query.week) : iso(new Date());
    const week = sundayOf(asked);
    const from = new Date(week + 'T00:00:00Z');
    const to = new Date(addDays(week, 6) + 'T23:59:59Z');
    const days = [];
    for (let i = 0; i < 7; i++) {
      days.push({ date: addDays(week, i), blocks: Array.from({ length: 24 / (BLOCK / 60) }, () => 0), total: 0 });
    }
    const bucket = (dayIndex, startMin, endMin) => {
      if (dayIndex < 0 || dayIndex > 6) return;
      const first = Math.floor(startMin / BLOCK), last = Math.floor((endMin - 1) / BLOCK);
      for (let b = Math.max(0, first); b <= Math.min(days[dayIndex].blocks.length - 1, last); b++) days[dayIndex].blocks[b]++;
    };
    /* everyone with a shift record, plus the roster entries of people who have
       no account yet (their published schedule lives on the roster row) */
    const entries = [];
    const shifts = await Shift.find({ date: { $gte: from, $lte: to } }).lean();
    for (const s of shifts) entries.push({ date: iso(s.date), startTime: s.startTime, endTime: s.endTime, type: s.type });
    const persons = await Person.find({ $or: [{ linkedUser: null }, { linkedUser: { $exists: false } }] }).lean();
    for (const person of persons) {
      for (const e of (person.entries || [])) {
        if (e.date < week || e.date > addDays(week, 6)) continue;
        entries.push({ date: String(e.date).slice(0, 10), startTime: e.startTime, endTime: e.endTime, type: e.type });
      }
    }
    {
      for (const e of entries) {
        if (LEAVE.includes(e.type)) continue;
        const dayIndex = Math.round((new Date(String(e.date).slice(0, 10) + 'T00:00:00Z') - from) / DAY);
        if (dayIndex < 0 || dayIndex > 6) continue;
        const start = minutes(e.startTime);
        let end = minutes(e.endTime);
        if (end <= start) end += 1440;
        bucket(dayIndex, start, Math.min(end, 1440));
        if (end > 1440) bucket(dayIndex + 1, 0, end - 1440);
        days[dayIndex].total++;
      }
    }
    const thin = [];
    const blockLabel = b => String(b * 4).padStart(2, '0') + ':00-' + String(b * 4 + 4).padStart(2, '0') + ':00';
    days.forEach(d => d.blocks.forEach((count, b) => {
      if (count < 2) thin.push({ date: d.date, from: blockLabel(b).slice(0, 5), to: blockLabel(b).slice(6, 11), count });
    }));
    res.json({ success: true, week, blockHours: 4, days, thin: thin.slice(0, 40) });
  } catch (e) { next(e); }
});

module.exports = router;
