const express = require('express');
const Notification = require('../models/Notification');
const { protect, managerOnly } = require('../middleware/auth');
const mailer = require('../services/mailer');
const Audit = require('../models/ScheduleAudit');
const router = express.Router();
router.use(protect);
router.get('/settings',async(req,res)=>res.json({success:true,reminderMinutes:req.user.reminderMinutes||0,emailNotifications:req.user.emailNotifications!==false,pushEnabled:(await require('../models/User').findById(req.user._id).select('+pushSubscriptions')).pushSubscriptions.length>0,timezone:'Africa/Cairo'}));
router.put('/settings',async(req,res)=>{
 const update={};
 if(req.body.reminderMinutes!==undefined){if(![0,15,30,60,120].includes(req.body.reminderMinutes))return res.status(400).json({success:false,message:'Choose a valid reminder time'});update.reminderMinutes=req.body.reminderMinutes;}
 if(req.body.emailNotifications!==undefined){if(typeof req.body.emailNotifications!=='boolean')return res.status(400).json({success:false,message:'Choose on or off for email notifications'});update.emailNotifications=req.body.emailNotifications;}
 if(!Object.keys(update).length)return res.status(400).json({success:false,message:'Nothing to update'});
 await require('../models/User').updateOne({_id:req.user._id},update);res.json({success:true});
});
router.get('/email-settings',managerOnly,async(req,res)=>{const cfg=await mailer.getSmtp(true);res.json({success:true,settings:cfg?{enabled:!!cfg.enabled,host:cfg.host||'',port:cfg.port||465,user:cfg.user||'',from:cfg.from||'',hasPassword:!!cfg.passEnc}:null});});
/* Remove the stored SMTP block entirely. The app sends through the HTTPS relay,
   so nothing here needs to keep a mail login or a mail password at rest. */
router.delete('/email-settings',managerOnly,async(req,res)=>{
  try{
    const Setting=require('../models/AppSetting');
    const before=await mailer.getSmtp(true);
    await Setting.deleteOne({key:'smtp'});
    await mailer.getSmtp(true); /* drop it from the cache too */
    await Audit.create({actor:req.user._id,action:'smtp_settings_removed',resource:'smtp',after:{hadHost:!!(before&&before.host),hadPassword:!!(before&&before.passEnc)}});
    res.json({success:true,removed:!!before});
  }catch(e){res.status(400).json({success:false,message:e.message});}
});
router.put('/email-settings',managerOnly,async(req,res)=>{
 try{
  const b=req.body||{};
  if(b.host!==undefined&&!/^[a-z0-9.-]+(\.[a-z]{2,})+$/i.test(String(b.host).trim()))return res.status(400).json({success:false,message:'Enter a valid SMTP host, such as smtp.gmail.com'});
  const current=(await mailer.getSmtp(true))||{};
  const cfg={enabled:!!b.enabled,host:String(b.host??current.host??'').trim(),port:+(b.port??current.port??465),user:String(b.user??current.user??'').trim(),from:String(b.from??current.from??'').trim(),passEnc:current.passEnc||null};
  if(!(cfg.port>0&&cfg.port<65536))return res.status(400).json({success:false,message:'Enter a valid port, 465 or 587'});
  if(cfg.enabled&&(!cfg.host||!cfg.user))return res.status(400).json({success:false,message:'Host and username are required to enable email'});
  if(typeof b.password==='string'&&b.password){if(b.password.replace(/\s/g,'').length<8)return res.status(400).json({success:false,message:'Password looks too short'});cfg.passEnc=mailer.encrypt(b.password.replace(/\s/g,''));}
  if(cfg.enabled&&!cfg.passEnc)return res.status(400).json({success:false,message:'Save the SMTP password before enabling email'});
  const saved=await mailer.saveSmtp(cfg);
  await Audit.create({actor:req.user._id,action:'smtp_settings_updated',resource:'smtp',after:{enabled:saved.enabled,host:saved.host,port:saved.port,user:saved.user,from:saved.from}});
  res.json({success:true});
 }catch(e){res.status(400).json({success:false,message:e.message});}
});
router.post('/email-settings/test',managerOnly,async(req,res)=>{
 try{const ok=await mailer.sendMail(req.user.email,'Shift Swap: test email','This is a test email from the shift swap system. Email notifications are working.');res.json({success:ok,message:ok?'Test email sent to '+req.user.email:'Email is not configured or disabled'});}catch(e){res.status(400).json({success:false,message:'Test failed: '+e.message});}
});
router.get('/push-key',async(req,res,next)=>{try{res.json({success:true,publicKey:(await require('../services/notificationService').pushKeys()).publicKey});}catch(e){next(e);}});
router.post('/push',async(req,res)=>{try{const sub=req.body.subscription;const url=new URL(sub?.endpoint);if(url.protocol!=='https:'||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','wns.windows.com'].some(d=>url.hostname===d||url.hostname.endsWith('.'+d))||!sub.keys?.p256dh||!sub.keys?.auth)throw new Error('Unsupported push subscription');const U=require('../models/User');await U.updateOne({_id:req.user._id},{$pull:{pushSubscriptions:{endpoint:sub.endpoint}}});await U.updateOne({_id:req.user._id},{$push:{pushSubscriptions:{$each:[sub],$slice:-5}}});res.json({success:true});}catch(e){res.status(400).json({success:false,message:e.message});}});
router.delete('/push',async(req,res)=>{await require('../models/User').updateOne({_id:req.user._id},{$pull:{pushSubscriptions:{endpoint:req.body.endpoint}}});res.json({success:true});});

router.get('/', async (req, res) => {
  try {
    const filter = {user:req.user._id};
    if (req.query.unread==='true') filter.isRead=false;
    const [notifications,unreadCount] = await Promise.all([
      Notification.find(filter).sort({createdAt:-1}).limit(50),
      Notification.countDocuments({user:req.user._id,isRead:false})
    ]);
    res.json({success:true, notifications, unreadCount});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
router.patch('/read-all', async (req, res) => {
  try {
    await Notification.updateMany({user:req.user._id,isRead:false},{isRead:true});
    res.json({success:true, message:'All marked as read'});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
router.patch('/:id/read', async (req, res) => {
  try {
    await Notification.findOneAndUpdate({_id:req.params.id,user:req.user._id},{isRead:true});
    res.json({success:true});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});
module.exports = router;
