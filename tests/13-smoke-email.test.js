/* Smoke: email settings endpoints + notification fan-out with SMTP unset. */
(async()=>{
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const db=await MongoMemoryReplSet.create({replSet:{count:1}});
process.env.MONGODB_URI=db.getUri();process.env.JWT_SECRET='smoke-secret-0123456789abcdef';process.env.NODE_ENV='test';process.env.MANAGER_SETUP_CODE='letmein';
const mongoose=require('mongoose'),request=require('supertest');
await mongoose.connect(process.env.MONGODB_URI);
const app=require('../server/index.js');
const assert=require('assert');
const User=require('../server/models/User');const jwt=require('jsonwebtoken');
const mgr0=await User.create({name:'Mgr One',email:'mgr@example.com',password:'password1',department:'Precert',role:'manager',membership:'approved'});
const tok=jwt.sign({id:mgr0._id},process.env.JWT_SECRET,{expiresIn:'1h'});
let r=await request(app).get('/api/notifications/email-settings').set('Authorization','Bearer '+tok);
assert.strictEqual(r.status,200);assert.strictEqual(r.body.settings,null);
r=await request(app).put('/api/notifications/email-settings').set('Authorization','Bearer '+tok).send({enabled:true,host:'smtp.gmail.com',port:465,user:'x@gmail.com'});
assert.strictEqual(r.status,400,'enable without password must fail: '+r.status);
r=await request(app).put('/api/notifications/email-settings').set('Authorization','Bearer '+tok).send({enabled:true,host:'smtp.gmail.com',port:465,user:'x@gmail.com',password:'abcd efgh ijkl mnop'});
assert.strictEqual(r.status,200,'save smtp: '+JSON.stringify(r.body));
r=await request(app).get('/api/notifications/email-settings').set('Authorization','Bearer '+tok);
assert.strictEqual(r.body.settings.enabled,true);assert.strictEqual(r.body.settings.hasPassword,true);assert(!('passEnc' in r.body.settings),'password must not leak');
// bad host rejected
r=await request(app).put('/api/notifications/email-settings').set('Authorization','Bearer '+tok).send({host:'not a host'});
assert.strictEqual(r.status,400,'bad host: '+r.status);
// employee self preference
const emp0=await User.create({name:'Emp One',email:'emp@example.com',password:'password1',department:'Precert',role:'employee',membership:'approved'});
const etok=jwt.sign({id:emp0._id},process.env.JWT_SECRET,{expiresIn:'1h'});
r=await request(app).put('/api/notifications/settings').set('Authorization','Bearer '+etok).send({emailNotifications:false});
assert.strictEqual(r.status,200,'email pref: '+JSON.stringify(r.body));
r=await request(app).get('/api/notifications/settings').set('Authorization','Bearer '+etok);
assert.strictEqual(r.body.emailNotifications,false);
r=await request(app).put('/api/notifications/settings').set('Authorization','Bearer '+etok).send({reminderMinutes:30});
assert.strictEqual(r.status,200,'reminder still works');
// employee cannot touch smtp settings
r=await request(app).put('/api/notifications/email-settings').set('Authorization','Bearer '+etok).send({enabled:true,host:'smtp.gmail.com',user:'x@gmail.com',password:'abcd1234efgh'});
assert.strictEqual(r.status,403,'employee smtp blocked: '+r.status);
// notify() with SMTP enabled but unreachable host must not break notification creation
const {notify}=require('../server/services/notificationService');
const mgr=await User.findOne({email:'mgr@example.com'});
const n=await notify(mgr._id,'test_type','Test title','Test body');
assert(n&&n._id,'notification created');
await new Promise(r=>setTimeout(r,300));
console.log('PASS: email settings save/encrypt/block/employee-pref/notify-with-smtp-down');
process.exit(0);
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1);});
