const assert=require('node:assert/strict');
const crypto=require('crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');const request=require('supertest');const jwt=require('jsonwebtoken');
(async()=>{
 const db=await MongoMemoryReplSet.create({replSet:{count:1}});
 process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.NODE_ENV='test';
 const app=require('../server/index');await mongoose.connection.asPromise();
 const User=require('../server/models/User'),Shift=require('../server/models/Shift'),Swap=require('../server/models/SwapRequest'),Notification=require('../server/models/Notification');
 const users=await User.create(['Manager Example','Officer Alpha','Officer Beta'].map((name,i)=>({name,email:['manager','alpha','beta'][i]+'@example.com',password:crypto.randomBytes(24).toString('hex'),department:'Example team',membership:'approved',role:i?'employee':'manager'})));
 const tokens=users.map(u=>jwt.sign({id:u._id},process.env.JWT_SECRET));const auth=i=>({Authorization:'Bearer '+tokens[i]});
 const future=()=>{const d=new Date(Date.now()+3*86400000);return new Date(d.toISOString().slice(0,10)+'T00:00:00Z');};
 const shift=await Shift.create({user:users[1]._id,date:future(),startTime:'08:00',endTime:'16:00',type:'Morning',department:'Example team',workMode:'Office'});

 // someone else cannot report on this shift
 let r=await request(app).post('/api/absences').set(auth(2)).send({shiftId:String(shift._id),kind:'Sick'});
 assert.equal(r.status,403);

 // the person reports sick: the day becomes sick leave and only the manager hears
 r=await request(app).post('/api/absences').set(auth(1)).send({shiftId:String(shift._id),kind:'Sick',note:'fever'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.absence.kind,'sick leave');
 assert.equal(r.body.managersTold,1);
 const after=await Shift.findById(shift._id).lean();
 assert.equal(after.type,'SickLeave');
 assert.equal(after.leaveKind,'Sick');
 assert.match(after.notes,/fever/);
 const mgrNotes=await Notification.find({user:users[0]._id}).lean();
 assert.equal(mgrNotes.length,1,'the manager is told once');
 assert.match(mgrNotes[0].title,/Absence reported/);
 assert.match(mgrNotes[0].message,/sick leave/);
 assert.match(mgrNotes[0].message,/08:00-16:00/);
 assert.equal((await Notification.find({user:users[2]._id}).lean()).length,0,'the rest of the team is not told');
 assert.equal(await Swap.countDocuments({}),0,'no cover request unless asked');

 // the same day cannot be reported twice
 r=await request(app).post('/api/absences').set(auth(1)).send({shiftId:String(shift._id),kind:'Sick'});
 assert.equal(r.status,400);

 // a shift that already started is refused
 const started=await Shift.create({user:users[1]._id,date:new Date(Date.now()-2*86400000),startTime:'08:00',endTime:'16:00',type:'Morning',department:'Example team',workMode:'Office'});
 r=await request(app).post('/api/absences').set(auth(1)).send({shiftId:String(started._id),kind:'Casual'});
 assert.equal(r.status,400);

 // asking for cover marks the shift and tells the team, once
 const next=await Shift.create({user:users[1]._id,date:new Date(Date.now()+5*86400000),startTime:'16:00',endTime:'00:00',type:'Afternoon',department:'Example team',workMode:'Office'});
 r=await request(app).post('/api/absences').set(auth(1)).send({shiftId:String(next._id),kind:'Casual',askCoverage:true});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.absence.coverage,true);
 const covered=await Shift.findById(next._id).lean();
 assert.equal(covered.type,'AnnualLeave');
 assert.equal(covered.leaveKind,'Casual');
 assert.equal(covered.status,'NeedsCoverage');
 const swap=await Swap.findOne({requesterShift:next._id}).lean();
 assert.ok(swap,'a cover request exists');
 assert.equal(swap.mode,'Coverage');
 const teamNotes=await Notification.find({user:users[2]._id,type:'swap_offer'}).lean();
 assert.equal(teamNotes.length,1,'the team is told when cover is asked for');
 console.log('absence reporting: all checks passed');
 await mongoose.disconnect();await db.stop();process.exit(0);
})().catch(e=>{console.error('FAILED:',e.message);process.exit(1);});
