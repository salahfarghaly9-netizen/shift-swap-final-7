const assert=require('node:assert/strict');
const crypto=require('crypto');const ExcelJS=require('exceljs');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');const request=require('supertest');const jwt=require('jsonwebtoken');
(async()=>{
 const db=await MongoMemoryReplSet.create({replSet:{count:1}});
 process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.NODE_ENV='test';
 const app=require('../server/index');await mongoose.connection.asPromise();
 const User=require('../server/models/User'),Shift=require('../server/models/Shift'),Offer=require('../server/models/MarketOffer'),
   Swap=require('../server/models/SwapRequest'),Notification=require('../server/models/Notification'),Balance=require('../server/models/HourBalance'),
   lifecycle=require('../server/routes/extras');
 const users=await User.create(['Manager Example','Officer Alpha','Officer Beta'].map((name,i)=>({name,email:['manager','alpha','beta'][i]+'@example.com',password:crypto.randomBytes(24).toString('hex'),department:'Example team',membership:'approved',role:i?'employee':'manager'})));
 const tokens=users.map(u=>jwt.sign({id:u._id},process.env.JWT_SECRET));const auth=i=>({Authorization:'Bearer '+tokens[i]});

 const pad=n=>String(n).padStart(2,'0');
 function cairoParts(ms){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return {date:p.year+'-'+p.month+'-'+p.day,hour:+p.hour,minute:+p.minute};}

 // ── who is on shift right now
 const nowP=cairoParts(Date.now());
 const startH=nowP.hour===0?0:nowP.hour-1, endH=Math.min(23,nowP.hour+1);
 await Shift.create({user:users[1]._id,date:new Date(nowP.date+'T00:00:00Z'),startTime:pad(startH)+':00',endTime:pad(endH)+':59',type:'Morning',department:'Example team',workMode:'Office'});
 await Shift.create({user:users[2]._id,date:new Date(nowP.date+'T00:00:00Z'),startTime:pad(startH)+':00',endTime:pad(endH)+':59',type:'AnnualLeave',department:'Example team'});
 let r=await request(app).get('/api/extras/on-now').set(auth(1));
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.count,1,'leave must not count as being on shift');
 assert.equal(r.body.on[0].name,'Officer Alpha');
 assert.equal(r.body.on[0].workMode,'Office');
 assert.ok(r.body.on[0].until);

 // ── exports
 r=await request(app).get('/api/extras/export/week').set(auth(1));
 assert.equal(r.status,200);
 assert.match(r.headers['content-type'],/spreadsheetml/);
 assert.ok(+r.headers['content-length']>2000);
 assert.equal((await request(app).get('/api/extras/export/data').set(auth(1))).status,403);
 r=await request(app).get('/api/extras/export/data').set(auth(0));
 assert.equal(r.status,200);
 assert.match(r.headers['content-type'],/spreadsheetml/);
 assert.equal((await request(app).get('/api/extras/export/week?week=bad').set(auth(1))).status,400);

 // ── the week export an employee can download holds only their own rows and no private fields
 const bin=(req)=>req.buffer(true).parse((res,cb)=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>cb(null,Buffer.concat(chunks)));});
 r=await bin(request(app).get('/api/extras/export/week').set(auth(1)));
 const book=new ExcelJS.Workbook(); await book.xlsx.load(r.body);
 const sheet=book.worksheets[0];
 const header=sheet.getRow(1).values.filter(Boolean);
 assert.ok(!header.some(h=>/email|password|token/i.test(String(h))),'export must not carry private fields: '+header.join(','));
 const names=[...new Set(sheet.getColumn(1).values.slice(2).filter(v=>v&&v!=='Total'))];
 assert.equal(names.length,1,'an employee export must hold only their own rows, got: '+JSON.stringify(names));
 assert.equal(names[0],'Officer Alpha','employee export rows: '+JSON.stringify(names));

 // ── leave: AN and EM are kept apart, and an unrecorded code is never guessed
 const year=new Date().getUTCFullYear();
 const nightDate=new Date(Date.UTC(year,5,6)); // a fixed date in the year under test
 await Shift.create({user:users[1]._id,date:nightDate,startTime:'00:00',endTime:'08:00',type:'Night',department:'Example team'});
 await Shift.create({user:users[1]._id,date:new Date(Date.UTC(year,5,9)),startTime:'00:00',endTime:'00:00',type:'AnnualLeave',leaveKind:'Annual',department:'Example team'});
 await Shift.create({user:users[1]._id,date:new Date(Date.UTC(year,5,10)),startTime:'00:00',endTime:'00:00',type:'AnnualLeave',leaveKind:'Casual',department:'Example team'});
 await Shift.create({user:users[2]._id,date:new Date(Date.UTC(year,5,11)),startTime:'00:00',endTime:'00:00',type:'AnnualLeave',department:'Example team'});
 await Balance.create({user:users[1]._id,balance:4,totalEarned:12,totalSpent:8});
 r=await request(app).get('/api/extras/report/summary?year='+year).set(auth(0));
 assert.equal(r.status,200,JSON.stringify(r.body));
 const alpha=r.body.rows.find(x=>x.name==='Officer Alpha');
 const beta=r.body.rows.find(x=>x.name==='Officer Beta');
 // The shift created for "on now" counts as a night shift when the hour is late,
 // so the expected number depends on the hour this test runs at.
 const expectedNights=1+((startH>=20||startH<6)?1:0);
 assert.equal(alpha.nights,expectedNights,'every night shift must be counted');
 assert.equal(alpha.annualLeave,1,'only the AN day counts as annual leave');
 assert.equal(alpha.casualLeave,1,'the EM day is reported separately');
 assert.equal(alpha.leaveRemaining,20,'21 minus one AN day');
 assert.equal(beta.annualLeave,0,'a day with no recorded code is not annual leave');
 assert.equal(beta.unclassifiedLeave,2,'both unrecorded leave days are reported, not guessed');
 assert.equal(beta.leaveRemaining,21,'an unrecorded day must not move the balance');
 assert.match(r.body.leaveNote,/EM/);
 assert.equal(alpha.hoursGiven,12);
 assert.equal(alpha.hoursTaken,8);
 assert.equal(alpha.balance,4);
 assert.equal(alpha.entitlement,21);
 assert.equal((await request(app).get('/api/extras/report/summary').set(auth(1))).status,403);
 assert.equal((await request(app).put('/api/extras/report/leave-entitlement').set(auth(0)).send({days:30})).status,200);
 r=await request(app).get('/api/extras/report/summary?year='+year).set(auth(0));
 assert.equal(r.body.rows.find(x=>x.name==='Officer Alpha').leaveRemaining,29);
 assert.equal(r.body.rows.find(x=>x.name==='Officer Beta').leaveRemaining,30);
 assert.equal((await request(app).put('/api/extras/report/leave-entitlement').set(auth(0)).send({days:400})).status,400);

 // ── the importer records which code a leave day came from
 const {parse}=require('../server/services/rosterParser');
 const leaveBook=new ExcelJS.Workbook();const lw=leaveBook.addWorksheet('Roster');
 lw.addRow(['Officer','01-06-2027','02-06-2027','03-06-2027']);
 lw.addRow(['','Sunday','Monday','Tuesday']);
 lw.addRow(['Example A','AN','EM','9:00-17:00']);
 const parsedLeave=await parse(Buffer.from(await leaveBook.xlsx.writeBuffer()),'Roster',{}, {'Example A':'alpha@example.com'});
 const an=parsedLeave.rows.find(x=>x.date==='2027-06-01'), em=parsedLeave.rows.find(x=>x.date==='2027-06-02');
 assert.equal(an.type,'AnnualLeave');assert.equal(an.leaveKind,'Annual');
 assert.equal(em.type,'AnnualLeave');assert.equal(em.leaveKind,'Casual','EM must be recorded as casual, not annual');

 // ── the two new alerts stay in-app until rollout
 const mailerMod=require('../server/services/mailer');const origMail=mailerMod.mailNotification;let mailed=0;
 mailerMod.mailNotification=async()=>{mailed++;};
 const soon1=cairoParts(Date.now()+3*3600000);
 const s1=await Shift.create({user:users[1]._id,date:new Date(soon1.date+'T00:00:00Z'),startTime:pad(soon1.hour)+':00',endTime:pad(Math.min(23,soon1.hour+2))+':00',type:'Morning',department:'Example team'});
 await Swap.create({requester:users[1]._id,requesterShift:s1._id,urgency:'Urgent',status:'Open'});
 await Notification.deleteMany({});
 await lifecycle.escalateUrgent();
 assert.equal(await Notification.countDocuments({type:'urgent_uncovered'}),1,'the alert still appears in the app');
 assert.equal(mailed,0,'no email may leave the server before rollout approval');
 await lifecycle.escalateUrgent();
 assert.equal(await Notification.countDocuments({type:'urgent_uncovered'}),1,'the same alert must not repeat');
 await require('../server/models/AppSetting').updateOne({key:'extrasExternalAlerts'},{$set:{value:{on:true}}},{upsert:true});
 const soon2=cairoParts(Date.now()+4*3600000);
 const s2=await Shift.create({user:users[2]._id,date:new Date(soon2.date+'T00:00:00Z'),startTime:pad(soon2.hour)+':00',endTime:pad(Math.min(23,soon2.hour+2))+':00',type:'Morning',department:'Example team'});
 await Swap.create({requester:users[2]._id,requesterShift:s2._id,urgency:'Urgent',status:'Open'});
 await lifecycle.escalateUrgent();
 assert.ok(mailed>0,'with the rollout switch on, the alert is also emailed');
 await require('../server/models/AppSetting').updateOne({key:'extrasExternalAlerts'},{$set:{value:{on:false}}},{upsert:true});
 mailerMod.mailNotification=origMail;

 // ── offers close when the shift has started
 const started=await Offer.create({owner:users[1]._id,shift:new mongoose.Types.ObjectId(),department:'Example team',start:Date.now()-60000,end:Date.now()+3600000,wantStart:Date.now()+86400000,wantEnd:Date.now()+90000000,status:'Open'});
 const future=await Offer.create({owner:users[2]._id,shift:new mongoose.Types.ObjectId(),department:'Example team',start:Date.now()+86400000,end:Date.now()+90000000,wantStart:Date.now()+172800000,wantEnd:Date.now()+176400000,status:'Open'});
 const approvedOffer=await Offer.create({owner:users[2]._id,shift:new mongoose.Types.ObjectId(),department:'Example team',start:Date.now()-120000,end:Date.now()+1800000,wantStart:Date.now()+86400000,wantEnd:Date.now()+90000000,status:'Approved'});
 const closed=await lifecycle.expireOffers();
 assert.equal(closed,1);
 assert.equal((await Offer.findById(started._id)).status,'Expired');
 assert.equal((await Offer.findById(future._id)).status,'Open');
 assert.equal((await Offer.findById(approvedOffer._id)).status,'Approved','an approved swap must never be undone by the sweep');
 assert.ok(await Notification.exists({deliveryKey:'expired:'+started._id}));

 // ── email status and settings
 r=await request(app).get('/api/extras/mail/status').set(auth(0));
 assert.equal(r.status,200);
 assert.equal(r.body.provider,'smtp','nothing configured yet falls back to SMTP');
 assert.equal((await request(app).get('/api/extras/mail/status').set(auth(1))).status,403);
 r=await request(app).put('/api/extras/mail/config').set(auth(0)).send({provider:'brevo',apiKey:'test-key-not-real',from:'nc.shiftswap@gmail.com',fromName:'Nextcare Shift Swap'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.provider,'brevo');
 assert.equal(r.body.senderMode,'address','a direct provider sends from the address we give it');
 assert.equal(r.body.ready,true);
 assert.equal(r.body.source,'app settings');
 assert.ok(!JSON.stringify(r.body).includes('test-key-not-real'),'the key must never come back');
 r=await request(app).post('/api/extras/mail/test').set(auth(0)).send({to:'manager@example.com'});
 assert.equal(r.status,400,'a bad key must report the provider error, not claim success');
 assert.match(r.body.message,/Brevo|Email|key/i);
 assert.equal((await request(app).put('/api/extras/mail/config').set(auth(0)).send({provider:'nonsense'})).status,400);
 // The Apps Script relay picks the From address itself, so the card must not claim one.
 r=await request(app).put('/api/extras/mail/config').set(auth(0)).send({provider:'apps_script',appsScriptUrl:'https://example.test/exec'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.provider,'apps_script');
 assert.equal(r.body.senderMode,'relay','Apps Script is relay-managed');
 assert.equal(r.body.from,'','a relay-managed service must not report a sender address');

 await mongoose.disconnect();await db.stop();
 console.log('extras tests passed');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
