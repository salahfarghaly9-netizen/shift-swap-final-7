/* Diagnostics — read-only, manager only.
   Answers two questions the app could not answer before: does a person have a
   device notification subscription saved, and what happened to their password
   reset requests (requested, was the mail handed to the relay, was it used).
   To remove it: delete this file, the app.use line in server/index.js and the
   diagnostics card in public/extras.js. */
const express = require('express');
const User = require('../models/User');
const PasswordReset = require('../models/PasswordReset');
const Audit = require('../models/ScheduleAudit');
const { protect, managerOnly } = require('../middleware/auth');

const router = express.Router();
router.use(protect, managerOnly);

function mask(email) {
  const parts = String(email || '').split('@');
  return parts[0].slice(0, 2) + '***@' + (parts[1] || '');
}

router.get('/accounts', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 60);
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter = q ? { $or: [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }] } : {};
    const users = await User.find(filter).select('+pushSubscriptions').limit(10).lean();
    const accounts = [];
    for (const u of users) {
      const resets = await PasswordReset.find({ user: u._id }).sort({ createdAt: -1 }).limit(5).lean();
      const mail = await Audit.find({ action: 'password_reset_requested', 'after.to': mask(u.email) }).sort({ createdAt: -1 }).limit(5).lean();
      accounts.push({
        id: String(u._id), name: u.name, email: mask(u.email), role: u.role, membership: u.membership, isActive: u.isActive !== false,
        deviceSubscriptions: (u.pushSubscriptions || []).length,
        resets: resets.map(r => ({ requestedAt: r.createdAt, expiresAt: r.expiresAt, usedAt: r.usedAt || null, mailSent: r.mailSent === undefined ? null : r.mailSent, mailError: r.mailError || null })),
        resetMail: mail.map(m => ({ at: m.createdAt, sent: !!(m.after && m.after.sent), error: (m.after && m.after.error) || null }))
      });
    }
    res.json({ success: true, accounts });
  } catch (e) { next(e); }
});

/* Which device subscriptions are stored for an account, and where each one
   points. Read-only: it never sends anything. */
router.get('/push', async (req, res, next) => {
  try {
    const User = require('../models/User');
    const q = String(req.query.q || '').trim().slice(0, 60);
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter = q ? { $or: [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }] } : {};
    const users = await User.find(filter).select('+pushSubscriptions').limit(10).lean();
    const accounts = users.map(u => ({
      id: String(u._id), name: u.name, email: mask(u.email), role: u.role,
      subscriptions: ((u.pushSubscriptions || [])).map(sub => {
        let host = 'unknown';
        try { host = new URL(sub.endpoint).host; } catch (_) {}
        return { host, kind: host.indexOf('apple') >= 0 ? 'Apple (iPhone or iPad home-screen app)' : host.indexOf('fcm') >= 0 ? 'Chrome (Android or desktop)' : 'other', expirationTime: sub.expirationTime || null, hasKeys: !!(sub.keys && sub.keys.p256dh && sub.keys.auth) };
      })
    }));
    res.json({ success: true, accounts });
  } catch (e) { next(e); }
});

/* Send one test notification to the signed-in person's own devices only.
   Returns what the push service said, so "did it arrive" is not a guess. */
router.post('/test-push', async (req, res, next) => {
  try {
    const User = require('../models/User');
    const webpush = require('web-push');
    const service = require('../services/notificationService');
    /* a manager may target one account on purpose (used to prove a person's own
       device); everyone else can only test their own */
    const target = req.body && req.body.userId ? String(req.body.userId) : String(req.user._id);
    if (target !== String(req.user._id) && req.user.role !== 'manager') return res.status(403).json({ success: false, message: 'You can only test your own devices.' });
    const me = await User.findById(target).select('+pushSubscriptions name').lean();
    const subs = (me && me.pushSubscriptions) || [];
    if (!subs.length) return res.json({ success: true, sent: 0, message: 'No device notification subscription is saved for this account.' });
    await service.pushKeys();
    const title = 'Systo test notification';
    const body = 'If you can see this on your phone, device notifications are working.';
    const results = [];
    for (const sub of subs) {
      try {
        const r = await webpush.sendNotification(sub, JSON.stringify({ title, body, url: '/' }), { TTL: 600 });
        results.push({ endpointHost: new URL(sub.endpoint).host, accepted: true, statusCode: r && r.statusCode });
      } catch (e) {
        results.push({ endpointHost: (() => { try { return new URL(sub.endpoint).host; } catch (_) { return 'unknown'; } })(), accepted: false, statusCode: e.statusCode || null, error: String(e.message || '').slice(0, 160) });
      }
    }
    res.json({ success: true, target: me ? me.name : null, sent: results.length, title, body, results });
  } catch (e) { next(e); }
});

module.exports = router;
