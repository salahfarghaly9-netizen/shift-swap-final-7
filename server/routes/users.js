const express = require('express');
const User = require('../models/User');
const Person = require('../models/RosterPerson');
const Offer = require('../models/MarketOffer');
const Shift = require('../models/Shift');
const Swap = require('../models/SwapRequest');
const Notification = require('../models/Notification');
const Audit = require('../models/ScheduleAudit');
const { protect, managerOnly } = require('../middleware/auth');
const router = express.Router();
router.use(protect);
// Team birthdays: day and month only, no year, so nobody's age is exposed.
router.get('/birthdays', async (req, res) => {
  try {
    /* Only birthdays the person has chosen to show, plus their own. */
    const users = await User.find({ membership:'approved', isActive:true, birthdayVisible:true, birthday:{ $nin:['', null] } })
      .select('name department birthday').sort({ name:1 }).limit(300);
    const list = users.map(u=>({
      id:u._id, name:u.name, department:u.department,
      month:Number(String(u.birthday).slice(5,7)), day:Number(String(u.birthday).slice(8,10))
    }));
    // Always include the person asking, even if their own membership is still pending.
    const mine = String(req.user.birthday || '');
    if (mine && !list.some(x=>String(x.id)===String(req.user._id))) {
      list.push({ id:req.user._id, name:req.user.name, department:req.user.department,
        month:Number(mine.slice(5,7)), day:Number(mine.slice(8,10)), you:true });
    }
    /* Today, in Cairo time, so the dashboard line matches the shift times. */
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone:'Africa/Cairo', month:'2-digit', day:'2-digit' })
      .formatToParts(new Date()).map(x=>[x.type,x.value]));
    const today = list.filter(x=>x.month===Number(parts.month) && x.day===Number(parts.day));
    res.json({ success:true, count:list.length, birthdays:list, today, mine:{ birthday: mine, visible: !!req.user.birthdayVisible } });
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
// A person sets their own birthday. Empty string clears it.
router.patch('/me/birthday', async (req, res) => {
  try {
    const raw = String(req.body.birthday || '').trim();
    if (raw) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return res.status(400).json({success:false,message:'Use a date in the form YYYY-MM-DD.'});
      const d = new Date(raw + 'T00:00:00');
      if (isNaN(d.getTime()) || d.getFullYear() < 1900 || d > new Date()) return res.status(400).json({success:false,message:'That date is not valid.'});
    }
    const patch = { birthday: raw };
    if (typeof req.body.visible === 'boolean') patch.birthdayVisible = raw ? req.body.visible : false;
    const user = await User.findByIdAndUpdate(req.user._id, patch, { new:true });
    if (!user) return res.status(404).json({success:false,message:'User not found'});
    res.json({ success:true, birthday: user.birthday || '', visible: !!user.birthdayVisible });
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
/* Wish someone a happy birthday. One per sender per person per day. */
router.post('/birthdays/:id/wish', async (req, res) => {
  try {
    if (String(req.params.id) === String(req.user._id)) return res.status(400).json({success:false,message:'It is your birthday - enjoy it.'});
    const person = await User.findOne({ _id: req.params.id, isActive: true, birthdayVisible: true }).select('name').lean();
    if (!person) return res.status(404).json({success:false,message:'That person is not in the birthday list.'});
    const day = new Date().toISOString().slice(0,10);
    /* two greetings the person can choose between; the rule stays one per
       sender per person per day, whatever the wording */
    const warm = String(req.body && req.body.style || '') === 'warm';
    const text = warm
      ? req.user.name + ' says: happy birthday, and a great year ahead.'
      : req.user.name + ' wished you a happy birthday.';
    const note = await require('../services/notificationService').notify(
      person._id, 'birthday_wish', 'Happy birthday!', text, null, null, 'birthday:' + person._id + ':' + req.user._id + ':' + day);
    if (!note) return res.json({ success:true, already:true, message:'You already wished them today.' });
    res.json({ success:true, wished: person.name });
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

/* How many birthday greetings went out this month. Count only, no names. */
router.get('/birthdays/summary', managerOnly, async (req, res) => {
  try {
    const since = new Date(Date.now() - 40 * 86400000);
    const rows = await Notification.find({ type: 'birthday_wish', createdAt: { $gte: since } }).select('createdAt').lean();
    const cairoMonth = d => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
    const now = cairoMonth(new Date());
    const count = rows.filter(r => { const m = cairoMonth(new Date(r.createdAt)); return m.year === now.year && m.month === now.month; }).length;
    const label = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', month: 'long', year: 'numeric' }).format(new Date());
    res.json({ success: true, month: label, count });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

router.get('/', async (req, res) => {
  try {
    if(req.user.role!=='manager')return res.status(403).json({success:false,message:'Staff directory is restricted to managers.'});
    const filter = {};
    if (req.query.department) filter.department = req.query.department;
    if (req.query.role) filter.role = req.query.role;
    const users = await User.find(filter).sort({name:1}).limit(200);
    res.json({success:true, count:users.length, users});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
router.get('/:id', async (req, res) => {
  try {
    if(req.user.role!=='manager'&&req.params.id!==String(req.user._id))return res.status(403).json({success:false,message:'You can only read your own profile.'});
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({success:false,message:'User not found'});
    res.json({success:true, user});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
router.patch('/:id', managerOnly, async (req, res) => {
  try {
    if(req.params.id===String(req.user._id)&&(req.body.role==='employee'||req.body.isActive===false||req.body.membership&&req.body.membership!=='approved'))return res.status(400).json({success:false,message:'You cannot remove your own manager access.'});
    if(req.body.role==='manager'){const candidate=await User.findById(req.params.id);if(candidate?.membership!=='approved')return res.status(400).json({success:false,message:'Approve membership before granting manager access.'});}
    const allowed = ['name','department','role','isActive','membership'];
    const updates = {};
    allowed.forEach(k => { if (req.body[k]!==undefined) updates[k]=req.body[k]; });
    if(updates.membership==='approved'){updates.approvedBy=req.user._id;updates.approvedAt=new Date();}if(updates.membership&&updates.membership!=='approved')updates.calendarTokenHash=null;
    const user = await User.findByIdAndUpdate(req.params.id, updates, {new:true,runValidators:true});
    if (!user) return res.status(404).json({success:false,message:'User not found'});
    res.json({success:true, user});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

// Manager deletes a stray or test account. Roster names are kept; only the login and its data go.
router.delete('/:id', managerOnly, async (req, res) => {
  try {
    const id = req.params.id;
    if (id === String(req.user._id)) return res.status(400).json({success:false,message:'You cannot delete your own manager account.'});
    const user = await User.findById(id);
    if (!user) return res.status(404).json({success:false,message:'User not found'});
    if (user.role === 'manager' && (await User.countDocuments({role:'manager'})) <= 1) {
      return res.status(400).json({success:false,message:'Keep at least one manager account.'});
    }
    await Person.updateMany({linkedUser: user._id}, {$set:{linkedUser:null,linkedAt:null,linkedBy:null}});
    const offers = await Offer.find({owner: user._id}).select('_id partner');
    for (const o of offers) {
      if (o.partner) await Offer.updateOne({_id:o.partner,status:'Matched'},{$set:{status:'Open',partner:null,confirmations:[]}});
      await Offer.deleteOne({_id:o._id});
    }
    await Shift.deleteMany({user: user._id});
    await Swap.deleteMany({$or:[{requester:user._id},{acceptor:user._id}]});
    await Notification.deleteMany({user: user._id});
    await User.deleteOne({_id: user._id});
    await Audit.create({actor:req.user._id,action:'user_deleted',resource:String(user._id),after:{name:user.name,email:user.email}});
    res.json({success:true, deleted:{id:String(user._id),name:user.name,email:user.email}});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

// Manager can set a new password for a team member (they share it in person).
router.post('/:id/reset-password', managerOnly, async (req, res) => {
  try {
    const pw = String(req.body.password||'');
    if (pw.length < 6) return res.status(400).json({success:false,message:'Password must be at least 6 characters'});
    const user = await User.findById(req.params.id).select('+password');
    if (!user) return res.status(404).json({success:false,message:'User not found'});
    user.password = pw;
    await user.save();
    res.json({success:true, message:'Password updated'});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
module.exports = router;
