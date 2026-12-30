import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, generateKeyPairSync, verify } from 'node:crypto';
import { resolve } from 'node:path';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import { bundle, checkWranglerConfig } from './build.mjs';
import { pilot } from './pilot.mjs';

test('rejects plaintext credentials and network approvals in all Wrangler environments', () => {
  for (const name of ['MONGODB_URI','MONGODB_DB_NAME','JWT_ACCESS_SECRET','JWT_REFRESH_SECRET','FIREBASE_PRIVATE_KEY',
    'FIREBASE_CLIENT_EMAIL','FIREBASE_PROJECT_ID',
    'S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY','ATLAS_NETWORK_VERIFIED']) {
    const scope = {vars:{[name]:'synthetic'}};
    for (const config of [scope,{env:{production:scope}}])
      assert.throws(()=>checkWranglerConfig(config), /Remove protected bindings/);
  }
  assert.doesNotThrow(()=>checkWranglerConfig({vars:{STORAGE_PROVIDER:'s3'}}));
});

let mf, rs, db;
const password = randomUUID();
const {privateKey,publicKey} = generateKeyPairSync('rsa',{modulusLength:2048});
const deviceToken = randomUUID(), bearer = randomUUID();
let signed = false, sent = false;
let grants = 0, rejected = 0;
const objects = new Map();
// Intercept all external fetches. The only real database is the loopback fixture.
async function outboundService(req) {
  const url = new URL(req.url);
  if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/token') {
    const jwt = new URLSearchParams(await req.text()).get('assertion');
    const [h,b,s] = jwt.split('.');
    const claims = JSON.parse(Buffer.from(b,'base64url').toString());
    signed = verify('RSA-SHA256',Buffer.from(h+'.'+b),publicKey,Buffer.from(s,'base64url'))
      && claims.aud === req.url && claims.scope.endsWith('/firebase.messaging');
    return Response.json({access_token:++grants === 1 ? 'stale-test-token' : bearer,expires_in:3600});
  }
  if (url.origin === 'https://fcm.googleapis.com') {
    if (req.headers.get('Authorization') === 'Bearer stale-test-token') {
      rejected++;
      return Response.json({}, { status:401 });
    }
    const {message} = await req.json();
    sent = req.headers.get('Authorization') === 'Bearer '+bearer && message.token===deviceToken &&
      message.data.type==='TASK_ASSIGNED' && message.android.ttl==='86400s' &&
      message.android.notification.channel_id==='workos_tasks';
    return Response.json({error:{details:[{errorCode:'UNREGISTERED'}]}},{status:404});
  }
  if (url.origin === 'https://fixture.storage.supabase.co' &&
      /^\/storage\/v1\/s3\/private-test\/evidence\/[a-f0-9]{24}$/.test(url.pathname) &&
      !req.headers.get('Authorization')?.startsWith('Bearer ') &&
      (url.searchParams.has('X-Amz-Signature') || req.headers.get('Authorization')?.startsWith('AWS4-'))) {
    if (req.method==='PUT') { objects.set(url.pathname,await req.arrayBuffer()); return new Response(null); }
    if (req.method==='GET' && objects.has(url.pathname)) {
      const bytes=objects.get(url.pathname);
      return new Response(bytes,{headers:{'Content-Length':String(bytes.byteLength)}});
    }
    if (req.method==='DELETE') { objects.delete(url.pathname); return new Response(null,{status:204}); }
  }
  return new Response(null,{status:403});
}
const base = 'https://example.invalid';
const request = (path, options={}) => mf.dispatchFetch(base+path, options);
const post = (path,body,token) => request('/api/v1/'+path,{method:'POST',
  headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  body:JSON.stringify(body)});
before(async () => {
  await bundle(true);
  process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';
  const binary = resolve('../node_modules/.cache/mongodb-memory-server/mongod-x64-win32-8.3.16.exe');
  if (existsSync(binary)) process.env.MONGOMS_SYSTEM_BINARY ??= binary;
  rs = await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:[{launchTimeout:60000}]});
  const uri = rs.getUri();
  if(new URL(uri).hostname!=='127.0.0.1') throw Error('Local replica set required');
  const name = 'edge_runtime_test';
  db = await mongoose.createConnection(uri,{dbName:name}).asPromise();
  const passwordHash = await bcrypt.hash(password,4);
  await db.collection('users').insertMany(['ADMIN','WORKER'].map(role=>({
    role, empId:role, email:role.toLowerCase()+'@example.invalid', fullName:'Test '+role, passwordHash,
    status:'ACTIVE',tokenVersion:0,refreshTokens:[],mustChangePassword:false
  })));
  mf = new Miniflare(convertV4MiniflareOptions({
    modules:[{type:'ESModule',path:'dist/local.mjs'}],
    compatibilityDate:'2026-12-17',compatibilityFlags:['nodejs_compat'],
    durableObjects:{WORKOS:{className:'WorkOS',useSQLite:true},BUDGET:{className:'Budget',useSQLite:true}},
    outboundService,
    bindings:{ NODE_ENV:'test', MONGODB_URI:uri, MONGODB_DB_NAME:name, STORAGE_PROVIDER:'s3',
      S3_ENDPOINT:'https://fixture.storage.supabase.co/storage/v1/s3',S3_REGION:'ap-south-1',
      S3_BUCKET:'private-test',S3_ACCESS_KEY_ID:randomUUID(),S3_SECRET_ACCESS_KEY:randomUUID(),
      FIREBASE_PRIVATE_KEY:privateKey.export({format:'pem',type:'pkcs8'}).toString(),
      FIREBASE_CLIENT_EMAIL:'robot@fixture.iam.gserviceaccount.com',FIREBASE_PROJECT_ID:'fixture',
      JWT_ACCESS_SECRET:randomBytes(32).toString('hex'),JWT_REFRESH_SECRET:randomBytes(32).toString('hex'),
      BCRYPT_ROUNDS:'4',ENABLE_SCHEDULER:'false',TRUST_PROXY_HOPS:'1',CORS_ORIGINS:'' }
  }));
  await mf.ready;
});
after(async () => { await mf?.dispose(); await db?.destroy(); await rs?.stop(); });
test('liveness, TLS, origin and credential-free URL guards', async () => {
  const live = await request('/live');
  assert.equal(live.status,200);
  assert.equal(live.headers.get('cache-control'),'no-store');
  assert.equal(live.headers.get('x-content-type-options'),'nosniff');
  assert.equal((await request('/api/v1/tasks',{method:'POST',body:'x'.repeat(1048577)})).status,413);
  assert.equal((await mf.dispatchFetch('http://example.invalid/live')).status,400);
  assert.equal((await request('/health',{headers:{Origin:'https://other.invalid'}})).status,403);
  assert.equal((await request('/realtime?token=denied')).status,400);
});
test('replica set and authenticated API', async () => {
  assert.equal((await request('/health')).status,200);
  assert.equal((await request('/api/v1/auth/me')).status,401);
  for (const role of ['ADMIN','WORKER']) {
    const response = await post('auth/login',{identifier:role,password});
    assert.equal(response.status,200);
    const {data} = await response.json();
    assert.equal(data.user.role,role);
    const me = await request('/api/v1/auth/me',{headers:{Authorization:'Bearer '+data.accessToken}});
    assert.equal(me.status,200);
  }
});

async function login(role) {
  const response = await post('auth/login',{identifier:role,password});
  assert.equal(response.status,200);
  return (await response.json()).data;
}
function wait(ws, name, predicate = () => true) {
  return new Promise((resolve,reject)=>{
    const timeout = setTimeout(()=>reject(Error('Socket timeout: '+name)),10000);
    function listener(event) {
      const item = name==='message' ? JSON.parse(event.data) : event;
      if (predicate(item)) {
        clearTimeout(timeout);
        ws.removeEventListener(name,listener);
        resolve(item);
      }
    }
    ws.addEventListener(name,listener);
  });
}
async function socket(token) {
  const res = await request('/realtime',{headers:{Upgrade:'websocket'}});
  assert.equal(res.status,101);
  const ws = res.webSocket;
  ws.accept();
  const ready = wait(ws,'message',e=>e.event==='sync:required');
  ws.send(JSON.stringify({token}));
  await ready;
  return ws;
}
test('enforces every protected and administrator route through the Worker',async()=>{
  const employee = await login('WORKER');
  let protectedCount=0, adminCount=0;
  for (const mod of readdirSync('../src/modules')) {
    const dir = '../src/modules/'+mod;
    for (const file of readdirSync(dir).filter(f=>f.endsWith('.routes.ts'))) {
      for (const route of readFileSync(dir+'/'+file,'utf8').split('router.').slice(1)) {
        const match = /^(get|post|patch|put|delete)\(\s*'([^']+)'/.exec(route);
        if (!match) continue;
        const [,verb,raw]=match;
        if (mod==='auth' && ['/login','/refresh'].includes(raw)) continue;
        const path='/api/v1/'+mod+raw.replace(/:[a-zA-Z]+\??/g,employee.user.id);
        const method=verb.toUpperCase();
        const guest=await request(path,{method});
        assert.equal(guest.status,401,method+' '+path);
        await guest.text();
        protectedCount++;
        if (route.split('asyncHandler')[0].includes('requireAdmin')) {
          const response=await request(path,{method,headers:{Authorization:'Bearer '+employee.accessToken}});
          assert.equal(response.status,403,method+' '+path);
          await response.text();
          adminCount++;
        }
      }
    }
  }
  assert.deepEqual([protectedCount,adminCount],[96,43]);
});
test('Worker assignment, protected events, transactional review and single-session logout',async t=>{
  const admin = await login('ADMIN'), worker = await login('WORKER');
  const a = await socket(admin.accessToken), b = await socket(worker.accessToken);
  t.after(()=>{ a.close(); b.close(); });
  assert.equal((await post('notifications/device-tokens',{token:deviceToken},worker.accessToken)).status,201);
  const project = await db.collection('projects').insertOne({projectId:'P1',name:'Synthetic',
    ownerId:new mongoose.Types.ObjectId(admin.user.id),contributorIds:[new mongoose.Types.ObjectId(worker.user.id)]});
  const body = {title:'Runtime assignment',projectId:project.insertedId.toString(),assigneeIds:[worker.user.id],complexity:'HIGH'};
  assert.equal((await post('tasks',body,worker.accessToken)).status,403);
  const events = [];
  b.addEventListener('message',e=>events.push(JSON.parse(e.data)));
  const created = await post('tasks',body,admin.accessToken);
  assert.equal(created.status,201);
  const id = (await created.json()).data.id;
  const submit = {summary:'Synthetic submission',idempotencyKey:randomUUID()};
  const path = 'tasks/'+id;
  const submissions=await Promise.all(Array.from({length:3},()=>post(path+'/submit',submit,worker.accessToken)));
  assert.deepEqual(submissions.map(r=>r.status).sort(),[200,200,201]);
  assert.equal(await db.collection('task_submissions').countDocuments({status:'PENDING_REVIEW'}),1);
  const review=()=>post(path+'/review',{decision:'APPROVE',qualityRating:'EXCELLENT'},admin.accessToken);
  const reviews=await Promise.all([review(),review()]);
  assert.deepEqual(reviews.map(r=>r.status).sort(),[200,409]);
  assert.equal(await db.collection('score_ledger').countDocuments({earnedPoints:55}),1);
  assert.ok(events.some(e=>e.event==='task:assigned' && e.payload.taskId===id));
  assert.ok(!events.some(e=>e.event==='task:submitted'));
  assert.ok(signed,'signed OAuth assertion');
  assert.ok(sent,'FCM v1 message');
  assert.equal(rejected,1);
  assert.equal(grants,2);
  assert.equal((await db.collection('device_tokens').findOne({token:deviceToken})).active,false);
  const close = wait(b,'close');
  assert.equal((await post('auth/logout',{},worker.accessToken)).status,200);
  assert.equal((await close).code,4001);
  assert.equal((await request('/api/v1/auth/me',{headers:{Authorization:'Bearer '+worker.accessToken}})).status,401);
});
test('two independent pilot sessions rotate credentials and read the same task', async()=>{
  const admin = await db.collection('users').findOne({role:'ADMIN'});
  const worker = await db.collection('users').findOne({role:'WORKER'});
  const project = await db.collection('projects').insertOne({projectId:'P2',name:'Pilot',ownerId:admin._id,
    contributorIds:[worker._id]});
  const restricted = await db.collection('tasks').insertOne({title:'Restricted pilot',taskId:'PILOT-2',
    projectId:project.insertedId,createdBy:admin._id,assigneeIds:[admin._id],status:'ASSIGNED'});
  const task = await db.collection('tasks').insertOne({title:'Pilot',taskId:'PILOT-1',projectId:project.insertedId,
    createdBy:admin._id,assigneeIds:[worker._id],dependencyIds:[restricted.insertedId],status:'ASSIGNED'});
  await pilot(request,socket,{ADMIN:{identifier:'ADMIN',password},WORKER:{identifier:'WORKER',password}},
    String(task.insertedId),String(restricted.insertedId));
});
test('late device removal and logout cannot unregister a newer session',async()=>{
  const first=await login('WORKER'), second=await login('WORKER');
  const token=randomUUID();
  for (const client of [first,second])
    assert.equal((await post('notifications/device-tokens',{token},client.accessToken)).status,201);
  const active=async()=> (await db.collection('device_tokens').findOne({token})).active;
  const removed=await request('/api/v1/notifications/device-tokens',{method:'DELETE',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+first.accessToken},
    body:JSON.stringify({token})});
  assert.equal(removed.status,200);
  assert.equal(await active(),true);
  assert.equal((await post('auth/logout',{deviceToken:token},first.accessToken)).status,200);
  assert.equal(await active(),true);
  assert.equal((await post('auth/logout',{},second.accessToken)).status,200);
  assert.equal(await active(),false);
});
test('quarter-hour dispatch catches missed hours and skips successful windows',async()=>{
  const worker = await mf.getWorker();
  const trigger = minute=>worker.scheduled({scheduledTime:Date.UTC(2026,0,1,1,minute),cron:'*/15 * * * *'});
  await trigger(15);
  const jobs = db.collection('job_leases');
  assert.equal(await jobs.countDocuments({lastSuccess:{$exists:true}}),3);
  const previous = await jobs.findOne({_id:'recurrence'});
  await trigger(0);
  assert.equal((await jobs.findOne({_id:'recurrence'})).owner,previous.owner);
  await jobs.updateOne({_id:'recurrence'},{$unset:{lastSuccess:''},$set:{failures:1,until:new Date(0)}});
  await trigger(30);
  const recovered = await jobs.findOne({_id:'recurrence'});
  assert.notEqual(recovered.owner,previous.owner);
  assert.equal(recovered.failures,0);
});
test('credentialless and forged WebSocket authentication fail closed',async()=>{
  const {webSocket:ws} = await request('/realtime',{headers:{Upgrade:'websocket'}});
  ws.accept();
  const closed = wait(ws,'close');
  ws.send(JSON.stringify({token:'invalid'}));
  assert.equal((await closed).code,4001);
});
test('signed storage roundtrip, owner check and tamper rejection',async()=>{
  const worker=await login('WORKER'), admin=await login('ADMIN');
  const form = new FormData();
  form.set('file',new File(['evidence'],'sample.txt',{type:'text/plain'}));
  const encoded = new Request(base,{method:'POST',body:form});
  const upload = await request('/api/v1/files/upload',{method:'POST',headers:{
    Authorization:'Bearer '+worker.accessToken, 'Content-Type':encoded.headers.get('Content-Type')},
    body:new Uint8Array(await encoded.arrayBuffer())});
  assert.equal(upload.status,201);
  const {data}=await upload.json();
  const read = token => request('/api/v1'+data.url,{headers:{Authorization:'Bearer '+token}});
  assert.equal((await read(admin.accessToken)).status,404);
  const file = await read(worker.accessToken);
  assert.equal(file.status,200);
  assert.equal(await file.text(),'evidence');
  objects.set([...objects.keys()][0],new TextEncoder().encode('tampered').buffer);
  assert.equal((await read(worker.accessToken)).status,503);
});
test('deactivation closes two devices and prevents reconnect and refresh',async t=>{
  const first=await login('WORKER'), second=await login('WORKER'), admin=await login('ADMIN');
  const a=await socket(first.accessToken), b=await socket(second.accessToken);
  t.after(()=>{ a.close(); b.close(); });
  const closed=Promise.all([wait(a,'close'),wait(b,'close')]);
  assert.equal((await post('workforce/'+first.user.id+'/deactivate',{},admin.accessToken)).status,200);
  assert.deepEqual((await closed).map(e=>e.code),[4001,4001]);
  const {webSocket:retry}=await request('/realtime',{headers:{Upgrade:'websocket'}});
  retry.accept();
  const denied=wait(retry,'close');
  retry.send(JSON.stringify({token:first.accessToken}));
  assert.equal((await denied).code,4001);
  assert.equal((await post('auth/refresh',{refreshToken:second.refreshToken})).status,401);
});
test('budget survives successive Worker calls and ignores forged forwarding headers',async()=>{
  let status;
  for (let n=0;n<22;n++) {
    const response = await request('/api/v1/auth/login',{method:'POST',headers:{'X-Forwarded-For':'192.0.2.'+n}});
    await response.text();
    status = response.status;
    if (status===429) break;
  }
  assert.equal(status,429);
});
test('production bundle blocks access without verified egress, even with complete synthetic settings',async()=>{
  await bundle();
  const prod = new Miniflare(convertV4MiniflareOptions({
    modules:[{type:'ESModule',path:'dist/worker.mjs'}],
    compatibilityDate:'2026-12-17',compatibilityFlags:['nodejs_compat'],
    durableObjects:{WORKOS:{className:'WorkOS',useSQLite:true},BUDGET:{className:'Budget',useSQLite:true}},
    outboundService:()=>new Response(null,{status:403}),
    bindings:{
      MONGODB_URI:['mongodb+srv:', '', 'fixture.mongodb.net', ''].join('/'),MONGODB_DB_NAME:'varunvj151_db_user',
      JWT_ACCESS_SECRET:randomBytes(32).toString('hex'),JWT_REFRESH_SECRET:randomBytes(32).toString('hex'),
      STORAGE_PROVIDER:'s3',S3_ENDPOINT:'https://fixture.storage.supabase.co/storage/v1/s3',
      S3_BUCKET:'private-test',S3_REGION:'ap-south-1',S3_ACCESS_KEY_ID:randomUUID(),S3_SECRET_ACCESS_KEY:randomUUID(),
      FIREBASE_CLIENT_EMAIL:'robot@fixture.iam.gserviceaccount.com',FIREBASE_PROJECT_ID:'fixture',
      FIREBASE_PRIVATE_KEY:privateKey.export({format:'pem',type:'pkcs8'}).toString()
    }
  }));
  try {
    assert.equal((await prod.dispatchFetch(base+'/live')).status,200);
    assert.equal((await prod.dispatchFetch(base+'/health')).status,503);
    assert.equal((await prod.dispatchFetch(base+'/api/v1/tasks')).status,503);
  } finally { await prod.dispose(); }
});
