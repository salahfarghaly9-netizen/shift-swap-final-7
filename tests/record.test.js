const assert=require('node:assert/strict');
const crypto=require('crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');const request=require('supertest');const jwt=require('jsonwebtoken');
(async()=>{
 const db=await MongoMemoryReplSet.create({replSet:{count:1}});
 process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.NODE_ENV='test';
 const app=require('../server/index');await mongoose.connection.asPromise();
 const User=require('../server/models/User'),Offer=require('../server/models/MarketOffer'),Shift=require('../server/models/Shift');
 const users=await User.create(['Manager Example','Officer Alpha','Officer Beta'].map((name,i)=>({name,email:['manager','alpha','beta'][i]+'@example.com',password:crypto.randomBytes(24).toString('hex'),department:'Example team',membership:'approved',role:i?'employee':'manager'})));
 const tokens=users.map(u=>jwt.sign({id:u._id},process.env.JWT_SECRET));const auth=i=>({Authorization:'Bearer '+tokens[i]});
 const shift=await Shift.create({user:users[1]._id,date:new Date('2026-12-20T00:00:00Z'),startTime:'08:00',endTime:'16:00',type:'Morning',department:'Example team',workMode:'Office'});
 const other=await Shift.create({user:users[2]._id,date:new Date('2026-12-21T00:00:00Z'),startTime:'16:00',endTime:'00:00',type:'Afternoon',department:'Example team',workMode:'Office'});
 // Alpha gives 8 hours and takes 8 back: one completed swap
 const mine=await Offer.create({owner:users[1]._id,shift:shift._id,department:'Example team',start:Date.now(),end:Date.now()+8*3600000,status:'Approved',confirmations:[users[1]._id]});
 const theirs=await Offer.create({owner:users[2]._id,shift:other._id,department:'Example team',start:Date.now()+86400000,end:Date.now()+86400000+8*3600000,status:'Approved',confirmations:[users[2]._id]});
 await Offer.updateOne({_id:mine._id},{$set:{partner:theirs._id}});
 await Offer.updateOne({_id:theirs._id},{$set:{partner:mine._id}});
 // a declined offer is not a strike and changes nothing
 await Offer.create({owner:users[1]._id,shift:shift._id,department:'Example team',start:Date.now(),end:Date.now()+4*3600000,status:'Rejected'});

 let r=await request(app).get('/api/record/me').set(auth(1));
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.record.swapsCompleted,1);
 assert.equal(r.body.record.hoursGiven,8);
 assert.equal(r.body.record.hoursTaken,8);
 assert.equal(r.body.record.offersPosted,2,'a rejected offer is counted as posted, never as a strike');
 assert.ok(!('score' in r.body.record)&&!('rank' in r.body.record),'no score, no rank');

 r=await request(app).get('/api/record/team').set(auth(1));
 assert.equal(r.status,403,'only the manager sees the team list');
 r=await request(app).get('/api/record/team').set(auth(0));
 assert.equal(r.status,200);
 const alpha=r.body.people.find(p=>p.name==='Officer Alpha');
 assert.equal(alpha.swapsCompleted,1);
 assert.equal(r.body.people[0].name,'Manager Example','the list is in name order, not ranked by numbers');
 assert.ok(r.body.people.every(p=>!('score' in p)&&!('rank' in p)));
 console.log('record: all checks passed');
 await mongoose.disconnect();await db.stop();process.exit(0);
})().catch(e=>{console.error('FAILED:',e.message);process.exit(1);});
