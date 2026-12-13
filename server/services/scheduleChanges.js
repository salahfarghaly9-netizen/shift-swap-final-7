/* Schedule-change notices.
   After a schedule is published, only the people whose own shift actually
   changed hear about it, and they hear the day plus the old and the new time.
   Everyone else gets nothing. */
const { notify } = require('./notificationService');

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LEAVE_WORDS = { AnnualLeave: 'annual leave', SickLeave: 'sick leave', Training: 'training', Off: 'day off' };

function dayOf(entry) {
  const raw = entry.date;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw || '').slice(0, 10);
}

function dayLabel(date) {
  const d = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return date;
  return DAY_NAMES[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTH_NAMES[d.getUTCMonth()];
}

function slot(entry) {
  if (!entry) return 'day off';
  if (LEAVE_WORDS[entry.type]) return LEAVE_WORDS[entry.type];
  return entry.startTime + '-' + entry.endTime;
}

function byDate(entries) {
  const map = new Map();
  for (const entry of entries || []) {
    const date = dayOf(entry);
    if (!date) continue;
    if (!map.has(date)) map.set(date, []);
    map.get(date).push(slot(entry));
  }
  return map;
}

/* Compare two sets of entries and return one row per day that differs:
   { date, from, to } where from/to are the readable shift (or "day off"). */
function diff(before, after) {
  const oldMap = byDate(before);
  const newMap = byDate(after);
  const dates = [...new Set([...oldMap.keys(), ...newMap.keys()])].sort();
  const changes = [];
  for (const date of dates) {
    const from = (oldMap.get(date) || []).slice().sort().join(' + ') || 'day off';
    const to = (newMap.get(date) || []).slice().sort().join(' + ') || 'day off';
    if (from !== to) changes.push({ date, from, to });
  }
  return changes;
}

function summary(changes) {
  const shown = changes.slice(0, 6).map(c => dayLabel(c.date) + ': ' + c.from + ' to ' + c.to);
  if (changes.length > 6) shown.push('and ' + (changes.length - 6) + ' more day(s)');
  return shown.join('\n');
}

/* Send one notice per person. Nothing is sent when their schedule is unchanged. */
async function notifyChanges(userId, changes, options) {
  if (!userId || !changes || !changes.length) return null;
  const opts = options || {};
  return notify(userId, 'schedule_change', 'Your schedule changed', summary(changes), null, opts.session || null, opts.key);
}

module.exports = { diff, notifyChanges, dayLabel, summary };
