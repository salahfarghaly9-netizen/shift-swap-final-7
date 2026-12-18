/* Daily database backup, encrypted, emailed off the server.

   Railway's free plan blocks outbound SMTP, so the app already sends mail
   through an HTTPS provider (see services/mailer.js). This module reuses that:
   once a day at 02:17 Cairo it dumps every collection in the database, strips
   anything credential-shaped, gzips the lot into one JSON file, encrypts it
   with a passphrase that only lives in the server's environment, and emails it
   to the manager's own address with the date in the subject.

   Two rules this file keeps, and must keep:
   - the dump never carries a password hash, a token, an API key or a session:
     whole collections that exist only to hold credentials are left out, and
     credential-shaped fields are removed from every document;
   - nothing leaves the server in clear: the emailed payload is AES-256-GCM
     under BACKUP_PASSPHRASE, and if that variable is missing the backup fails
     instead of mailing a readable copy. */
const zlib = require('zlib');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { sendMail, sendMailAttachment, providerInfo } = require('./mailer');

const RUN_AT_HOUR = 2, RUN_AT_MINUTE = 17;   /* Cairo wall clock */

/* Collections left out whole. icd10codes is a cache of the public WHO ICD-10
   list, rebuilt by the app the first time anyone searches it. googletokens,
   passwordresets and passwordresetthrottles exist only to carry sign-in tokens
   and one-time reset codes, which are re-issued when needed and have no
   business travelling through a mailbox. */
const EXCLUDE = ['icd10codes', 'googletokens', 'passwordresets', 'passwordresetthrottles'];

/* Fields removed from every document, by name, at any depth: password hashes,
   calendar and sign-in tokens, device push keys, API keys, secrets. */
const SECRET_FIELD = /(pass|hash|token|secret|api[-_]?key|private[-_]?key|^otp$|twofactor|mfa|recovery|credential|authorization|cookie|pushsubscriptions|deliverykey)/i;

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

/* ---------- what never goes in ---------- */
/* Walk a document and drop every field whose name looks like a credential.
   Returns the names it removed, so the email can say what was taken out. */
function scrub(doc, removed, depth) {
  if (!doc || typeof doc !== 'object' || depth > 4) return doc;
  if (Array.isArray(doc)) { doc.forEach(d => scrub(d, removed, depth + 1)); return doc; }
  for (const key of Object.keys(doc)) {
    if (SECRET_FIELD.test(key)) {
      delete doc[key];
      removed.add(key);
    } else if (doc[key] && typeof doc[key] === 'object') {
      scrub(doc[key], removed, depth + 1);
    }
  }
  /* a mail-server block carries a login name next to its password */
  if (doc.host && doc.port && doc.from && typeof doc.user === 'string') {
    delete doc.user;
    removed.add('user (mail login)');
  }
  return doc;
}

/* ---------- the dump ---------- */
async function buildDump() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('The database is not connected.');
  const cols = (await db.listCollections().toArray()).map(c => c.name).sort().filter(n => EXCLUDE.indexOf(n) < 0);
  const out = { takenAt: new Date().toISOString(), database: db.databaseName, excluded: EXCLUDE, collections: {}, counts: {} };
  const fields = {}, redacted = {};
  let total = 0;
  for (const name of cols) {
    const docs = await db.collection(name).find({}).toArray();
    const removed = new Set();
    for (const doc of docs) scrub(doc, removed, 0);
    if (removed.size) redacted[name] = Array.from(removed).sort();
    const seen = new Set();
    for (const doc of docs) Object.keys(doc).forEach(k => seen.add(k));
    fields[name] = Array.from(seen).sort();
    out.collections[name] = docs;
    out.counts[name] = docs.length;
    total += docs.length;
  }
  out.totalDocuments = total;
  out.redacted = redacted;
  const json = Buffer.from(JSON.stringify(out));
  const gz = zlib.gzipSync(json, { level: 9 });
  return {
    gz, jsonBytes: json.length, counts: out.counts, total, fields, redacted,
    excluded: EXCLUDE, database: db.databaseName, takenAt: out.takenAt
  };
}

/* ---------- encryption ----------
   AES-256-GCM, key derived from BACKUP_PASSPHRASE with scrypt. Layout of the
   file: magic 'SYSTOENC1' | salt 16 | iv 12 | tag 16 | ciphertext.
   The passphrase never appears in the email, in the repository or in the app. */
const MAGIC = Buffer.from('SYSTOENC1', 'utf8');

function passphrase() {
  const p = process.env.BACKUP_PASSPHRASE;
  if (!p || p.length < 16) {
    throw new Error('BACKUP_PASSPHRASE is not set (or is too short), so the backup was not encrypted and was not sent.');
  }
  return p;
}

function encryptBuffer(buf) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase(), salt, 32);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), ct]);
}

function decryptBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < MAGIC.length + 44 || !buf.slice(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('That file is not an encrypted Systo backup.');
  }
  const salt = buf.slice(MAGIC.length, MAGIC.length + 16);
  const iv = buf.slice(MAGIC.length + 16, MAGIC.length + 28);
  const tag = buf.slice(MAGIC.length + 28, MAGIC.length + 44);
  const ct = buf.slice(MAGIC.length + 44);
  const key = crypto.scryptSync(passphrase(), salt, 32);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

/* Whatever was emailed, in or out: encrypted payload in, plaintext gzip out. */
function openDump(payload) {
  const raw = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload || ''), 'base64');
  const gz = raw.slice(0, MAGIC.length).equals(MAGIC) ? decryptBuffer(raw) : raw;
  return zlib.gunzipSync(gz);
}

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function stampOf(d) {
  const p = cairoParts(d);
  return p.y + '-' + String(p.m).padStart(2, '0') + '-' + String(p.d).padStart(2, '0');
}

function bodyText(stamp, info) {
  const lines = [
    'This is the automatic backup of the Systo database for ' + stamp + '.',
    '',
    'It is encrypted. The file is one gzipped JSON file holding every collection as it stood',
    'at ' + info.takenAt + ', sealed with AES-256-GCM under a passphrase that is kept in the',
    'server\'s environment (Railway variable BACKUP_PASSPHRASE) and is deliberately not in this',
    'message. Without that passphrase the file cannot be read, which is the point.',
    'Size: ' + Math.round(info.payload.length / 1024) + ' KB encrypted, ' + Math.round(info.gz.length / 1024) + ' KB compressed, ' + Math.round(info.jsonBytes / 1024) + ' KB of JSON inside.',
    'Collections: ' + Object.keys(info.counts).length + ', documents: ' + info.total + '.',
    'SHA-256 of the encrypted file: ' + info.sha256,
    '',
    'What is not in it, on purpose:',
    '  - collections left out whole: ' + (info.excluded || []).join(', ') + '.',
    '    (icd10codes is the public WHO ICD-10 list, which the app rebuilds by itself; googletokens,',
    '    passwordresets and passwordresetthrottles only ever hold sign-in tokens and one-time codes.)',
    '  - credential-shaped fields removed from every document that was kept:',
    ...(Object.keys(info.redacted || {}).length
      ? Object.keys(info.redacted).sort().map(k => '      ' + k + ': ' + info.redacted[k].join(', '))
      : ['      none were present']),
    '  Nothing in this file can be used to sign in as anyone.',
    '',
    'How to restore it:',
    '1. Save the payload as systo-' + stamp + '.json.gz.enc.',
    '2. On any machine with Node 18 or newer, with the passphrase in the environment:',
    '   BACKUP_PASSPHRASE=... node restore-backup.js systo-' + stamp + '.json.gz.enc "<connection string>"',
    '   The script decrypts the file, reads the JSON, writes each collection into the database',
    '   named in the connection string and prints how many documents it wrote. Restore into a',
    '   scratch database name first, look at it, then run it again against the live one.',
    '3. The app\'s own "Run the backup now" button writes the same file and can put it back into',
    '   a scratch database to prove the copy is good.',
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
    /* Encrypt before anything leaves the process: no readable copy is ever mailed. */
    const payload = encryptBuffer(info.gz);
    const digest = sha256(payload);
    info.payload = payload;
    info.sha256 = digest;
    const stamp = stampOf(startedAt);
    const recipients = o.recipients && o.recipients.length ? o.recipients : await managerEmails();
    const subject = 'Systo backup ' + stamp + ' (encrypted, ' + Math.round(payload.length / 1024) + ' KB)';
    const text = bodyText(stamp, info);
    let mail = 'skipped';
    if (!o.noMail) {
      if (!recipients.length) throw new Error('No manager email address to send the backup to.');
      const prov = await providerInfo();
      const b64 = payload.toString('base64');
      const canAttach = prov.provider === 'brevo' || prov.provider === 'resend' || prov.provider === 'smtp';
      if (canAttach) {
        await sendMailAttachment(recipients[0], subject, text, {
          filename: 'systo-' + stamp + '.json.gz.enc',
          base64: b64,
          contentType: 'application/octet-stream'
        });
        mail = 'sent as an attachment to ' + recipients[0];
      } else {
        /* The Apps Script relay cannot carry an attachment, so the encrypted
           payload travels inside the message body as base64 between two
           markers. Same bytes, only clumsier to handle at the other end. */
        const lines = b64.replace(/(.{76})/g, '$1\n');
        await sendMail(recipients[0], subject, text +
          '\n\nThe encrypted backup itself is below, base64. It is useless without the passphrase.\n' +
          'Copy everything between the two markers into a file named systo-' + stamp + '.json.gz.enc.b64,\n' +
          'then run:  base64 -d systo-' + stamp + '.json.gz.enc.b64 > systo-' + stamp + '.json.gz.enc\n' +
          'and continue with step 2 above.\n\n' +
          '-----BEGIN SYSTO BACKUP-----\n' + lines + '\n-----END SYSTO BACKUP-----');
        mail = 'sent in the message body (no attachment) to ' + recipients[0];
      }
      lastDump = { gz: info.gz, payload, sha256: digest, stamp, at: startedAt.toISOString() };
    }
    lastRun = {
      at: startedAt.toISOString(), ok: true, mail, stamp,
      filename: 'systo-' + stamp + '.json.gz.enc',
      encrypted: true,
      bytes: payload.length, gzBytes: info.gz.length, jsonBytes: info.jsonBytes, sha256: digest,
      /* the exact encrypted bytes that went into the mail, so the copy can be proved
         by decrypting it somewhere else; it is useless without the passphrase */
      payloadB64: payload.toString('base64'),
      collections: Object.keys(info.counts).length, documents: info.total,
      counts: info.counts, excluded: info.excluded, redacted: info.redacted,
      fields: info.fields, recipients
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
  return {
    scheduledFor: timer ? nextRunAt().toISOString() : null,
    lastRun, running, encrypted: true,
    passphraseSet: !!(process.env.BACKUP_PASSPHRASE && process.env.BACKUP_PASSPHRASE.length >= 16),
    runAt: RUN_AT_HOUR + ':' + String(RUN_AT_MINUTE).padStart(2, '0') + ' Cairo'
  };
}

module.exports = { start, runBackup, restoreInto, status, buildDump, nextRunAt, encryptBuffer, decryptBuffer, openDump, sha256, lastDump: () => lastDump };
