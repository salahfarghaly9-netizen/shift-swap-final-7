/* Email delivery for notifications. SMTP settings are stored in AppSetting
   (key 'smtp') so the manager can configure them from the app without a
   redeploy. The password is encrypted at rest with JWT_SECRET. */
const crypto = require('crypto');
const Setting = require('../models/AppSetting');

let cache = null, cacheAt = 0;

function key() {
  return crypto.createHash('sha256').update(process.env.JWT_SECRET || 'shiftswap_insecure_default_2026').digest();
}
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return iv.toString('hex') + ':' + c.getAuthTag().toString('hex') + ':' + enc.toString('hex');
}
function decrypt(value) {
  try {
    const [iv, tag, data] = String(value).split(':');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'hex'));
    d.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([d.update(Buffer.from(data, 'hex')), d.final()]).toString('utf8');
  } catch { return null; }
}

async function getSmtp(force) {
  if (!force && cache && Date.now() - cacheAt < 60000) return cache;
  const s = await Setting.findOne({ key: 'smtp' });
  cache = s?.value || null;
  cacheAt = Date.now();
  return cache;
}

async function saveSmtp(cfg) {
  const value = {
    enabled: !!cfg.enabled,
    host: String(cfg.host || '').trim(),
    port: Number.isFinite(+cfg.port) ? +cfg.port : 465,
    user: String(cfg.user || '').trim(),
    from: String(cfg.from || '').trim(),
    passEnc: cfg.passEnc || null
  };
  await Setting.updateOne({ key: 'smtp' }, { $set: { value } }, { upsert: true });
  cache = value; cacheAt = Date.now();
  return value;
}

function appUrl() {
  return (process.env.APP_URL || 'https://shift-swap-2-production.up.railway.app').replace(/\/$/, '');
}

async function sendMail(to, subject, text) {
  const cfg = await getSmtp();
  if (!cfg?.enabled || !cfg.host || !cfg.user || !cfg.passEnc) return false;
  const pass = decrypt(cfg.passEnc);
  if (!pass) return false;
  const nodemailer = require('nodemailer');
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port || 465,
    secure: (cfg.port || 465) === 465,
    auth: { user: cfg.user, pass },
    connectionTimeout: 10000,
    socketTimeout: 15000
  });
  await transport.sendMail({
    from: cfg.from ? `"Nextcare Shift Swap" <${cfg.from}>` : `"Nextcare Shift Swap" <${cfg.user}>`,
    to, subject,
    text: text + '\n\nOpen the shift swap system: ' + appUrl()
  });
  return true;
}

/* Fire-and-forget email copy of an in-app notification. Never throws. */
async function mailNotification(userId, title, message) {
  try {
    const User = require('../models/User');
    const u = await User.findById(userId);
    if (!u?.email || u.emailNotifications === false) return;
    if (!u.isActive || (u.role !== 'manager' && u.membership !== 'approved')) return;
    await sendMail(u.email, 'Shift Swap: ' + title, title + '\n\n' + message);
  } catch (e) {
    console.warn('Email notification failed:', e.message);
  }
}

module.exports = { encrypt, getSmtp, saveSmtp, sendMail, mailNotification, appUrl };
