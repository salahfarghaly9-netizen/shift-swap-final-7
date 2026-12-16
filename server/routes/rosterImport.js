const express=require('express');
const multer=require('multer');
const ExcelJS=require('exceljs');
const mongoose=require('mongoose');
const User=require('../models/User');
const Shift=require('../models/Shift');
const RosterImport=require('../models/RosterImport');
const Audit=require('../models/ScheduleAudit');
const Mapping=require('../models/OfficerMapping');
const Person=require('../models/RosterPerson');
const Swap=require('../models/SwapRequest');
const {notify,push}=require('../services/notificationService');
const {diff,notifyChanges,summary}=require('../services/scheduleChanges');
const {parse}=require('../services/rosterParser');
const {protect,managerOnly}=require('../middleware/auth');
const router=express.Router();router.use(protect,managerOnly);
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:1}});
function interval(s){const a=new Date(s.date).getTime()+minutes(s.startTime)*60000;let b=new Date(s.date).getTime()+minutes(s.endTime)*60000;if(b<=a)b+=86400000;return [a,b];}
function minutes(t){const [h,m]=t.split(':').map(Number);return h*60+m;}
function overlap(a,b){const [s,e]=interval(a),[x,y]=interval(b);return s<y&&x<e;}
async function validate(rows,session){
 const users=await User.find({email:{$in:[...new Set(rows.map(r=>r.email))]},isActive:true,$or:[{role:'manager'},{membership:'approved'}]}).session(session||null);
 const byEmail=new Map(users.map(u=>[u.email,u]));const errors=[],ready=[],skippedRows=[];let duplicates=0;
 const existing=await Shift.find({user:{$in:users.map(u=>u._id)}}).session(session||null);
 for(const r of rows){const u=byEmail.get(r.email);if(!u){skippedRows.push({row:r.row,officer:r.officer||'',email:r.email,date:r.date,startTime:r.startTime,endTime:r.endTime});continue;}
 const item={...r,user:u._id,department:r.department||u.department};const same=existing.concat(ready).filter(s=>String(s.user)===String(u._id));
 const exact=same.find(s=>new Date(s.date).toISOString().slice(0,10)===r.date&&s.startTime===r.startTime&&s.endTime===r.endTime);
 if(exact){if(exact.type!==item.type||exact.department!==item.department||exact.workMode!==item.workMode)errors.push({row:r.row,message:`Existing shift has different details for ${r.email} on ${r.date}. No overwrite allowed.`});else duplicates++;continue;}
 if(same.some(s=>overlap(s,item))){errors.push({row:r.row,message:`Overlapping shift for ${r.email} on ${r.date}. No overwrite allowed.`});continue;}
 ready.push(item);
 }
 return {rows:ready,errors,duplicates,skippedRows};
}
router.get('/mappings',async(req,res,next)=>{try{res.json({success:true,mappings:await Mapping.find().select('officer email reviewedBy updatedAt').lean()});}catch(e){next(e);}});
router.delete('/mappings/:id',async(req,res,next)=>{try{await Mapping.deleteOne({_id:req.params.id});res.json({success:true});}catch(e){next(e);}});
router.get('/audit',async(req,res,next)=>{try{res.json({success:true,events:await Audit.find().populate('actor','name').sort({createdAt:-1}).limit(100).lean()});}catch(e){next(e);}});
router.get('/history',async(req,res,next)=>{try{const batches=await RosterImport.find({committedAt:{$ne:null}}).select('manager sheet committedAt undoneAt undoneBy snapshot existingTeamWeek teamSnapshot').populate('manager','name').populate('undoneBy','name').sort({committedAt:-1}).limit(50).lean();res.json({success:true,batches:batches.map(({teamSnapshot,...batch})=>({...batch,teamEntryCount:(teamSnapshot||[]).reduce((n,g)=>n+g.entries.length,0)}))});}catch(e){next(e);}});
router.get('/template',async(req,res,next)=>{try{
 const wb=new ExcelJS.Workbook();const a=wb.addWorksheet('Shifts');a.addRow(['Email','Date','Start','End','Type','Department']);a.addRow(['employee@example.com','2026-12-01','08:00','16:00','Morning','Example team']);
 const b=wb.addWorksheet('Roster');b.addRow(['Email','Name','2026-12-01','2026-12-02','2026-12-03']);b.addRow(['employee@example.com','Example employee','08:00-16:00','OFF','16:00-00:00']);
 const c=wb.addWorksheet('Instructions');[['Use ONE schedule sheet per upload. Choose Shifts OR Roster.'],['Replace sample emails with the exact emails of registered team accounts.'],['Dates: YYYY-MM-DD or real Excel date cells. Times: 24-hour HH:mm.'],['Roster cells: HH:mm-HH:mm, OFF, leave, or a code mapped in the import screen.'],['Blank roster cells and OFF are skipped; existing shifts are never deleted or overwritten.'],['Preview first. Errors block the entire import. Matching existing shifts are skipped.'],['Night shifts belong to their START date and end on the next day.'],['This example contains fictional data only.']].forEach(r=>c.addRow(r));
 wb.worksheets.forEach(s=>{s.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};s.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF0F766E'}};s.columns.forEach(x=>x.width=s===c?105:25);});
 res.set('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');res.set('Content-Disposition','attachment; filename="team-roster-template.xlsx"');res.send(Buffer.from(await wb.xlsx.writeBuffer()));
 }catch(e){next(e);}});
function weekEnd(start){const d=new Date(start+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+6);return d.toISOString().slice(0,10);}
function rosterName(raw){return String(raw).trim().toLowerCase().replace(/\s+/g,' ');}
async function checkExistingTeamWeek(people,start,session){
 if(!people.length)throw Error('No roster rows found.');
 const end=weekEnd(start), used=new Set(), checked=[];
 for(const person of people){
  if(!person.hrCode||used.has(person.hrCode))throw Error('Each roster row needs a unique existing HR code.');
  used.add(person.hrCode);
  const existing=await Person.findOne({hrCode:person.hrCode}).session(session||null);
  if(!existing||existing.linkedUser||rosterName(existing.name)!==rosterName(person.name))throw Error('Roster identity changed, is linked, or does not match. Review the file.');
  if(existing.entries.some(e=>e.date>=start&&e.date<=end))throw Error('A selected person already has entries this week. No overwrite performed.');
  const entries=person.entries||[];
  if(!entries.length)throw Error('A selected roster row has no entries.');
  if(entries.some(e=>e.date<start||e.date>end))throw Error('Entries must all be within the selected week.');
  const keys=new Set(entries.map(e=>[e.date,e.startTime,e.endTime,e.type].join('|')));
  if(keys.size!==entries.length)throw Error('Duplicate entries in the workbook.');
  checked.push({existing,entries});
 }
 return checked;
}
function rosterEntryKey(e){return JSON.stringify([e.date,e.startTime,e.endTime,e.type,e.workMode]);}
router.post('/preview',upload.single('file'),async(req,res)=>{try{
 if(!req.file||!req.file.originalname.toLowerCase().endsWith('.xlsx'))return res.status(400).json({success:false,message:'Upload an .xlsx file, up to 2 MB. Save older .xls files as .xlsx first.'});
 let mappings={},people={};try{mappings=JSON.parse(req.body.mappings||'{}');people=JSON.parse(req.body.people||'{}');}catch{throw new Error('Invalid code mapping.');}
 const existingTeamWeek=String(req.body.existingTeamWeek||'').trim();
 if(existingTeamWeek){
  const day=new Date(existingTeamWeek+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(existingTeamWeek)||!Number.isFinite(+day)||day.toISOString().slice(0,10)!==existingTeamWeek||day.getUTCDay()!==0)throw Error('Enter the Sunday start of the week.');
  if(Object.keys(people).length||Object.keys(mappings).length||req.body.skipUnknown==='1')throw Error('Team-only mode does not accept account mappings, code overrides, or skipped unknown codes.');
 }else{
  const saved=await Mapping.find().lean();people={...Object.fromEntries(saved.map(x=>[x.officer,x.email])),...people};
 }
 const p=await parse(req.file.buffer,req.body.sheet,mappings,people,req.body.workMode||'Auto',{skipUnknown:!existingTeamWeek&&(req.body.skipUnknown==='1'||req.body.skipUnknown===true),explicitOff:!!existingTeamWeek});const v=await validate(p.rows);const errors=p.errors.concat(v.errors);
 if(existingTeamWeek){
  if(p.format!=='roster'||p.rows.length)throw Error('Use an Officer and HR Code roster without email addresses.');
  if(!errors.length)await checkExistingTeamWeek(p.rosterPeople,existingTeamWeek);
 }
 const warnings=(p.warnings||[]).slice();
 if(v.skippedRows&&v.skippedRows.length)warnings.unshift(`${v.skippedRows.length} row(s) were skipped because no approved account uses that email. Fix the email or register the person, then import those rows again: `+v.skippedRows.slice(0,12).map(r=>`row ${r.row} ${r.officer||''} <${r.email}>`).join(', ')+(v.skippedRows.length>12?' …':''));
 if(!existingTeamWeek&&p.unmatched.length)warnings.unshift(`${p.unmatched.length} officer(s) in this file have no linked account and will be skipped: ${p.unmatched.slice(0,10).join(', ')}${p.unmatched.length>10?', …':''}. Match the names you want to import below.`);
 if(!p.rows.length&&!errors.length&&!(p.rosterPeople&&p.rosterPeople.length))errors.push({row:1,message:'No working shifts found.'});
 const doc=await RosterImport.create({manager:req.user._id,sheet:p.sheet,existingTeamWeek:existingTeamWeek||undefined,rows:p.rows.map((r,i)=>({...r,sourceIndex:i})),people,errors,duplicates:v.duplicates,off:p.off,rosterPeople:p.rosterPeople||[]});
 res.json({success:true,importId:doc._id,existingTeamWeek,people:p.people,unmatched:p.unmatched,sheets:p.sheets,sheet:p.sheet,format:p.format,headerRow:p.headerRow,ready:v.rows.length,identities:(p.rosterPeople||[]).length,entries:(p.rosterPeople||[]).reduce((n2,x)=>n2+(x.entries||[]).length,0),duplicates:v.duplicates,off:p.off,skipped:p.skipped||0,errors,warnings,skippedRows:v.skippedRows||[],codes:p.codes||[],preview:v.rows.map(r=>({...r,sourceIndex:p.rows.findIndex(x=>x.row===r.row&&x.date===r.date&&x.startTime===r.startTime&&x.email===r.email) ,user:undefined}))});
 }catch(e){res.status(400).json({success:false,message:e.message});}});
router.post('/:id/commit',async(req,res)=>{
 const session=await mongoose.startSession();let count=0,duplicates=0,identities=0,identityEntries=0;const notices=[];
 try{await session.withTransaction(async()=>{
 const doc=await RosterImport.findOne({_id:req.params.id,manager:req.user._id}).session(session);
 if(!doc)throw new Error('Preview expired or not found. Upload again.');
 if(doc.committedAt)throw new Error('This preview was already imported.');
 if(doc.errors.length)throw new Error('Fix all preview errors before importing.');
 if(doc.existingTeamWeek){
  identities=0; identityEntries=0;
  if(doc.rows.length)throw Error('Team-only mode cannot import account shifts.');
  const checked=await checkExistingTeamWeek(doc.rosterPeople,doc.existingTeamWeek,session);
  const snapshots=[];
  for(const {existing,entries} of checked){
   if(!entries.length)continue;
   const before=(existing.entries||[]).map(e=>({date:e.date,startTime:e.startTime,endTime:e.endTime,type:e.type}));
   const added=entries.map(entry=>existing.entries.create(entry));
   existing.entries.push(...added);
   await existing.save({session});
   snapshots.push({person:existing._id,entries:added.map(e=>({id:e._id,key:rosterEntryKey(e)}))});
   identityEntries+=added.length;identities++;
   /* Only a person whose own schedule actually changed hears about it, and only
      when the roster is what they see (no separate shift records of their own). */
   if(existing.linkedUser&&!await Shift.exists({user:existing.linkedUser}).session(session)){
    const after=before.concat(entries.map(e=>({date:e.date,startTime:e.startTime,endTime:e.endTime,type:e.type})));
    const changes=diff(before,after);
    if(changes.length){await notifyChanges(existing.linkedUser,changes,{session,key:'publish:'+doc._id+':'+existing.linkedUser});notices.push({user:String(existing.linkedUser),changes});}
   }
  }
  doc.teamSnapshot=snapshots;
  doc.expiresAt=null;doc.committedAt=new Date();await doc.save({session});
  await Audit.create([{actor:req.user._id,action:'team_week_published',resource:String(doc._id),after:{identities,identityEntries,week:doc.existingTeamWeek}}],{session});
  return;
 }
 const overrides=req.body.modes||{};doc.rows.forEach((r,i)=>{if(overrides[i]&&['Office','Home','Unspecified'].includes(overrides[i]))r.workMode=overrides[i];});
 const v=await validate(doc.rows,session);if(v.errors.length)throw new Error('Schedule changed or conflicts found. Upload again for a fresh preview.');
 let inserted=[];if(v.rows.length)inserted=await Shift.insertMany(v.rows.map(r=>({user:r.user,date:r.date,startTime:r.startTime,endTime:r.endTime,type:r.type,leaveKind:r.leaveKind||'',workMode:r.workMode,department:r.department,importBatch:doc._id,notes:'Imported from Excel'})),{session});
 doc.snapshot=inserted.map(s=>({_id:s._id,user:s.user,date:s.date,startTime:s.startTime,endTime:s.endTime,type:s.type,department:s.department,workMode:s.workMode,status:s.status,updatedAt:s.updatedAt}));
 for(const [officer,email] of Object.entries(doc.people||{})){if(!officer.trim()||!email)continue;const exists=await User.exists({email,isActive:true,$or:[{role:'manager'},{membership:'approved'}]}).session(session);if(exists)await Mapping.updateOne({officer},{$set:{email,reviewedBy:req.user._id}},{upsert:true,session});}
 const addedByUser=new Map();
 for(const sh of inserted){const uid=String(sh.user);if(!addedByUser.has(uid))addedByUser.set(uid,[]);addedByUser.get(uid).push({date:new Date(sh.date).toISOString().slice(0,10),startTime:sh.startTime,endTime:sh.endTime,type:sh.type});}
 for(const [uid,rows] of addedByUser){const changes=diff([],rows);if(changes.length){await notifyChanges(uid,changes,{session,key:'publish:'+doc._id+':'+uid});notices.push({user:uid,changes});}}
 await Audit.create([{actor:req.user._id,action:'roster_published',resource:String(doc._id),after:doc.snapshot}],{session});
 for(const rp of (doc.rosterPeople||[])){
  const hr=String(rp.hrCode||'').trim(),nm=String(rp.name||'').trim();
  if(!hr||!nm)continue;
  const existing=await Person.findOne({hrCode:hr}).session(session);
  const fresh=(rp.entries||[]).filter(e=>e&&e.date&&e.startTime&&e.endTime);
  if(!existing){await Person.create([{hrCode:hr,name:nm,entries:fresh,source:'Excel import'}],{session});identities++;identityEntries+=fresh.length;continue;}
  const have=new Set((existing.entries||[]).map(e=>[e.date,e.startTime,e.endTime,e.type].join('|')));
  const add=fresh.filter(e=>!have.has([e.date,e.startTime,e.endTime,e.type].join('|')));
  if(add.length){existing.entries.push(...add);await existing.save({session});identityEntries+=add.length;identities++;}
 }
 count=v.rows.length;duplicates=v.duplicates;doc.expiresAt=null;doc.committedAt=new Date();await doc.save({session});
 });for(const n of notices)push(n.user,'Your schedule changed',summary(n.changes));res.json({success:true,created:count,duplicates,identities,identityEntries,changed:notices.length,changedDays:notices.reduce((n,x)=>n+x.changes.length,0)});}
 catch(e){res.status(409).json({success:false,message:e.message});}finally{await session.endSession();}
});
router.post('/:id/undo',async(req,res)=>{
 const session=await mongoose.startSession();let removed=0;
 try{await session.withTransaction(async()=>{
 const doc=await RosterImport.findById(req.params.id).session(session);
 if(!doc?.committedAt||doc.undoneAt)throw new Error('Batch not found or already undone.');
 if(doc.existingTeamWeek){
  removed=0;
  for(const group of doc.teamSnapshot||[]){
   const person=await Person.findById(group.person).session(session);
   if(!person||person.linkedUser)throw Error('Roster identity was removed or linked; no entries removed.');
   for(const item of group.entries){
    const entry=person.entries.id(item.id);
    if(!entry||rosterEntryKey(entry)!==item.key)throw Error('An imported entry was changed; no entries removed.');
    entry.deleteOne();removed++;
   }
   await person.save({session});
  }
  doc.undoneAt=new Date();doc.undoneBy=req.user._id;await doc.save({session});
  await Audit.create([{actor:req.user._id,action:'team_week_undone',resource:String(doc._id),before:{removed,week:doc.existingTeamWeek}}],{session});
  return;
 }
 const shifts=await Shift.find({importBatch:doc._id}).session(session);
 if(shifts.length!==doc.snapshot.length)throw new Error('Some shifts were removed or changed. Undo is blocked; review individually.');
 for(const snap of doc.snapshot){const s=shifts.find(x=>String(x._id)===String(snap._id));if(!s||new Date(s.updatedAt).getTime()!==new Date(snap.updatedAt).getTime()||String(s.user)!==String(snap.user))throw new Error('A shift changed after import. Undo is blocked to protect later changes.');}
 if(await Swap.exists({$or:[{requesterShift:{$in:shifts.map(s=>s._id)}},{acceptorShift:{$in:shifts.map(s=>s._id)}}]}).session(session))throw new Error('This batch has swap activity. Undo is blocked to protect that history.');
 if(await require('../models/MarketOffer').exists({shift:{$in:shifts.map(s=>s._id)}}).session(session))throw new Error('This batch has market activity. Review individually.');
 if(shifts.some(s=>require('../services/notificationService').cairoStart(s)<=new Date()))throw new Error('A shift in this batch has started or passed. Undo is blocked.');
 await Audit.create([{actor:req.user._id,action:'roster_undone',resource:String(doc._id),before:doc.snapshot}],{session});
 await Shift.deleteMany({importBatch:doc._id}).session(session);removed=shifts.length;doc.undoneAt=new Date();doc.undoneBy=req.user._id;await doc.save({session});
 for(const uid of [...new Set(shifts.map(s=>String(s.user)))])await notify(uid,'schedule_undone','Schedule import undone','The manager undid a schedule import. Review your current schedule.',null,session);
 });res.json({success:true,removed});}catch(e){res.status(409).json({success:false,message:e.message});}finally{await session.endSession();}
});
module.exports=router;
module.exports.overlap=overlap;
