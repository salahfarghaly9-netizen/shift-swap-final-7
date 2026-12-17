const express = require('express');
const { body, validationResult } = require('express-validator');
const Audit=require('../models/ScheduleAudit');
const Shift = require('../models/Shift');
const { protect, managerOnly } = require('../middleware/auth');
const { diff, notifyChanges } = require('../services/scheduleChanges');
const router = express.Router();
router.use(protect);

router.get('/my', async (req, res) => {
  try {
    const requested=req.query.week;
    if(requested && (!/^\d{4}-\d{2}-\d{2}$/.test(requested)||isNaN(new Date(requested))))return res.status(400).json({success:false,message:'Invalid week date'});
    const now = requested?new Date(requested+'T00:00:00Z'):new Date();
    const mon = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
    mon.setUTCDate(mon.getUTCDate()-mon.getUTCDay());
    const sun = new Date(mon);sun.setUTCDate(mon.getUTCDate()+7);sun.setUTCMilliseconds(-1);
    const shifts = await Shift.find({user:req.user._id,date:{$gte:mon,$lte:sun}}).sort({date:1,startTime:1});
    res.json({success:true, shifts, weekStart:mon, weekEnd:sun});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

router.get('/', async (req, res) => {
  try {
    const filter = {};
    if(req.user.role!=='manager'){if(req.query.userId&&req.query.userId!==String(req.user._id))return res.status(403).json({success:false,message:'You can only read your own schedule.'});filter.user=req.user._id;}else if(req.query.userId)filter.user=req.query.userId;
    if (req.query.status) filter.status=req.query.status;
    if (req.query.department) filter.department=req.query.department;
    if (req.query.from||req.query.to) {
      filter.date={};
      if(req.query.from) filter.date.$gte=new Date(req.query.from);
      if(req.query.to) filter.date.$lte=new Date(req.query.to);
    }
    const shifts = await Shift.find(filter).populate('user','name department').sort({date:1,startTime:1});
    res.json({success:true, count:shifts.length, shifts});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

router.post('/', managerOnly, [
  body('userId').notEmpty(), body('date').isISO8601(),
  body('startTime').matches(/^\d{2}:00$/).withMessage('Start time must be on the whole hour - no half hours.'),
  body('endTime').matches(/^\d{2}:00$/).withMessage('End time must be on the whole hour - no half hours.'),
  body('department').notEmpty(), body('type').isIn(['Morning','Afternoon','Night','Half']),
], async (req, res) => {
  const errs = validationResult(req);
  if (!errs.isEmpty()) return res.status(400).json({success:false,errors:errs.array()});
  try {
    const shift = await Shift.create({
      user:req.body.userId, date:new Date(req.body.date),
      startTime:req.body.startTime, endTime:req.body.endTime,
      department:req.body.department, type:req.body.type,
      status:req.body.status||'Confirmed', notes:req.body.notes
    });
    await Audit.create({actor:req.user._id,action:'shift_created',resource:String(shift._id),after:shift.toObject()});
    res.status(201).json({success:true, shift});
  } catch(err) {
    if (err.code===11000) return res.status(409).json({success:false,message:'Shift already exists at this time'});
    res.status(500).json({success:false,message:err.message});
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const shift = await Shift.findById(req.params.id);
    if (!shift) return res.status(404).json({success:false,message:'Shift not found'});
    const isOwner = shift.user.toString()===req.user._id.toString();
    if (!isOwner&&req.user.role!=='manager') return res.status(403).json({success:false,message:'Not authorised'});
    const before=shift.toObject();
    /* Shift times are whole hours only: reject half hours on edit too. */
    for (const k of ['startTime','endTime']) {
      if (req.body[k]!==undefined && !/^\d{2}:00$/.test(String(req.body[k])))
        return res.status(400).json({success:false,message:'Times must be on the whole hour - no half hours.'});
    }
    const allowed = req.user.role==='manager' ? ['status','startTime','endTime','date','department','type','notes'] : ['notes'];
    allowed.forEach(k => { if(req.body[k]!==undefined) shift[k]=req.body[k]; });
    await shift.save();
    await Audit.create({actor:req.user._id,action:'shift_updated',resource:String(shift._id),before,after:shift.toObject()});
    /* A manager moving or retiming someone else's shift is a schedule change:
       tell that person the day and the old and new time. Nobody else hears. */
    if(req.user.role==='manager'&&String(shift.user)!==String(req.user._id)){
      const oldSlot={date:new Date(before.date).toISOString().slice(0,10),startTime:before.startTime,endTime:before.endTime,type:before.type};
      const newSlot={date:new Date(shift.date).toISOString().slice(0,10),startTime:shift.startTime,endTime:shift.endTime,type:shift.type};
      const changes=diff([oldSlot],[newSlot]);
      if(changes.length)await notifyChanges(shift.user,changes);
    }
    res.json({success:true, shift});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

router.delete('/:id', managerOnly, async (req, res) => {
  try {
    const shift = await Shift.findByIdAndDelete(req.params.id);
    if (!shift) return res.status(404).json({success:false,message:'Shift not found'});
    await Audit.create({actor:req.user._id,action:'shift_deleted',resource:String(shift._id),before:shift.toObject()});
    if(String(shift.user)!==String(req.user._id)){
      const gone={date:new Date(shift.date).toISOString().slice(0,10),startTime:shift.startTime,endTime:shift.endTime,type:shift.type};
      const changes=diff([gone],[]);
      if(changes.length)await notifyChanges(shift.user,changes);
    }
    res.json({success:true,message:'Shift deleted'});
  } catch(err) { res.status(500).json({success:false,message:err.message}); }
});

module.exports = router;
