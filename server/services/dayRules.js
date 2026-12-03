// The single place that decides which roster days can take part in a swap.
//
// Salah's rule (2026-12-03): days off and public holidays are swappable like any
// normal working day; days recorded as annual leave or sick leave never are.
//
// How a day is stored, and what that means here:
//   Morning / Afternoon / Night / Half / Training -> a working shift, swappable
//   AnnualLeave / SickLeave                       -> a full-day leave record, blocked
//   public holiday / day off (no Shift row)       -> no shift, swappable
//
// Nothing to offer: an off day or a holiday holds no shift, so there is nothing to
// hand over. What those days can do is take a shift in a swap (coverage, or the
// hours you receive back in an exchange) - which leave days can never do.
const Shift = require('../models/Shift');

const LEAVE_TYPES = ['AnnualLeave', 'SickLeave'];
const LEAVE_LABEL = { AnnualLeave: 'annual leave', SickLeave: 'sick leave' };

const isLeave = type => LEAVE_TYPES.includes(type);
const leaveLabel = type => LEAVE_LABEL[type] || 'leave';

// A stored shift can be offered only when it is real work, not leave.
function offerBlockReason(type) {
  if (!isLeave(type)) return null;
  const label = leaveLabel(type);
  return `That day is recorded as ${label}. ${label[0].toUpperCase() + label.slice(1)} days cannot be offered in a swap.`;
}

function dayStart(ms) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
function dayKey(ms) {
  return new Date(dayStart(ms)).toISOString().slice(0, 10);
}

// Leave records of this user that overlap the period they would be taking work.
async function leaveInWindow(userId, start, end, session) {
  const from = new Date(dayStart(start) - 86400000);
  const to = new Date(end);
  const rows = await Shift.find({ user: userId, type: { $in: LEAVE_TYPES }, date: { $gte: from, $lte: to } }).session(session || null);
  return rows.filter(s => { const d = dayStart(new Date(s.date).getTime()); return d < end && start < d + 86400000; });
}

// Throws when a person would take work on a day recorded as leave for them.
async function assertCanTake(userId, start, end, session, who = 'You') {
  const blocked = await leaveInWindow(userId, start, end, session);
  if (!blocked.length) return null;
  const labels = [...new Set(blocked.map(s => leaveLabel(s.type)))];
  const days = [...new Set(blocked.map(s => dayKey(new Date(s.date).getTime())))].sort();
  const titled = labels.map(l => l[0].toUpperCase() + l.slice(1)).join(' and ');
  const err = new Error(`${who} ${who === 'You' ? 'are' : 'is'} on ${labels.join(' and ')} on ${days.join(', ')}. ${titled} days cannot be swapped.`);
  err.status = 409;
  throw err;
}

module.exports = { LEAVE_TYPES, isLeave, leaveLabel, offerBlockReason, leaveInWindow, assertCanTake, dayStart, dayKey };
