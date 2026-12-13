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

module.exports = router;
