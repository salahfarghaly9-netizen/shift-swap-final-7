const assert=require('node:assert/strict');
const crypto=require('crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');const request=require('supertest');const jwt=require('jsonwebtoken');
(async()=>{
 const db=await MongoMemoryReplSet.create({replSet:{count:1}});
 process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.NODE_ENV='test';
 const app=require('../server/index');await mongoose.connection.asPromise();
 const User=require('../server/models/User'),Notification=require('../server/models/Notification');
 const users=await User.create(['Manager Example','Officer Alpha','Officer Beta'].map((name,i)=>({name,email:['manager','alpha','beta'][i]+'@example.com',password:crypto.randomBytes(24).toString('hex'),department:'Example team',membership:'approved',role:i?'employee':'manager'})));
 const tokens=users.map(u=>jwt.sign({id:u._id},process.env.JWT_SECRET));const auth=i=>({Authorization:'Bearer '+tokens[i]});
 const today=new Date().toISOString().slice(5,10); // MM-DD
 const born='1994-'+today;

 // Alpha sets a birthday but leaves it hidden
 let r=await request(app).patch('/api/users/me/birthday').set(auth(1)).send({birthday:born});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.visible,false,'hidden by default');
 let d=await request(app).get('/api/users/birthdays').set(auth(2));
 assert.equal(d.body.birthdays.filter(b=>b.name==='Officer Alpha').length,0,'a hidden birthday is not shown to anyone else');
 assert.equal(d.body.today.length,0,'and it does not appear as today');
 // the person still sees their own
 d=await request(app).get('/api/users/birthdays').set(auth(1));
 assert.equal(d.body.mine.birthday,born);
 assert.equal(d.body.mine.visible,false);

 // now they turn it on
 r=await request(app).patch('/api/users/me/birthday').set(auth(1)).send({birthday:born,visible:true});
 assert.equal(r.body.visible,true);
 d=await request(app).get('/api/users/birthdays').set(auth(2));
 assert.equal(d.body.birthdays.filter(b=>b.name==='Officer Alpha').length,1,'a visible birthday shows');
 assert.equal(d.body.today.length,1,'and shows as today');
 const alpha=d.body.today[0];

 // wishing sends one notification, and only once per day
 r=await request(app).post('/api/users/birthdays/'+alpha.id+'/wish').set(auth(2)).send({});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.wished,'Officer Alpha');
 const notes=await Notification.find({type:'birthday_wish'}).lean();
 assert.equal(notes.length,1);
 assert.match(notes[0].message,/Officer Beta wished you a happy birthday/);
 r=await request(app).post('/api/users/birthdays/'+alpha.id+'/wish').set(auth(2)).send({});
 assert.equal(r.body.already,true,'a second wish the same day is refused');
 assert.equal((await Notification.find({type:'birthday_wish'}).lean()).length,1);
 // the second greeting choice sends different words
 r=await request(app).post('/api/users/birthdays/'+alpha.id+'/wish').set(auth(0)).send({style:'warm'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const warm=await Notification.findOne({user:users[1]._id,type:'birthday_wish',message:/great year ahead/}).lean();
 assert.ok(warm,'the warm greeting is a different message');
 // and the manager sees how many went out this month, with no names
 r=await request(app).get('/api/users/birthdays/summary').set(auth(0));
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.count,2,'two greetings this month');
 assert.ok(!JSON.stringify(r.body).match(/Officer|Example/),'no names in the count');
 r=await request(app).get('/api/users/birthdays/summary').set(auth(1));
 assert.equal(r.status,403,'only the manager sees the count');

 // wishing yourself is pointless
 r=await request(app).post('/api/users/birthdays/'+alpha.id+'/wish').set(auth(1)).send({});
 assert.equal(r.status,400);
 // turning it off hides it again
 await request(app).patch('/api/users/me/birthday').set(auth(1)).send({birthday:born,visible:false});
 d=await request(app).get('/api/users/birthdays').set(auth(2));
 assert.equal(d.body.today.length,0,'hidden again');
 console.log('birthdays: all checks passed');
 await mongoose.disconnect();await db.stop();process.exit(0);
})().catch(e=>{console.error('FAILED:',e.message);process.exit(1);});
