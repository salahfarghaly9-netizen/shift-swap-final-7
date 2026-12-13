const assert=require('node:assert/strict');
const crypto=require('crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');const request=require('supertest');const jwt=require('jsonwebtoken');
(async()=>{
 const db=await MongoMemoryReplSet.create({replSet:{count:1}});
 process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.NODE_ENV='test';
 const app=require('../server/index');await mongoose.connection.asPromise();
 const User=require('../server/models/User'),Shift=require('../server/models/Shift'),Person=require('../server/models/RosterPerson');
 const users=await User.create(['Manager Example','Officer Alpha','Officer Beta'].map((name,i)=>({name,email:['manager','alpha','beta'][i]+'@example.com',password:crypto.randomBytes(24).toString('hex'),department:'Example team',membership:'approved',role:i?'employee':'manager'})));
 const tokens=users.map(u=>jwt.sign({id:u._id},process.env.JWT_SECRET));const auth=i=>({Authorization:'Bearer '+tokens[i]});
 const week='2026-12-20';
 const d=(n)=>new Date(new Date(week+'T00:00:00Z').getTime()+n*86400000);
 // two people on the Sunday morning, one on the night that spills into Monday
 await Shift.create({user:users[1]._id,date:d(0),startTime:'08:00',endTime:'16:00',type:'Morning',department:'Example team',workMode:'Office'});
 await Shift.create({user:users[2]._id,date:d(0),startTime:'08:00',endTime:'12:00',type:'Morning',department:'Example team',workMode:'Office'});
 await Shift.create({user:users[1]._id,date:d(0),startTime:'22:00',endTime:'06:00',type:'Night',department:'Example team',workMode:'Office'});
 // leave and an unlinked person's roster shift
 await Shift.create({user:users[2]._id,date:d(1),startTime:'00:00',endTime:'00:00',type:'AnnualLeave',department:'Example team'});
 await Person.create({hrCode:'HR-U',name:'Someone Else',entries:[{date:'2026-12-21',startTime:'08:00',endTime:'16:00',type:'Morning',workMode:'Office'}]});

 let r=await request(app).get('/api/coverage?week='+week).set(auth(1));
 assert.equal(r.status,403,'only the manager sees the map');
 r=await request(app).get('/api/coverage?week='+week).set(auth(0));
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.week,week);
 const sun=r.body.days[0];
 assert.equal(sun.date,'2026-12-20');
 assert.equal(sun.blocks[2],2,'08:00-12:00 has the two morning people');
 assert.equal(sun.blocks[1],0,'04:00-08:00 is empty on the Sunday');
 assert.equal(sun.blocks[5],1,'20:00-24:00 has the night shift');
 const mon=r.body.days[1];
 assert.equal(mon.blocks[0],1,'the night shift spills into Monday 00:00-04:00');
 assert.equal(mon.blocks[2],1,'Monday 08:00-12:00 has the unlinked person');
 assert.equal(mon.total,1,'annual leave is not coverage');
 assert.ok(r.body.thin.length>0,'thin blocks are reported');
 assert.ok(r.body.thin.every(t=>t.count<2));
 const early=await request(app).get('/api/coverage?week=not-a-date').set(auth(0));
 assert.equal(early.status,200,'a bad week falls back to this week');
 console.log('coverage map: all checks passed');
 await mongoose.disconnect();await db.stop();process.exit(0);
})().catch(e=>{console.error('FAILED:',e.message);process.exit(1);});
