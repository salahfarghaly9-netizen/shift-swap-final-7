const assert=require('node:assert/strict');
const crypto=require('crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');const request=require('supertest');const jwt=require('jsonwebtoken');
(async()=>{
 const db=await MongoMemoryReplSet.create({replSet:{count:1}});
 process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.NODE_ENV='test';
 const app=require('../server/index');await mongoose.connection.asPromise();
 const User=require('../server/models/User'),Shift=require('../server/models/Shift'),Person=require('../server/models/RosterPerson'),Notification=require('../server/models/Notification');
 const users=await User.create(['Manager Example','Officer Alpha','Officer Beta'].map((name,i)=>({name,email:['manager','alpha','beta'][i]+'@example.com',password:crypto.randomBytes(24).toString('hex'),department:'Example team',membership:'approved',role:i?'employee':'manager'})));
 const tokens=users.map(u=>jwt.sign({id:u._id},process.env.JWT_SECRET));const auth=i=>({Authorization:'Bearer '+tokens[i]});

 await Shift.create({user:users[1]._id,date:new Date('2026-12-20T00:00:00Z'),startTime:'08:00',endTime:'16:00',type:'Morning',department:'Example team',workMode:'Office'});
 await Shift.create({user:users[1]._id,date:new Date('2026-12-22T00:00:00Z'),startTime:'16:00',endTime:'00:00',type:'Afternoon',department:'Example team',workMode:'Home'});
 await Person.create({hrCode:'HR-A',name:'Officer Alpha',linkedUser:users[1]._id,entries:[]});
 await Person.create({hrCode:'HR-U',name:'Someone Else',entries:[{date:'2026-12-21',startTime:'08:00',endTime:'16:00',type:'Morning',workMode:'Office'}]});

 let r=await request(app).post('/api/week-templates').set(auth(1)).send({name:'Normal week',week:'2026-12-20'});
 assert.equal(r.status,403,'only the manager saves a template');
 r=await request(app).post('/api/week-templates').set(auth(0)).send({name:'Normal week',week:'2026-12-21'});
 assert.equal(r.status,400,'the week must start on a Sunday');
 r=await request(app).post('/api/week-templates').set(auth(0)).send({name:'Normal week',week:'2026-12-20'});
 assert.equal(r.status,201,JSON.stringify(r.body));
 assert.equal(r.body.template.people,2);
 assert.equal(r.body.template.entries,3);
 const id=r.body.template._id;

 r=await request(app).get('/api/week-templates').set(auth(0));
 assert.equal(r.body.templates.length,1);
 assert.equal(r.body.templates[0].name,'Normal week');

 r=await request(app).post('/api/week-templates/'+id+'/preview').set(auth(0)).send({week:'2026-12-27'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.preview.added,3);
 assert.equal(r.body.preview.skipped,0);
 assert.equal(await Shift.countDocuments({date:new Date('2026-12-27T00:00:00Z')}),0,'a preview writes nothing');

 r=await request(app).post('/api/week-templates/'+id+'/apply').set(auth(0)).send({week:'2026-12-27'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.result.added,3);
 assert.equal(r.body.result.notified,1,'the person with an account is told');
 const sun=await Shift.findOne({user:users[1]._id,date:new Date('2026-12-27T00:00:00Z')}).lean();
 const tue=await Shift.findOne({user:users[1]._id,date:new Date('2026-12-29T00:00:00Z')}).lean();
 assert.ok(sun&&sun.startTime==='08:00','Sunday shift lands on Sunday');
 assert.ok(tue&&tue.endTime==='00:00','Tuesday shift lands on Tuesday');
 assert.equal(tue.workMode,'Home','the work location comes with it');
 const roster=await Person.findOne({hrCode:'HR-U'}).lean();
 assert.ok(roster.entries.some(e=>e.date==='2026-12-28'&&e.startTime==='08:00'),'the unlinked identity gets its Monday too');
 const n=await Notification.find({user:users[1]._id,type:'schedule_change'}).lean();
 assert.equal(n.length,1,'one change notice for the person with an account');
 assert.match(n[0].message,/Sun 27 Dec: day off to 08:00-16:00/);
 assert.equal((await Notification.find({user:users[2]._id}).lean()).length,0,'nobody else is told');

 r=await request(app).post('/api/week-templates/'+id+'/apply').set(auth(0)).send({week:'2026-12-27'});
 assert.equal(r.body.result.added,0);
 assert.equal(r.body.result.skipped,3);
 assert.equal(await Shift.countDocuments({user:users[1]._id,date:new Date('2026-12-27T00:00:00Z')}),1);
 assert.equal((await Notification.find({user:users[1]._id,type:'schedule_change'}).lean()).length,1,'no second notice when nothing changed');

 r=await request(app).delete('/api/week-templates/'+id).set(auth(0));
 assert.equal(r.status,200);
 assert.equal((await request(app).get('/api/week-templates').set(auth(0))).body.templates.length,0);

 console.log('week templates: all checks passed');
 await mongoose.disconnect();await db.stop();process.exit(0);
})().catch(e=>{console.error('FAILED:',e.message);process.exit(1);});
