/* Email delivery for notifications.

   Railway's free plan blocks outbound SMTP (connections to 465 and 587 time
   out), so email leaves the server through an HTTPS email API. The provider is
   picked from the environment:

     MAIL_PROVIDER           apps_script | brevo | resend | smtp (auto when unset)
     MAIL_FROM               sender address (default nc.shiftswap@gmail.com)
     MAIL_FROM_NAME          sender display name (default "Nextcare Shift Swap")
     APPS_SCRIPT_MAIL_URL    Google Apps Script web app that sends as that Gmail
     APPS_SCRIPT_MAIL_SECRET shared secret the script checks
     BREVO_API_KEY           Brevo v3 API key
     RESEND_API_KEY          Resend API key

   SMTP stays available as a fallback configured from the app itself
   (AppSetting key 'smtp'); its password is encrypted at rest with JWT_SECRET.
   Nothing here ever logs the API key or the SMTP password. */
const crypto = require('crypto');
const https = require('https');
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

/* The provider can also be configured from the manager's Email alerts page,
   so a key can be dropped in from a phone without touching hosting settings.
   A saved choice wins over the environment. */
async function getHttpConfig() {
  const s = await Setting.findOne({ key: 'mailProvider' });
  const v = s?.value || {};
  return {
    provider: String(v.provider || '').toLowerCase(),
    apiKey: v.apiKeyEnc ? decrypt(v.apiKeyEnc) : '',
    appsScriptUrl: String(v.appsScriptUrl || ''),
    secret: v.secretEnc ? decrypt(v.secretEnc) : '',
    from: String(v.from || ''),
    fromName: String(v.fromName || '')
  };
}

async function saveProviderConfig(body) {
  const provider = String(body.provider || '').toLowerCase();
  if (!['brevo', 'resend', 'apps_script', 'smtp', ''].includes(provider)) throw new Error('Choose Brevo, Resend, Apps Script or the SMTP account.');
  const current = (await Setting.findOne({ key: 'mailProvider' }))?.value || {};
  const value = {
    provider,
    from: String(body.from ?? current.from ?? '').trim(),
    fromName: String(body.fromName ?? current.fromName ?? '').trim(),
    appsScriptUrl: String(body.appsScriptUrl ?? current.appsScriptUrl ?? '').trim(),
    apiKeyEnc: current.apiKeyEnc || null,
    secretEnc: current.secretEnc || null
  };
  if (body.apiKey) value.apiKeyEnc = encrypt(String(body.apiKey).trim());
  if (body.clearKey) value.apiKeyEnc = null;
  if (body.secret) value.secretEnc = encrypt(String(body.secret).trim());
  await Setting.updateOne({ key: 'mailProvider' }, { $set: { value } }, { upsert: true });
  return value;
}

/* Which provider will actually send right now, and with what. */
async function resolveProvider() {
  const cfg = await getHttpConfig();
  if (['brevo', 'resend', 'apps_script'].includes(cfg.provider)) return Object.assign({ name: cfg.provider, source: 'app settings' }, cfg);
  const name = provider();
  return {
    name,
    source: 'hosting settings',
    apiKey: name === 'brevo' ? process.env.BREVO_API_KEY : name === 'resend' ? process.env.RESEND_API_KEY : '',
    appsScriptUrl: process.env.APPS_SCRIPT_MAIL_URL,
    from: '', fromName: ''
  };
}

function appUrl() {
  return (process.env.APP_URL || 'https://shift-swap-2-production.up.railway.app').replace(/\/$/, '');
}

function fromAddress() {
  return String(process.env.MAIL_FROM || 'nc.shiftswap@gmail.com').trim();
}
function fromName() {
  return String(process.env.MAIL_FROM_NAME || 'Nextcare Shift Swap').trim();
}

function provider() {
  const explicit = String(process.env.MAIL_PROVIDER || '').trim().toLowerCase();
  if (explicit) return explicit;
  if (process.env.APPS_SCRIPT_MAIL_URL) return 'apps_script';
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  return 'smtp';
}

/* Small HTTPS JSON client. No dependencies, so it works on the free plan's
   Node runtime without fetch assumptions. Follows a 302 to a GET, which is how
   an Apps Script web app returns its JSON body. */
function httpsJson(urlStr, opts = {}) {
  const method = opts.method || 'POST';
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  const body = opts.body == null ? null : Buffer.from(JSON.stringify(opts.body), 'utf8');
  const timeoutMs = opts.timeoutMs || 20000;
  const redirects = opts.redirects == null ? 3 : opts.redirects;

  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch { return reject(new Error('Invalid email endpoint URL')); }
    if (u.protocol !== 'https:') return reject(new Error('Email endpoint must be https'));
    if (body) headers['Content-Length'] = body.length;
    const req = https.request({
      hostname: u.hostname,
      port: u.port || 443,
      path: (u.pathname || '/') + (u.search || ''),
      method,
      headers,
      timeout: timeoutMs
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', c => { if (data.length < 20000) data += c; });
      res.on('end', () => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirects > 0) {
          const next = new URL(res.headers.location, u).toString();
          return httpsJson(next, { method: 'GET', headers: {}, body: null, timeoutMs, redirects: redirects - 1 }).then(resolve, reject);
        }
        let json = null;
        try { json = data ? JSON.parse(data) : null; } catch { /* non-JSON body */ }
        resolve({ status, json, text: data });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Email service did not answer within ' + Math.round(timeoutMs / 1000) + 's')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function failure(providerName, res) {
  const detail = (res.json && (res.json.error || res.json.message)) || (res.text || '').slice(0, 200) || 'no response body';
  return new Error(providerName + ' rejected the email (HTTP ' + res.status + '): ' + detail);
}

async function sendViaAppsScript(to, subject, text, cfg) {
  const url = (cfg && cfg.appsScriptUrl) || process.env.APPS_SCRIPT_MAIL_URL;
  if (!url) throw new Error('APPS_SCRIPT_MAIL_URL is not set');
  const res = await httpsJson(url, {
    body: {
      secret: (cfg && cfg.secret) || process.env.APPS_SCRIPT_MAIL_SECRET || '',
      to,
      subject,
      text: text + '\n\nOpen the shift swap system: ' + appUrl()
    }
  });
  if (res.status >= 200 && res.status < 300 && res.json && res.json.ok) return res.json;
  if (res.json && res.json.ok === false) throw new Error('Apps Script refused the email: ' + (res.json.error || 'unknown reason'));
  throw failure('Apps Script', res);
}

async function sendViaBrevo(to, subject, text, cfg) {
  const apiKey = (cfg && cfg.apiKey) || process.env.BREVO_API_KEY;
  if (!apiKey) throw new Error('BREVO_API_KEY is not set');
  const res = await httpsJson('https://api.brevo.com/v3/smtp/email', {
    headers: { 'api-key': apiKey, accept: 'application/json' },
    body: {
      sender: { name: (cfg && cfg.fromName) || fromName(), email: (cfg && cfg.from) || fromAddress() },
      to: [{ email: to }],
      subject,
      textContent: text + '\n\nOpen the shift swap system: ' + appUrl()
    }
  });
  if (res.status >= 200 && res.status < 300) return res.json || {};
  throw failure('Brevo', res);
}

async function sendViaResend(to, subject, text, cfg) {
  const apiKey = (cfg && cfg.apiKey) || process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY is not set');
  const res = await httpsJson('https://api.resend.com/emails', {
    headers: { Authorization: 'Bearer ' + apiKey },
    body: {
      from: ((cfg && cfg.fromName) || fromName()) + ' <' + ((cfg && cfg.from) || fromAddress()) + '>',
      to: [to],
      subject,
      text: text + '\n\nOpen the shift swap system: ' + appUrl()
    }
  });
  if (res.status >= 200 && res.status < 300) return res.json || {};
  throw failure('Resend', res);
}

async function sendViaSmtp(to, subject, text) {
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
    from: cfg.from ? '"Nextcare Shift Swap" <' + cfg.from + '>' : '"Nextcare Shift Swap" <' + cfg.user + '>',
    to, subject,
    text: text + '\n\nOpen the shift swap system: ' + appUrl()
  });
  return true;
}

/* Sends one plain-text email. Returns true when the provider accepted it,
   false only when SMTP is the provider and it is not configured. Throws with a
   readable message when the provider is configured but the send failed, so the
   caller can record why. */
async function sendMail(to, subject, text) {
  if (!to) throw new Error('No recipient address');
  const cfg = await resolveProvider();
  switch (cfg.name) {
    case 'apps_script': await sendViaAppsScript(to, subject, text, cfg); return true;
    case 'brevo': await sendViaBrevo(to, subject, text, cfg); return true;
    case 'resend': await sendViaResend(to, subject, text, cfg); return true;
    case 'smtp': return sendViaSmtp(to, subject, text);
    default: throw new Error('Unknown MAIL_PROVIDER "' + (cfg.name || '') + '"');
  }
}


/* Send one message with a single attachment. Used by the daily backup: the
   dump has to leave the server, and this is the only delivery path the app
   already has. Not every provider can carry an attachment, so say which. */
async function sendMailAttachment(to, subject, text, att) {
  if (!to) throw new Error('No recipient address');
  if (!att || !att.base64) throw new Error('Nothing to attach');
  const cfg = await resolveProvider();
  if (cfg.name === 'brevo') {
    const apiKey = (cfg && cfg.apiKey) || process.env.BREVO_API_KEY;
    if (!apiKey) throw new Error('BREVO_API_KEY is not set');
    const res = await httpsJson('https://api.brevo.com/v3/smtp/email', {
      headers: { 'api-key': apiKey, accept: 'application/json' },
      body: {
        sender: { name: (cfg && cfg.fromName) || fromName(), email: (cfg && cfg.from) || fromAddress() },
        to: [{ email: to }],
        subject,
        textContent: text,
        attachment: [{ name: att.filename, content: att.base64 }]
      }
    });
    if (res.status >= 200 && res.status < 300) return res.json || {};
    throw failure('Brevo', res);
  }
  if (cfg.name === 'resend') {
    const apiKey = (cfg && cfg.apiKey) || process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error('RESEND_API_KEY is not set');
    const res = await httpsJson('https://api.resend.com/emails', {
      headers: { Authorization: 'Bearer ' + apiKey },
      body: {
        from: ((cfg && cfg.fromName) || fromName()) + ' <' + ((cfg && cfg.from) || fromAddress()) + '>',
        to: [to], subject, text,
        attachments: [{ filename: att.filename, content: att.base64 }]
      }
    });
    if (res.status >= 200 && res.status < 300) return res.json || {};
    throw failure('Resend', res);
  }
  if (cfg.name === 'smtp') {
    const c = await getSmtp();
    if (!c || !c.enabled || !c.host || !c.user || !c.passEnc) throw new Error('SMTP is not configured.');
    const nodemailer = require('nodemailer');
    const transport = nodemailer.createTransport({
      host: c.host, port: c.port || 465, secure: (c.port || 465) === 465,
      auth: { user: c.user, pass: decrypt(c.passEnc) },
      connectionTimeout: 15000, socketTimeout: 30000
    });
    await transport.sendMail({
      from: '"Nextcare Shift Swap" <' + (c.from || c.user) + '>',
      to, subject, text,
      attachments: [{ filename: att.filename, content: Buffer.from(att.base64, 'base64'), contentType: att.contentType || 'application/gzip' }]
    });
    return true;
  }
  throw new Error('The ' + cfg.name + ' mail provider cannot carry an attachment.');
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

/* What the manager's Email alerts page shows, without exposing any secret. */
async function providerInfo() {
  const cfg = await resolveProvider();
  const ready = cfg.name === 'smtp' ? null
    : cfg.name === 'apps_script' ? !!cfg.appsScriptUrl
      : cfg.name === 'brevo' || cfg.name === 'resend' ? !!cfg.apiKey : false;
  return {
    provider: cfg.name,
    source: cfg.source,
    /* The Apps Script relay decides the From address itself. For that provider
       `from` is empty and the saved address is only a fallback, so no screen can
       present it as the sender by mistake. */
    from: cfg.name === 'apps_script' ? '' : (cfg.from || fromAddress()),
    fallbackFrom: cfg.from || fromAddress(),
    fromName: cfg.fromName || fromName(),
    senderMode: cfg.name === 'apps_script' ? 'relay' : 'address',
    ready
  };
}

module.exports = { encrypt, getSmtp, saveSmtp, sendMail, sendMailAttachment, mailNotification, appUrl, provider, providerInfo, getHttpConfig, saveProviderConfig, resolveProvider };
