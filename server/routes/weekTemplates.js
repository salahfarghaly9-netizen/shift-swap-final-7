/* Week templates: keep a normal week and put it on another week.
   The manager saves the week he is looking at as a named template, then applies
   it to a future week. Nothing is overwritten: a person-day that already has
   something in the target week is skipped, and the preview says how many. */
const express = require('express');
const Person = require('../models/RosterPerson');
const Shift = require('../models/Shift');
const Audit = require('../models/ScheduleAudit');
const Template = require('../models/WeekTemplate');
const { protect, managerOnly } = require('../middleware/auth');
const { diff, notifyChanges } = require('../services/scheduleChanges');

const router = express.Router();
router.use(protect, managerOnly);

const DAY = 86400000;
function iso(d) { return new Date(d).toISOString().slice(0, 10); }
function addDays(week, n) { return iso(new Date(week + 'T00:00:00Z').getTime() + n * DAY); }
function weekEnd(week) { return addDays(week, 6); }
function validWeek(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
  const d = new Date(v + 'T00:00:00Z');
  return Number.isFinite(+d) && iso(d) === v && d.getUTCDay() === 0;
}
function dateKey(d) { return d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10); }
function dayIndex(week, date) {
  return Math.round((new Date(dateKey(date) + 'T00:00:00Z') - new Date(week + 'T00:00:00Z')) / DAY);
}

/* Read the week as it stands: shift records for people with accounts,
   roster entries for the people who have no account yet. */
async function readWeek(week) {
  const from = new Date(week + 'T00:00:00Z');
  const to = new Date(weekEnd(week) + 'T23:59:59Z');
  const people = [];
  const persons = await Person.find().lean();
  for (const person of persons) {
    let entries = [];
    if (person.linkedUser) {
      const shifts = await Shift.find({ user: person.linkedUser, date: { $gte: from, $lte: to } }).lean();
      entries = shifts.map(s => ({ day: dayIndex(week, s.date), startTime: s.startTime, endTime: s.endTime, type: s.type, workMode: s.workMode, leaveKind: s.leaveKind || '' }));
    } else {
      entries = (person.entries || []).filter(e => e.date >= week && e.date <= weekEnd(week))
        .map(e => ({ day: dayIndex(week, e.date), startTime: e.startTime, endTime: e.endTime, type: e.type, workMode: e.workMode, leaveKind: e.leaveKind || '' }));
    }
    entries = entries.filter(e => e.day >= 0 && e.day <= 6);
    if (entries.length) people.push({ name: person.name, hrCode: person.hrCode, userId: person.linkedUser || undefined, entries });
  }
  return people;
}

/* What applying a template to a week would do, and (when asked) do it. */
async function apply(template, week, commit) {
  const from = new Date(week + 'T00:00:00Z');
  const to = new Date(weekEnd(week) + 'T23:59:59Z');
  const result = { week, added: 0, skipped: 0, missing: 0, people: 0, notified: 0 };
  for (const person of template.people || []) {
    const target = addDays(week, 0);
    if (person.userId) {
      const existing = await Shift.find({ user: person.userId, date: { $gte: from, $lte: to } }).lean();
      const taken = new Set(existing.map(s => iso(s.date)));
      const before = existing.map(s => ({ date: iso(s.date), startTime: s.startTime, endTime: s.endTime, type: s.type }));
      const toAdd = (person.entries || []).filter(e => !taken.has(addDays(target, e.day)));
      result.skipped += (person.entries || []).length - toAdd.length;
      if (!toAdd.length) continue;
      if (commit) {
        await Shift.insertMany(toAdd.map(e => ({
          user: person.userId, date: new Date(addDays(target, e.day) + 'T00:00:00Z'), startTime: e.startTime, endTime: e.endTime,
          type: e.type, workMode: e.workMode || 'Unspecified', leaveKind: e.leaveKind || '', department: 'Team schedule', notes: 'From a week template'
        })));
        const changes = diff(before, before.concat(toAdd.map(e => ({ date: addDays(target, e.day), startTime: e.startTime, endTime: e.endTime, type: e.type }))));
        if (changes.length) { await notifyChanges(person.userId, changes); result.notified++; }
      }
      result.added += toAdd.length;
      result.people++;
      continue;
    }
    const roster = await Person.findOne({ hrCode: person.hrCode });
    if (!roster) { result.missing += (person.entries || []).length; continue; }
    const taken = new Set((roster.entries || []).filter(e => e.date >= week && e.date <= weekEnd(week)).map(e => e.date));
    const toAdd = (person.entries || []).filter(e => !taken.has(addDays(target, e.day)));
    result.skipped += (person.entries || []).length - toAdd.length;
    if (!toAdd.length) continue;
    if (commit) {
      for (const e of toAdd) roster.entries.push({ date: addDays(target, e.day), startTime: e.startTime, endTime: e.endTime, type: e.type, workMode: e.workMode || 'Unspecified', leaveKind: e.leaveKind || '' });
      await roster.save();
    }
    result.added += toAdd.length;
    result.people++;
  }
  return result;
}

router.get('/', async (req, res, next) => {
  try {
    const templates = await Template.find().select('name sourceWeek people createdAt').sort({ createdAt: -1 }).lean();
    res.json({ success: true, templates: templates.map(t => ({ _id: t._id, name: t.name, sourceWeek: t.sourceWeek, people: t.people.length, entries: t.people.reduce((n, p) => n + p.entries.length, 0), createdAt: t.createdAt })) });
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    const week = String(req.body.week || '');
    if (!validWeek(week)) return res.status(400).json({ success: false, message: 'Choose the Sunday that starts the week you want to save.' });
    const name = String(req.body.name || '').trim().slice(0, 120) || ('Week of ' + week);
    const people = await readWeek(week);
    if (!people.length) return res.status(400).json({ success: false, message: 'That week has no shifts or roster entries to save.' });
    const doc = await Template.create({ name, createdBy: req.user._id, sourceWeek: week, people });
    await Audit.create({ actor: req.user._id, action: 'week_template_saved', resource: String(doc._id), after: { name, week, people: people.length } });
    res.status(201).json({ success: true, template: { _id: doc._id, name: doc.name, sourceWeek: week, people: people.length, entries: people.reduce((n, p) => n + p.entries.length, 0) } });
  } catch (e) { next(e); }
});

router.post('/:id/preview', async (req, res, next) => {
  try {
    const template = await Template.findById(req.params.id).lean();
    if (!template) return res.status(404).json({ success: false, message: 'Template not found.' });
    const week = String(req.body.week || '');
    if (!validWeek(week)) return res.status(400).json({ success: false, message: 'Choose the Sunday that starts the week you want to fill.' });
    res.json({ success: true, preview: await apply(template, week, false) });
  } catch (e) { next(e); }
});

router.post('/:id/apply', async (req, res, next) => {
  try {
    const template = await Template.findById(req.params.id).lean();
    if (!template) return res.status(404).json({ success: false, message: 'Template not found.' });
    const week = String(req.body.week || '');
    if (!validWeek(week)) return res.status(400).json({ success: false, message: 'Choose the Sunday that starts the week you want to fill.' });
    const result = await apply(template, week, true);
    await Audit.create({ actor: req.user._id, action: 'week_template_applied', resource: String(template._id), after: result });
    res.json({ success: true, result });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try { await Template.deleteOne({ _id: req.params.id }); res.json({ success: true }); } catch (e) { next(e); }
});

module.exports = router;
