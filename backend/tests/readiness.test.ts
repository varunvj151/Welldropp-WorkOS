import { readdirSync, readFileSync } from 'fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { once } from 'events';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { fixture } from './fixture';
import { Dataset, ModelRegistry, Notification, ResearchExperiment, ScoreLedger, StoredObject, Task, TaskSubmission, User } from '../src/models';
import { env } from '../src/config/env';
import { disconnectDatabase } from '../src/config/database';
import { JobLease, runCleanup, runClaimed, runDeadlineAndOverdueSweep, runRecurringTaskGenerator } from '../src/jobs/scheduler';
import { emitToUser } from '../src/realtime/socket';
import * as storage from '../src/config/storage';

let f: Awaited<ReturnType<typeof fixture>>;
beforeAll(async () => { f = await fixture(8); });
afterAll(async () => { await f?.close(); });
const submit = (id: string, key: string, attachments: object[] = []) =>
  f.post(1, '/tasks/' + id + '/submit', { summary: 'Finished task', idempotencyKey: key, attachments });
const review = (id: string, decision = 'APPROVE') =>
  f.post(0, '/tasks/' + id + '/review', { decision, qualityRating: decision === 'APPROVE' ? 'EXCELLENT' : 'NOT_ACCEPTED' });

it('limits dependency details to visible tasks and keeps private IDs out of worker lists', async () => {
  const hidden = await f.task(8, { title: 'Restricted dependency' });
  const visible = await f.task(8, { reviewerId: f.users[7]._id });
  const parent = await f.task(7, { dependencyIds: [hidden._id, visible._id] });
  const detail = async (who: number) => (await f.api(who, '/tasks/' + parent.id).expect(200)).body.data.task;
  expect((await detail(7)).dependencyIds.map((d: {_id:string}) => d._id)).toEqual([visible.id]);
  expect((await detail(0)).dependencyIds).toHaveLength(2);
  const list = await f.api(7, '/tasks?search=' + parent.taskId).expect(200);
  expect(list.body.data.items[0].id).toBe(parent.id);
  expect(JSON.stringify(list.body)).not.toContain(hidden.id);
});

it('matches overdue dashboard assignments without exposing unrelated or protected work', async () => {
  const opts = { title: 'Due filter check', overdueAlertSent: true, deadline: new Date(Date.now() - 60000) };
  const due = await f.task(7, opts);
  const review = await f.task(8, { ...opts, reviewerId: f.users[7]._id });
  await f.task(8, opts);
  await f.task(7, { ...opts, isApprovedLeaveProtected: true });
  await f.task(7, { ...opts, status: 'BLOCKED' });
  const path = '/tasks?overdue=true&search=Due%20filter';
  const ids = async (query: string) => (await f.api(7, query).expect(200)).body.data.items
    .map((row: {id:string}) => row.id).sort();
  expect(await ids(path)).toEqual([due.id, review.id].sort());
  expect(await ids(path + '&assignedOnly=true')).toEqual([due.id]);
});

it.each([2,5,10])('serializes %i concurrent retries and preserves one pending row', async n => {
  const t = await f.task();
  const key = randomUUID();
  const results = await Promise.all(Array.from({ length: n }, () => submit(t.id, key)));
  expect(results.filter(r => r.status === 201)).toHaveLength(1);
  expect(results.filter(r => r.status === 200)).toHaveLength(n - 1);
  expect(await TaskSubmission.countDocuments({ taskId: t._id, status: 'PENDING_REVIEW' })).toBe(1);
  expect((await Task.findById(t.id))?.status).toBe('SUBMITTED_FOR_REVIEW');
});

it('serializes independent keys, rejection, resubmission and concurrent approval with one award', async () => {
  const t = await f.task();
  const attempts = await Promise.all(Array.from({length: 10}, () => submit(t.id, randomUUID())));
  expect(attempts.filter(r => r.status === 201)).toHaveLength(1);
  expect(attempts.filter(r => r.status === 409)).toHaveLength(9);
  expect((await review(t.id, 'REJECT')).status).toBe(200);
  expect((await submit(t.id, randomUUID())).status).toBe(201);
  const results = await Promise.all([review(t.id), review(t.id), submit(t.id, randomUUID())]);
  expect(results.map(r => r.status).sort()).toEqual([200,409,409]);
  expect(await TaskSubmission.countDocuments({ taskId: t._id, status: 'PENDING_REVIEW' })).toBe(0);
  expect(await TaskSubmission.countDocuments({ taskId: t._id })).toBe(2);
  expect(await ScoreLedger.countDocuments({ taskId: t._id })).toBe(1);
  expect((await User.findById(f.users[1]._id))?.totalPoints).toBe(55);
  expect((await submit(t.id, randomUUID())).status).toBe(409);
});

it('protects pending state from racing progress writes and stale decisions', async () => {
  const t = await f.task();
  const progress = () => f.api(1, '/tasks/' + t.id + '/progress','patch').send({ progress: 20, status: 'IN_PROGRESS' });
  const [submission] = await Promise.all([submit(t.id, randomUUID()), progress(), progress()]);
  expect(submission.status).toBe(201);
  expect((await progress()).status).toBe(409);
  expect((await f.post(0, '/tasks/' + t.id + '/review', { decision: 'REJECT', submissionId: f.users[0].id })).status).toBe(409);
  expect((await Task.findById(t.id))?.status).toBe('SUBMITTED_FOR_REVIEW');
  expect(await TaskSubmission.countDocuments({ taskId: t._id })).toBe(1);
});

it('checks membership for research, datasets, linked models and comparison', async () => {
  const projectId = f.project.id;
  const exp = await f.post(1, '/research', { projectId, title: 'Synthetic research' });
  expect(exp.status).toBe(201);
  expect((await f.api(2, '/research?projectId=' + projectId)).status).toBe(403);
  expect((await f.api(2, '/research/' + exp.body.data.id)).status).toBe(404);
  expect((await f.api(1, '/research/' + exp.body.data.id,'patch').send({ projectId: f.users[0].id })).status).toBe(403);
  const ds = await f.post(1, '/visionlab/datasets', { projectId, name: 'Test data' });
  expect(ds.status).toBe(201);
  expect((await f.post(2, '/visionlab/datasets', { projectId, name: 'Test data' })).status).toBe(403);
  expect((await f.api(2, '/visionlab/datasets?projectId=' + projectId)).status).toBe(403);
  expect((await f.post(2, '/visionlab/datasets/' + ds.body.data.id + '/versions', { version: 'v1', sampleCount: 1 })).status).toBe(404);
  const model = { name: 'Synthetic', architecture: 'Test', projectId };
  expect((await f.post(1, '/visionlab/models', { ...model, datasetId: f.users[0].id })).status).toBe(400);
  expect((await f.post(1, '/visionlab/models', model)).status).toBe(201);
  expect((await f.api(2, '/visionlab/compare')).body.data).toEqual([]);
  expect((await f.api(0, '/visionlab/compare')).body.data).toHaveLength(1);
  expect(await ModelRegistry.countDocuments()).toBe(1);
  expect(await Dataset.countDocuments()).toBe(1);
  expect(await ResearchExperiment.countDocuments({ projectId })).toBe(1);
});

it('denies employee, approval, report, mention and task scope violations', async () => {
  const t = await f.task();
  expect((await f.post(2, '/workforce/' + f.users[1].id + '/deactivate')).status).toBe(403);
  expect((await f.api(2,'/reports/audit-logs')).status).toBe(403);
  expect((await f.post(1, '/tasks/' + t.id + '/review')).status).toBe(403);
  expect((await f.post(2, '/tasks/' + t.id + '/submit', {summary:'Other worker'})).status).toBe(403);
  expect((await f.post(1, '/tasks/' + t.id + '/comments', {body:'private',mentionUserIds:[f.users[2].id]})).status).toBe(403);
  expect(await TaskSubmission.countDocuments({taskId:t.id})).toBe(0);
});

const upload = () => f.api(1, '/files/upload', 'post').attach('file', Buffer.from('private evidence'), 'note.txt');
it('requires authentication, ownership and task access for evidence', async () => {
  expect((await request(f.origin).post('/api/v1/files/upload')).status).toBe(401);
  const up = await upload();
  expect(up.status).toBe(201);
  const file = up.body.data;
  const url = file.url;
  expect((await request(f.origin).get('/api/v1'+url)).status).toBe(401);
  expect((await f.api(2,url)).status).toBe(404);
  expect((await f.api(1,url)).body.toString()).toBe('private evidence');
  const t = await f.task();
  expect((await submit(t.id, randomUUID(), [{...file, name:'spoof.txt'}])).status).toBe(201);
  const record = await TaskSubmission.findOne({taskId:t.id});
  expect(record?.attachments[0].name).toBe('note.txt');
  expect((await f.api(0,url)).status).toBe(200);
  expect((await f.api(2,url)).status).toBe(404);
  const other = await f.task(2);
  expect((await f.post(2,'/tasks/'+other.id+'/submit',{summary:'Testing work',attachments:[{...file,name:'note.txt'}]})).status).toBe(404);
  expect((await Task.findById(other.id))?.status).toBe('ASSIGNED');
});

it.each(['https://example.invalid/a','http://127.0.0.1/file','file:///a','//evil.invalid','/files/download/../file'])('rejects untrusted reference %s', async url => {
  const task = await f.task();
  expect((await submit(task.id, randomUUID(), [{ name:'a.txt', url, mimeType:'text/plain',sizeBytes:1 }])).status).toBe(400);
  expect(await TaskSubmission.countDocuments({ taskId: task.id })).toBe(0);
});

it('rejects disguised and oversized uploads', async () => {
  const send = (data: Buffer, name: string) => f.api(1, '/files/upload','post').attach('file', data, name);
  expect((await send(Buffer.from('text'), 'image.png')).status).toBe(400);
  expect((await send(Buffer.from('text'), 'script.exe')).status).toBe(400);
  expect((await send(Buffer.alloc(env.MAX_UPLOAD_SIZE_MB*1024*1024+1),'large.txt')).status).toBe(400);
});

it('compensates partial writes and retains failed cleanup for retry', async () => {
  const put = vi.spyOn(storage,'storeFile').mockResolvedValueOnce().mockRejectedValueOnce(new Error('Interrupted'));
  const del = vi.spyOn(storage,'removeStoredFile').mockRejectedValue(new Error('Unavailable'));
  try {
    const r = await f.api(1,'/files/upload-multiple','post').attach('files',Buffer.from('one'),'1.txt').attach('files',Buffer.from('two'),'2.txt');
    expect(r.status).toBe(503);
    expect(await StoredObject.countDocuments({status:'cleanup'})).toBe(2);
    expect(del).toHaveBeenCalledTimes(2);
    del.mockResolvedValue(undefined);
    await runCleanup();
    await runCleanup();
    expect(del).toHaveBeenCalledTimes(4);
    expect(await StoredObject.countDocuments({status:'removed'})).toBe(2);
  } finally { put.mockRestore(); del.mockRestore(); }
});

it('authenticates multiple sockets, restricts rooms and revokes on logout', async () => {
  const login = await f.login(3);
  const a = f.socket(login.accessToken), b = f.socket(f.tokens[2]);
  const connected = Promise.all([once(a,'connect'), once(b,'connect')]);
  a.connect(); b.connect(); await connected;
  for (const event of ['subscribe:user','subscribe:project','subscribe:team','unknown']) {
    const response = await a.timeout(2000).emitWithAck(event, f.project.id);
    expect(response.ok).toBe(false);
  }
  const received = once(a,'private');
  emitToUser(f.users[3].id,'private',{ok:true});
  expect((await received)[0].ok).toBe(true);
  const closed = once(a,'disconnect');
  expect((await f.post(login.accessToken,'/auth/logout')).status).toBe(200);
  await closed;
  expect(b.connected).toBe(true);
  expect((await f.api(login.accessToken,'/tasks')).status).toBe(401);
  const denied = once(a,'connect_error'); a.connect(); await denied;
  a.close(); b.close();
});

it('blocks expired, malformed and temporary-password socket sessions', async () => {
  const expired = jwt.sign({sub:f.users[4].id,type:'access',...f.claims(4)},env.JWT_ACCESS_SECRET,{
    issuer:'welldropp-workos', audience:'welldropp-workos-mobile', expiresIn:-1,
  });
  await User.updateOne({_id:f.users[4]._id},{mustChangePassword:true});
  for (const value of [expired,'malformed',f.tokens[4]]) {
    const s = f.socket(value); const denied = once(s,'connect_error'); s.connect(); await denied; s.close();
    expect((await f.api(value,'/tasks')).status).toBe(value === f.tokens[4] ? 403 : 401);
  }
});

it('keeps one session on rotation and rechecks reconnects and live expiry', async () => {
  const login = await f.login(8);
  const client = f.socket(login.accessToken);
  const connected = once(client,'connect'); client.connect(); await connected;
  const rotated = await request(f.origin).post('/api/v1/auth/refresh').send({ refreshToken: login.refreshToken });
  expect(rotated.status).toBe(200);
  const received = once(client, 'probe');
  emitToUser(f.users[8].id, 'probe', {});
  await received;
  const closed = once(client, 'disconnect'); client.io.engine.close(); await closed;
  client.auth = { token: rotated.body.data.accessToken };
  const reconnect = once(client, 'connect'); client.connect(); await reconnect;
  client.close();
  const short = jwt.sign({sub:f.users[8].id,type:'access',...f.claims(8)},env.JWT_ACCESS_SECRET,{
    issuer:'welldropp-workos', audience:'welldropp-workos-mobile', expiresIn:2,
  });
  const temp = f.socket(short);
  const ready = once(temp, 'connect'); temp.connect(); await ready;
  await once(temp, 'disconnect');
  const denied = once(temp,'connect_error'); temp.connect(); await denied; temp.close();
});

it('withdraws mirrored project membership and blocks stale room delivery', async () => {
  const path = '/projects/' + f.project.id;
  const update = (ids: string[]) => f.api(0, path, 'patch').send({ contributorIds: ids });
  expect((await update([f.users[1].id,f.users[2].id])).status).toBe(200);
  expect((await f.api(2,path)).status).toBe(200);
  const s = f.socket(f.tokens[2]);
  const ready = once(s,'connect'); s.connect(); await ready;
  expect((await s.timeout(2000).emitWithAck('subscribe:project',f.project.id)).ok).toBe(true);
  const changed = vi.fn(); s.on('project:updated',changed);
  expect((await update([f.users[1].id])).status).toBe(200);
  expect([403,404]).toContain((await f.api(2,path)).status);
  expect((await s.timeout(2000).emitWithAck('subscribe:project',f.project.id)).ok).toBe(false);
  await new Promise(resolve=>setTimeout(resolve,100));
  expect(changed).not.toHaveBeenCalled(); s.close();
});

it('disconnects a deactivated account and denies a fresh connection', async () => {
  const socket = f.socket(f.tokens[5]);
  const ready = once(socket,'connect'); socket.connect(); await ready;
  const closed = once(socket,'disconnect');
  expect((await f.post(0,'/workforce/'+f.users[5].id+'/deactivate')).status).toBe(200);
  await closed;
  expect(socket.connected).toBe(false);
  const denied = once(socket,'connect_error'); socket.connect(); await denied; socket.close();
});

it('consumes refresh once and revokes the family on concurrent reuse', async () => {
  const pair = await f.login(6);
  const s = f.socket(pair.accessToken);
  const ready = once(s,'connect'); s.connect(); await ready;
  const closed = once(s,'disconnect');
  const rotate = () => request(f.origin).post('/api/v1/auth/refresh').send({refreshToken:pair.refreshToken});
  const results = await Promise.all([rotate(),rotate()]);
  expect(results.map(r=>r.status).sort()).toEqual([200,401]);
  await closed; s.close();
  expect((await f.api(results.find(r=>r.status===200)!.body.data.accessToken,'/tasks')).status).toBe(401);
  expect((await User.findById(f.users[6].id).select('+refreshTokens'))?.refreshTokens).toHaveLength(0);
});

it('recovers expired leases, serializes overlapping jobs and persists retry state', async () => {
  await JobLease.create({_id:'test',until:new Date(0)});
  let calls = 0;
  const work = async () => { calls++; await new Promise(resolve=>setTimeout(resolve,150)); };
  await Promise.all([runClaimed('test',work),runClaimed('test',work)]);
  expect(calls).toBe(1);
  for (let i=0;i<2;i++) await expect(runClaimed('test',async()=>{throw new Error('retry');})).rejects.toThrow('retry');
  expect((await JobLease.findById('test'))?.failures).toBe(2);
  await runClaimed('test',work);
  expect((await JobLease.findById('test'))?.failures).toBe(0);
});

it('recovers missed recurrence and reminders after database reconnect without duplicate effects', async () => {
  const t = await f.task(7,{deadline:new Date(Date.now()-10000),recurrence:{
    enabled:true,frequency:'DAILY',interval:1,nextRunAt:new Date(Date.now()-3600000),
  }});
  await disconnectDatabase();
  expect((await request(f.origin).get('/live')).status).toBe(200);
  expect((await request(f.origin).get('/health')).status).toBe(503);
  await expect(runRecurringTaskGenerator()).rejects.toThrow();
  await f.reconnect();
  await Promise.all([runRecurringTaskGenerator(),runRecurringTaskGenerator()]);
  await runRecurringTaskGenerator();
  expect(await Task.countDocuments({parentTemplateTaskId:t._id})).toBe(1);
  await runDeadlineAndOverdueSweep();
  await runDeadlineAndOverdueSweep();
  expect(await Notification.countDocuments({userId:f.users[7]._id,type:'TASK_OVERDUE'})).toBe(1);
  expect((await Task.findById(t.id))?.overdueAlertSent).toBe(true);
  expect((await JobLease.findById('test'))?.lastSuccess).toBeTruthy();
});

it('rejects anonymous requests across all protected API routes and workers on every ADMIN route', async () => {
  let protectedCount = 0, adminCount = 0;
  for (const module of readdirSync('src/modules')) {
    const dir = 'src/modules/' + module;
    for (const file of readdirSync(dir).filter(name => name.endsWith('.routes.ts'))) {
      const source = readFileSync(dir + '/' + file, 'utf8');
      for (const route of source.split('router.').slice(1)) {
        const match = /^(get|post|patch|put|delete)\(\s*'([^']+)'/.exec(route);
        if (!match) continue;
        const [,verb,raw] = match;
        if (module === 'auth' && ['/login','/refresh'].includes(raw)) continue;
        const path = '/' + module + raw.replace(/:[a-zA-Z]+\??/g, f.users[1].id);
        const method = verb as 'get'|'post'|'patch'|'delete';
        const guest = await request(f.origin)[method]('/api/v1' + path);
        expect(guest.status, verb + ' ' + path).toBe(401);
        protectedCount++;
        if (route.split('asyncHandler')[0].includes('requireAdmin')) {
          expect((await f.api(1,path,method)).status, path).toBe(403);
          adminCount++;
        }
      }
    }
  }
  expect(protectedCount).toBe(96);
  expect(adminCount).toBe(43);
});

it('rejects out-of-scope author and annotation identities and unsafe link metadata', async () => {
  const projectId = f.project.id;
  expect((await f.post(1,'/research',{projectId,title:'Private',authorIds:[f.users[8].id]})).status).toBe(403);
  const ds = await f.post(1,'/visionlab/datasets',{projectId,name:'Private'});
  expect((await f.post(1,'/visionlab/datasets/'+ds.body.data.id+'/annotations',
    {batchName:'batch',totalItems:1,assigneeId:f.users[8].id})).status).toBe(403);
  const task = await f.task();
  for (const link of ['file:///local','https://127.0.0.1','http://example.invalid']) {
    expect((await f.post(1,'/tasks/'+task.id+'/submit',{summary:'Proof of work',evidenceLinks:[link]})).status).toBe(400);
  }
  expect((await f.post(1,'/tasks/'+task.id+'/submit',
    {summary:'Proof of work',evidenceLinks:['https://example.invalid/work']})).status).toBe(201);
  expect((await f.api(1,'/tasks?search=%5B')).status).toBe(200);
});

it('suspends project access, subscriptions and team announcements when a team is disabled', async () => {
  const team = await f.post(0,'/teams',{code:'TEST',name:'Synthetic team',leadUserId:f.users[8].id});
  expect(team.status).toBe(201);
  const id = team.body.data.id;
  const project = '/projects/' + f.project.id;
  expect((await f.api(0,project,'patch').send({assignedTeamIds:[id]})).status).toBe(200);
  expect((await f.api(8,project)).status).toBe(200);
  const client = f.socket(f.tokens[8]);
  const ready = once(client,'connect'); client.connect(); await ready;
  expect((await client.timeout(2000).emitWithAck('subscribe:team',id)).ok).toBe(true);
  expect((await f.api(0,'/teams/'+id,'patch').send({active:false})).status).toBe(200);
  expect([403,404]).toContain((await f.api(8,project)).status);
  expect((await client.timeout(2000).emitWithAck('subscribe:team',id)).ok).toBe(false);
  const bulletin = {title:'Disabled team',body:'Internal notice',audience:'TEAMS',targetTeamIds:[id]};
  expect((await f.post(0,'/announcements',bulletin)).status).toBe(201);
  expect(await Notification.countDocuments({userId:f.users[8].id,type:'ANNOUNCEMENT'})).toBe(0);
  client.close();
});

it('blocks self-review and changed payloads under an existing retry key', async () => {
  const task = await f.task();
  const path = '/tasks/' + task.id + '/submit';
  const idempotencyKey = randomUUID();
  expect((await f.post(0,path,{summary:'Admin submitted',idempotencyKey})).status).toBe(201);
  expect((await f.post(0,path,{summary:'Different payload',idempotencyKey})).status).toBe(409);
  expect((await review(task.id)).status).toBe(403);
  expect(await TaskSubmission.countDocuments({taskId:task._id,status:'PENDING_REVIEW'})).toBe(1);
  expect(await ScoreLedger.countDocuments({taskId:task._id})).toBe(0);
});
