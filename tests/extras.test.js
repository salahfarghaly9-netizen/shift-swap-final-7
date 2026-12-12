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

 // ── summary report
 const year=new Date().getUTCFullYear();
 const nightDate=new Date(Date.UTC(year,5,6)); // a fixed date in the year under test
 await Shift.create({user:users[1]._id,date:nightDate,startTime:'00:00',endTime:'08:00',type:'Night',department:'Example team'});
 await Balance.create({user:users[1]._id,balance:4,totalEarned:12,totalSpent:8});
 r=await request(app).get('/api/extras/report/summary?year='+year).set(auth(0));
 assert.equal(r.status,200,JSON.stringify(r.body));
 const alpha=r.body.rows.find(x=>x.name==='Officer Alpha');
 assert.equal(alpha.nights,1,'night shift must be counted');
 const beta=r.body.rows.find(x=>x.name==='Officer Beta');
 assert.equal(beta.annualLeave,1,'annual leave day must be counted');
 assert.equal(alpha.hoursGiven,12);
 assert.equal(alpha.hoursTaken,8);
 assert.equal(alpha.balance,4);
 assert.equal(alpha.entitlement,21);
 assert.equal(alpha.leaveRemaining,21);
 assert.equal(beta.leaveRemaining,20);
 assert.equal((await request(app).get('/api/extras/report/summary').set(auth(1))).status,403);
 assert.equal((await request(app).put('/api/extras/report/leave-entitlement').set(auth(0)).send({days:30})).status,200);
 r=await request(app).get('/api/extras/report/summary?year='+year).set(auth(0));
 assert.equal(r.body.rows.find(x=>x.name==='Officer Alpha').leaveRemaining,30);
 assert.equal(r.body.rows.find(x=>x.name==='Officer Beta').leaveRemaining,29);
 assert.equal((await request(app).put('/api/extras/report/leave-entitlement').set(auth(0)).send({days:400})).status,400);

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

 // ── urgent request escalation happens once
 const soon=cairoParts(Date.now()+3*3600000);
 const urgentShift=await Shift.create({user:users[1]._id,date:new Date(soon.date+'T00:00:00Z'),startTime:pad(soon.hour)+':00',endTime:pad(Math.min(23,soon.hour+2))+':00',type:'Morning',department:'Example team'});
 const urgent=await Swap.create({requester:users[1]._id,requesterShift:urgentShift._id,urgency:'Urgent',status:'Open'});
 const sent1=await lifecycle.escalateUrgent();
 assert.equal(sent1,1,'one manager must be alerted');
 assert.equal(await Notification.countDocuments({type:'urgent_uncovered'}),1);
 const sent2=await lifecycle.escalateUrgent();
 assert.equal(sent2,0,'the same alert must not repeat');
 assert.equal(await Notification.countDocuments({type:'urgent_uncovered'}),1);
 const n=await Notification.findOne({type:'urgent_uncovered'});
 assert.ok(/Officer Alpha/.test(n.message)&&/hour/.test(n.message),n.message);

 // ── email status and settings
 r=await request(app).get('/api/extras/mail/status').set(auth(0));
 assert.equal(r.status,200);
 assert.equal(r.body.provider,'smtp','nothing configured yet falls back to SMTP');
 assert.equal((await request(app).get('/api/extras/mail/status').set(auth(1))).status,403);
 r=await request(app).put('/api/extras/mail/config').set(auth(0)).send({provider:'brevo',apiKey:'test-key-not-real',from:'nc.shiftswap@gmail.com',fromName:'Nextcare Shift Swap'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.provider,'brevo');
 assert.equal(r.body.ready,true);
 assert.equal(r.body.source,'app settings');
 assert.ok(!JSON.stringify(r.body).includes('test-key-not-real'),'the key must never come back');
 r=await request(app).post('/api/extras/mail/test').set(auth(0)).send({to:'manager@example.com'});
 assert.equal(r.status,400,'a bad key must report the provider error, not claim success');
 assert.match(r.body.message,/Brevo|Email|key/i);
 assert.equal((await request(app).put('/api/extras/mail/config').set(auth(0)).send({provider:'nonsense'})).status,400);

 await mongoose.disconnect();await db.stop();
 console.log('extras tests passed');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
