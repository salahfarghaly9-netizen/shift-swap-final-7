const express = require('express');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const router = express.Router();
const sign = id => jwt.sign({id}, process.env.JWT_SECRET, {expiresIn:'7d'});

router.post('/register', [
  body('name').trim().notEmpty(),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({min:6}),
  body('department').notEmpty(),
], async (req, res) => {
  const errs = validationResult(req);
  if (!errs.isEmpty()) return res.status(400).json({success:false, errors:errs.array()});
  try {
    const {name,email,password,department,role,managerCode} = req.body;
    if (await User.findOne({email})) return res.status(409).json({success:false,message:'Email already registered'});
    // All public registrations require an existing manager's approval.
    if(role==='manager'||managerCode)return res.status(403).json({success:false,message:'Manager accounts can only be granted by an existing manager.'});
    await User.create({name,email,password,department,role:'employee',membership:'pending'});
    res.status(201).json({success:true,pending:true,message:'Registration received. Your manager must approve your account before you can sign in.'});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
], async (req, res) => {
  const errs = validationResult(req);
  if (!errs.isEmpty()) return res.status(400).json({success:false, errors:errs.array()});
  try {
    const {email,password} = req.body;
    const user = await User.findOne({email}).select('+password');
    if (!user || !(await user.comparePassword(password)))
      return res.status(401).json({success:false,message:'Invalid email or password'});
    if(user.role!=='manager'&&user.membership!=='approved')return res.status(403).json({success:false,message:'Your account is awaiting manager approval.'});
    if (!user.isActive) return res.status(403).json({success:false,message:'Account inactive'});
    res.json({success:true, token:sign(user._id), user:user.toSafeObject()});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

router.get('/me', protect, (req, res) => res.json({success:true, user:req.user}));
/* ---- Password reset (self-service) -------------------------------------
   Two endpoints. The request endpoint never reveals whether an address is
   registered: it always answers with the same message and status. The token
   is random, single use, expires after 30 minutes and only its SHA-256 hash
   is stored. */
const crypto = require('crypto');
const PasswordReset = require('../models/PasswordReset');
const Audit = require('../models/ScheduleAudit');
const { sendMail, appUrl } = require('../services/mailer');

const RESET_TTL_MINUTES = 30;
const RESET_MESSAGE = 'If that email is registered, a reset link has been sent. Check the inbox, including the spam folder.';

function hashToken(t) {
  return crypto.createHash('sha256').update(String(t)).digest('hex');
}

router.post('/forgot-password', [
  body('email').isEmail().normalizeEmail(),
], async (req, res) => {
  const errs = validationResult(req);
  if (!errs.isEmpty()) return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
  const generic = { success: true, message: RESET_MESSAGE };
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const user = await User.findOne({ email });
    const eligible = user && user.isActive && (user.role === 'manager' || user.membership === 'approved');
    if (!eligible) return res.json(generic);

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + RESET_TTL_MINUTES * 60000);
    await PasswordReset.updateMany({ user: user._id, usedAt: null }, { $set: { usedAt: new Date() } });
    const rec = await PasswordReset.create({
      user: user._id,
      tokenHash: hashToken(token),
      expiresAt,
      requestedIp: (req.headers['x-forwarded-for'] || req.ip || '').toString().split(',')[0].trim() || null
    });

    const link = appUrl() + '/reset.html?token=' + token;
    const text = 'Hello ' + (user.name || '') + ',\n\n'
      + 'Someone asked to reset the password for your Nextcare Shift Swap account.\n\n'
      + 'Set a new password here (the link works once and expires in ' + RESET_TTL_MINUTES + ' minutes):\n'
      + link + '\n\n'
      + 'If this was not you, ignore this email. Your current password keeps working.\n\n'
      + 'Nextcare Shift Swap';
    let sent = false, mailError = null;
    try {
      sent = await sendMail(user.email, 'Shift Swap: reset your password', text);
      if (!sent) mailError = 'sendMail returned false: SMTP disabled or incomplete';
    } catch (e) {
      mailError = (e && e.message) ? e.message : String(e);
    }
    try {
      await PasswordReset.updateOne({ _id: rec._id }, { $set: { mailSent: !!sent, mailError: mailError ? String(mailError).slice(0, 300) : null } });
      const parts = String(user.email).split('@');
      const masked = parts[0].slice(0, 2) + '***@' + (parts[1] || '');
      await Audit.create({ action: 'password_reset_requested', resource: 'auth', after: { sent: !!sent, error: mailError ? String(mailError).slice(0, 300) : null, to: masked } });
    } catch (logErr) {
      console.warn('Reset audit failed:', logErr.message);
    }
    return res.json(generic);
  } catch (e) {
    console.warn('Forgot password failed:', e.message);
    return res.json(generic);
  }
});

router.post('/reset-password', [
  body('token').isString().trim().isLength({ min: 32 }),
  body('password').isString().isLength({ min: 8 }).withMessage('Use at least 8 characters.'),
], async (req, res) => {
  const errs = validationResult(req);
  if (!errs.isEmpty()) {
    const first = errs.array()[0];
    return res.status(400).json({ success: false, message: first.msg || 'Check the form and try again.' });
  }
  try {
    const rec = await PasswordReset.findOne({ tokenHash: hashToken(req.body.token), usedAt: null });
    if (!rec || rec.expiresAt.getTime() < Date.now())
      return res.status(400).json({ success: false, message: 'This reset link is invalid or has expired. Request a new one from the sign-in page.' });

    const user = await User.findById(rec.user).select('+password');
    if (!user || !user.isActive)
      return res.status(400).json({ success: false, message: 'This reset link is invalid or has expired. Request a new one from the sign-in page.' });

    user.password = req.body.password;
    await user.save();
    rec.usedAt = new Date();
    await rec.save();
    await PasswordReset.updateMany({ user: user._id, usedAt: null }, { $set: { usedAt: new Date() } });
    return res.json({ success: true, message: 'Your password has been changed. You can sign in now.' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Could not change the password. Try again in a moment.' });
  }
});

module.exports = router;
