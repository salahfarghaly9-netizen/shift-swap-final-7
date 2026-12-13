const assert=require('node:assert/strict');
const crypto=require('crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');const request=require('supertest');const jwt=require('jsonwebtoken');
(async()=>{
 const db=await MongoMemoryReplSet.create({replSet:{count:1}});
 process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.NODE_ENV='test';
 const app=require('../server/index');await mongoose.connection.asPromise();
 const User=require('../server/models/User'),Shift=require('../server/models/Shift'),Notification=require('../server/models/Notification'),
   Person=require('../server/models/RosterPerson'),RosterImport=require('../server/models/RosterImport');
 const users=await User.create(['Manager Example','Officer Alpha','Officer Beta'].map((name,i)=>({name,email:['manager','alpha','beta'][i]+'@example.com',password:crypto.randomBytes(24).toString('hex'),department:'Example team',membership:'approved',role:i?'employee':'manager'})));
 const tokens=users.map(u=>jwt.sign({id:u._id},process.env.JWT_SECRET));const auth=i=>({Authorization:'Bearer '+tokens[i]});
 const notices=async i=>Notification.find({user:users[i]._id,type:'schedule_change'}).sort({createdAt:1}).lean();

 // ── publishing a week to unlinked identities has nobody to notify, and says so
 const week='2026-12-20';
 const unlinked=await Person.create({hrCode:'HR-U',name:'Someone Else',entries:[]});
 const batch=await RosterImport.create({manager:users[0]._id,sheet:'Team week',existingTeamWeek:week,rosterPeople:[
  {hrCode:'HR-U',name:'Someone Else',entries:[{date:'2026-12-20',startTime:'08:00',endTime:'16:00',type:'Morning',workMode:'Office'}]}
 ]});
 let r=await request(app).post('/api/imports/'+batch._id+'/commit').set(auth(0)).send({});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.changed,0,'no account is linked, so no notice goes out');
 assert.equal((await notices(1)).length,0);
 assert.equal((await notices(2)).length,0);

 // ── an import that adds shifts tells each person their own days and times
 const importDoc=await RosterImport.create({manager:users[0]._id,sheet:'Week 21',rows:[
  {row:2,email:'alpha@example.com',date:'2026-12-23',startTime:'08:00',endTime:'16:00',type:'Morning',workMode:'Office',department:'Example team'},
  {row:3,email:'alpha@example.com',date:'2026-12-24',startTime:'16:00',endTime:'00:00',type:'Afternoon',workMode:'Office',department:'Example team'}
 ],errors:[]});
 r=await request(app).post('/api/imports/'+importDoc._id+'/commit').set(auth(0)).send({});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.created,2,JSON.stringify(r.body));
 assert.equal(r.body.changed,1,'only the person whose shifts were added is told');
 let a=await notices(1);
 assert.equal(a.length,1);
 assert.match(a[0].message,/Wed 23 Dec: day off to 08:00-16:00/);
 assert.match(a[0].message,/Thu 24 Dec: day off to 16:00-00:00/);
 assert.equal((await notices(2)).length,0,'an unrelated employee is never told');

 // ── a manager retiming someone's shift tells that person the old and the new time
 const shift=await Shift.create({user:users[1]._id,date:new Date('2026-12-21T00:00:00Z'),startTime:'08:00',endTime:'16:00',type:'Morning',department:'Example team',workMode:'Office'});
 r=await request(app).patch('/api/shifts/'+shift._id).set(auth(0)).send({startTime:'12:00',endTime:'20:00'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 a=await notices(1);
 assert.equal(a.length,2,'the retime is the second notice');
 assert.match(a[1].message,/Mon 21 Dec/);
 assert.match(a[1].message,/08:00-16:00 to 12:00-20:00/);
 assert.equal((await notices(2)).length,0,'the other employee still hears nothing');

 // ── a note-only edit changes no schedule, so no notice goes out
 r=await request(app).patch('/api/shifts/'+shift._id).set(auth(0)).send({notes:'Covering the late queue'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await notices(1)).length,2,'a notes-only edit must not send a notice');

 // ── a manager removing a shift tells the person the day became a day off
 r=await request(app).delete('/api/shifts/'+shift._id).set(auth(0));
 assert.equal(r.status,200,JSON.stringify(r.body));
 a=await notices(1);
 assert.equal(a.length,3);
 assert.match(a[2].message,/Mon 21 Dec: 12:00-20:00 to day off/);

 // ── an employee editing their own notes never notifies themselves
 const own=await Shift.create({user:users[1]._id,date:new Date('2026-12-22T00:00:00Z'),startTime:'08:00',endTime:'16:00',type:'Morning',department:'Example team',workMode:'Office'});
 r=await request(app).patch('/api/shifts/'+own._id).set(auth(1)).send({notes:'My note'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await notices(1)).length,3,'a person editing their own note is not told about a change');

 // ── publishing the same shifts again changes nothing, so nothing is sent
 const repeat=await RosterImport.create({manager:users[0]._id,sheet:'Week 21 again',rows:[
  {row:2,email:'alpha@example.com',date:'2026-12-23',startTime:'08:00',endTime:'16:00',type:'Morning',workMode:'Office',department:'Example team'}
 ],errors:[]});
 r=await request(app).post('/api/imports/'+repeat._id+'/commit').set(auth(0)).send({});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.created,0,'an identical shift is skipped, not re-added');
 assert.equal(r.body.changed,0,'and nobody is told about a change that did not happen');
 assert.equal((await notices(1)).length,3,'no extra notice');

 console.log('schedule-change notices: all checks passed');
 await mongoose.disconnect();await db.stop();process.exit(0);
})().catch(e=>{console.error('FAILED:',e.message);process.exit(1);});
