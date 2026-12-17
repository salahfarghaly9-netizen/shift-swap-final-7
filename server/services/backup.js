/* Daily database backup, emailed off the server.

   Railway's free plan blocks outbound SMTP, so the app already sends mail
   through an HTTPS provider (see services/mailer.js). This module reuses that:
   once a day at 02:17 Cairo it dumps every collection in the database, gzips
   the lot into one JSON file, and emails it to the manager's own address with
   the date in the subject. The copy then lives outside Railway, in a mailbox,
   and survives the service or the database being deleted.

   Nothing here needs a token, an account or a network change: the app already
   holds the database connection and the mail provider. */
const zlib = require('zlib');
const mongoose = require('mongoose');
const { sendMail, sendMailAttachment, providerInfo } = require('./mailer');

const RUN_AT_HOUR = 2, RUN_AT_MINUTE = 17;   /* Cairo wall clock */
/* Two collections are left out on purpose. icd10codes is a cache of the public
   WHO ICD-10 list, rebuilt by the app the first time anyone searches it.
   googletokens holds Google sign-in tokens, which are re-issued by signing in
   again and have no business travelling through a mailbox. */
const EXCLUDE = ['icd10codes', 'googletokens'];
let timer = null, lastRun = null, running = false, lastDump = null;

/* ---------- Cairo wall clock ---------- */
function cairoParts(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute };
}
/* the real instant for a Cairo wall clock */
function cairoInstant(y, m, d, hh, mm) {
  let t = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i++) {
    const p = cairoParts(new Date(t));
    t += Date.UTC(y, m - 1, d, hh, mm) - Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
  }
  return new Date(t);
}
function nextRunAt() {
  const now = new Date();
  for (let add = 0; add < 3; add++) {
    const probe = new Date(now.getTime() + add * 86400000);
    const p = cairoParts(probe);
    const at = cairoInstant(p.y, p.m, p.d, RUN_AT_HOUR, RUN_AT_MINUTE);
    if (at.getTime() > now.getTime() + 60000) return at;
  }
  return new Date(now.getTime() + 86400000);
}

/* ---------- the dump ---------- */
async function buildDump() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('The database is not connected.');
  const cols = (await db.listCollections().toArray()).map(c => c.name).sort().filter(n => EXCLUDE.indexOf(n) < 0);
  const out = { takenAt: new Date().toISOString(), database: db.databaseName, excluded: EXCLUDE, collections: {}, counts: {} };
  let total = 0;
  for (const name of cols) {
    const docs = await db.collection(name).find({}).toArray();
    out.collections[name] = docs;
    out.counts[name] = docs.length;
    total += docs.length;
  }
  out.totalDocuments = total;
  const json = Buffer.from(JSON.stringify(out));
  const gz = zlib.gzipSync(json, { level: 9 });
  return { gz, jsonBytes: json.length, counts: out.counts, total, database: db.databaseName, takenAt: out.takenAt };
}

function stampOf(d) {
  const p = cairoParts(d);
  return p.y + '-' + String(p.m).padStart(2, '0') + '-' + String(p.d).padStart(2, '0');
}

function bodyText(stamp, info) {
  const lines = [
    'This is the automatic backup of the Systo database for ' + stamp + '.',
    '',
    'It is one gzipped JSON file holding every collection as it stood at ' + info.takenAt + '.',
    'Size: ' + Math.round(info.gz.length / 1024) + ' KB compressed, ' + Math.round(info.jsonBytes / 1024) + ' KB uncompressed.',
    'Collections: ' + Object.keys(info.counts).length + ', documents: ' + info.total + '.',
    'Left out on purpose: icd10codes (the public WHO ICD-10 list, which the app rebuilds by itself)',
    'and googletokens (Google sign-in tokens, re-issued by signing in again).',
    '',
    'How to restore it:',
    '1. Save the attachment as systo-' + stamp + '.json.gz.',
    '2. On any machine with Node 18 or newer:',
    '   gunzip systo-' + stamp + '.json.gz',
    '   node restore-backup.js systo-' + stamp + '.json <connection string>',
    '   The script reads the JSON, writes each collection into the database named in the',
    '   connection string, and prints how many documents it wrote. Restore into a scratch',
    '   database name first, look at it, then run it again against the live one.',
    '3. The app\'s own "Run the backup now" button writes the same file and can put it back',
    '   into a scratch database to prove the copy is good.',
    '',
    'Per-collection counts in this backup:',
    ...Object.keys(info.counts).sort().map(k => '  ' + k + ': ' + info.counts[k])
  ];
  return lines.join('\n');
}

async function runBackup(opts) {
  const o = opts || {};
  if (running) throw new Error('A backup is already running.');
  running = true;
  const startedAt = new Date();
  try {
    const info = await buildDump();
    const stamp = stampOf(startedAt);
    const recipients = o.recipients && o.recipients.length ? o.recipients : await managerEmails();
    const subject = 'Systo backup ' + stamp + ' (' + Math.round(info.gz.length / 1024) + ' KB)';
    const text = bodyText(stamp, info);
    let mail = 'skipped';
    if (!o.noMail) {
      if (!recipients.length) throw new Error('No manager email address to send the backup to.');
      const prov = await providerInfo();
      const b64 = info.gz.toString('base64');
      const canAttach = prov.provider === 'brevo' || prov.provider === 'resend' || prov.provider === 'smtp';
      if (canAttach) {
        await sendMailAttachment(recipients[0], subject, text, {
          filename: 'systo-' + stamp + '.json.gz',
          base64: b64,
          contentType: 'application/gzip'
        });
        mail = 'sent as an attachment to ' + recipients[0];
      } else {
        /* The Apps Script relay cannot carry an attachment, so the dump travels
           inside the message body as base64 between two markers. Same bytes,
           only clumsier to handle at the other end. */
        const lines = b64.replace(/(.{76})/g, '$1\n');
        await sendMail(recipients[0], subject, text +
          '\n\nThe backup itself is in this message below, base64 of the gzipped JSON.\n' +
          'Copy everything between the two markers into a file named systo-' + stamp + '.json.gz.b64,\n' +
          'then run:  base64 -d systo-' + stamp + '.json.gz.b64 > systo-' + stamp + '.json.gz  and continue with step 2 above.\n\n' +
          '-----BEGIN SYSTO BACKUP-----\n' + lines + '\n-----END SYSTO BACKUP-----');
        mail = 'sent in the message body (no attachment) to ' + recipients[0];
      }
      lastDump = { gz: info.gz, stamp, at: startedAt.toISOString() };
    }
    lastRun = {
      at: startedAt.toISOString(), ok: true, mail, stamp,
      filename: 'systo-' + stamp + '.json.gz',
      bytes: info.gz.length, jsonBytes: info.jsonBytes,
      collections: Object.keys(info.counts).length, documents: info.total,
      counts: info.counts, recipients
    };
    return lastRun;
  } catch (e) {
    lastRun = { at: startedAt.toISOString(), ok: false, error: e.message };
    throw e;
  } finally {
    running = false;
  }
}

async function managerEmails() {
  const User = require('../models/User');
  const users = await User.find({ role: 'manager', isActive: { $ne: false } }).select('email').lean();
  return users.map(u => u.email).filter(Boolean);
}

/* ---------- putting a dump back, to prove the copy ---------- */
async function restoreInto(dumpBuffer, targetName) {
  const parsed = JSON.parse(dumpBuffer.toString('utf8'));
  if (!parsed || !parsed.collections) throw new Error('That file is not a Systo backup.');
  const conn = mongoose.connection;
  const target = conn.client.db(targetName);
  const written = {};
  for (const name of Object.keys(parsed.collections)) {
    const docs = parsed.collections[name] || [];
    if (!docs.length) { written[name] = 0; continue; }
    await target.collection(name).insertMany(docs, { ordered: false });
    written[name] = docs.length;
  }
  const readBack = {};
  for (const name of Object.keys(parsed.collections)) {
    readBack[name] = await target.collection(name).countDocuments();
  }
  await target.dropDatabase();
  return { source: parsed.database, target: targetName, takenAt: parsed.takenAt, written, readBack, dropped: true };
}

/* ---------- the daily timer ---------- */
function schedule() {
  if (timer) clearTimeout(timer);
  const at = nextRunAt();
  const ms = Math.max(60000, at.getTime() - Date.now());
  timer = setTimeout(() => {
    runBackup().catch(e => console.error('daily backup failed:', e.message))
      .finally(() => schedule());
  }, ms);
  if (timer.unref) timer.unref();
  return at;
}

function start() {
  if (timer) return nextRunAt();
  const at = schedule();
  console.log('daily backup scheduled for ' + at.toISOString());
  return at;
}

function status() {
  return { scheduledFor: timer ? nextRunAt().toISOString() : null, lastRun, running, runAt: RUN_AT_HOUR + ':' + String(RUN_AT_MINUTE).padStart(2, '0') + ' Cairo' };
}

module.exports = { start, runBackup, restoreInto, status, buildDump, nextRunAt, lastDump: () => lastDump };
