/* Tell the manager when the app breaks, without ever putting the team's data
   in an email.

   Rules this file keeps, and must keep:
   - the message carries the method, the route path, the status, the error text
     and a count of how many errors were folded into it;
   - it never carries a request body, a query string, a header, a token, an
     email address or anything read from the database;
   - the route is reduced to its path pattern: anything that looks like an id
     (24 hex characters, or a long number) is replaced with :id;
   - at most one message every 15 minutes. Errors inside that window are counted
     and reported in the next message, so a crash loop cannot flood the mailbox.
*/
const { sendMail } = require('./mailer');

const WINDOW_MS = 15 * 60 * 1000;
let windowStart = 0, suppressed = 0, lastSentAt = null, lastError = null, lastAttempt = null, lastSubject = null, lastBody = null;

/* Keep only the shape of the route: no ids, no query, nothing user-supplied. */
function safeRoute(req) {
  const raw = String((req && (req.baseUrl || '') + (req.route ? req.path : req.path)) || req.originalUrl || '');
  const pathOnly = raw.split('?')[0].split('#')[0];
  return pathOnly
    .replace(/\/[0-9a-fA-F]{24}(?=\/|$)/g, '/:id')
    .replace(/\/\d{4,}(?=\/|$)/g, '/:n')
    .slice(0, 120) || '/';
}

/* Error text can itself contain data if a driver echoes a value. Strip the two
   shapes that could carry a person: email addresses and 24-hex ids. */
function safeText(message) {
  return String(message || '')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[address hidden]')
    .replace(/[0-9a-fA-F]{24}/g, '[id hidden]')
    .slice(0, 400);
}

async function reportError(req, err, status) {
  const now = Date.now();
  if (now - windowStart < WINDOW_MS) { suppressed += 1; lastAttempt = { at: new Date(now).toISOString(), sent: false, reason: 'rate limited' }; return { sent: false, reason: 'rate limited' }; }
  const recipients = await managerEmails();
  if (!recipients.length) { lastAttempt = { at: new Date(now).toISOString(), sent: false, reason: 'no manager address' }; return { sent: false, reason: 'no manager address' }; }
  const route = safeRoute(req);
  /* A fixed summary, never the raw exception text: the name, then one short
     sanitised line, cut off, because an exception can quote a name or a value
     from the request it came from. */
  const errName = String((err && err.name) || 'Error').slice(0, 40);
  const rawText = safeText(err && err.message);
  const text = rawText ? rawText.slice(0, 120) + (rawText.length > 120 ? '…' : '') : 'no message';
  const body = [
    'Systo reported a server error.',
    '',
    'When: ' + new Date(now).toISOString() + ' (' + new Date(now).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }) + ' Cairo)',
    'What: ' + String((req && req.method) || 'GET') + ' ' + route,
    'Status: ' + status,
    'Error: ' + errName + ' — ' + text,
    suppressed ? 'Folded into this message: ' + suppressed + ' more error(s) in the last 15 minutes.' : '',
    '',
    'No request contents, no personal data and no database rows are included in this message, by design.',
    'Open the app: https://shift-swap-2-production.up.railway.app'
  ].filter(Boolean).join('\n');
  try {
    const subject = 'Systo error: ' + route + ' (' + status + ')';
  await sendMail(recipients[0], subject, body);
  lastSubject = subject;
  lastBody = body;
    windowStart = now;
    suppressed = 0;
    lastSentAt = new Date(now).toISOString();
    lastError = { route, status, name: errName, text, at: lastSentAt };
    lastAttempt = { at: lastSentAt, sent: true, to: recipients[0], route, status };
    return { sent: true, to: recipients[0], route, status };
  } catch (e) {
    /* if the mail path itself is what broke, say so on the server log only */
    console.error('error alert could not be sent:', e.message);
    lastAttempt = { at: new Date(now).toISOString(), sent: false, reason: e.message };
    return { sent: false, reason: e.message };
  }
}

async function managerEmails() {
  try {
    const User = require('../models/User');
    const users = await User.find({ role: 'manager', isActive: { $ne: false } }).select('email').lean();
    return users.map(u => u.email).filter(Boolean);
  } catch (e) { return []; }
}

function status() {
  return { lastSentAt, lastError, lastAttempt, lastSubject, lastBody, suppressedSinceWindowStart: suppressed, windowMinutes: WINDOW_MS / 60000 };
}

module.exports = { reportError, status, safeRoute, safeText };
