import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { createApp } from '../src/app';
import '../src/models';
import { env, corsOrigins } from '../src/config/env';
import { runCleanup, runDeadlineAndOverdueSweep, runRecurringTaskGenerator } from '../src/jobs/work';
import { active, permitted, session, type Session, type Event } from './events';
import { Pool, scope } from './database';
import { isFirebaseReady } from './firebase';

type Bindings = Omit<CloudflareEnv,'WORKOS'|'BUDGET'> & {
  WORKOS: DurableObjectNamespace<WorkOS>;
  BUDGET: DurableObjectNamespace<Budget>;
};
const shards = ['api-0','api-1'];
const server = createServer(createApp());
server.listen(8080);
const failure = (status: number, code: string) => Response.json({
  success:false, error:{code,message:'Request could not be completed'}
}, {status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff',
  'strict-transport-security':'max-age=31536000'}});
const unavailable = () => failure(503,'DEPENDENCY_UNAVAILABLE');
const test = process.env.NODE_ENV === 'test';

export class Budget extends DurableObject {
  // Synchronous SQL keeps the check and charge together across concurrent callers.
  async allow(category: string, limit: number) {
    const sql = this.ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS counts (kind TEXT PRIMARY KEY, expires INTEGER, used INTEGER)');
    const now = Date.now();
    const row = sql.exec('SELECT used,expires FROM counts WHERE kind=?',category).toArray()[0];
    const reset = !row || Number(row.expires) <= now;
    if (!reset && Number(row.used) >= limit) return false;
    sql.exec('INSERT OR REPLACE INTO counts VALUES (?,?,?)',category,
      reset ? now + env.RATE_LIMIT_WINDOW_MS : Number(row.expires), reset ? 1 : Number(row.used)+1);
    if (reset) await this.ctx.storage.setAlarm(now+env.RATE_LIMIT_WINDOW_MS);
    return true;
  }
  async alarm() {
    const sql = this.ctx.storage.sql;
    sql.exec('DELETE FROM counts WHERE expires<=?',Date.now());
    const next = sql.exec('SELECT MIN(expires) AS expiry FROM counts').one().expiry;
    if (typeof next === 'number') await this.ctx.storage.setAlarm(next);
  }
}

export class WorkOS extends DurableObject<Bindings> {
  private pool = new Pool();
  private async run<T>(action: () => Promise<T>) {
    const db = await this.pool.get();
    return scope.run({db, publish: e => {
      const message = { ...e, payload: JSON.parse(JSON.stringify(e.payload ?? null)), nonce:crypto.randomUUID() };
      for (const name of shards) {
        const delivery = this.ctx.id.equals(this.env.WORKOS.idFromName(name)) ?
          this.notify(message) : this.env.WORKOS.getByName(name).notify(message);
        this.ctx.waitUntil(delivery.catch(() => console.warn({event:'delivery_failed'})));
      }
    }},action);
  }
  async fetch(request: Request) {
    if (new URL(request.url).pathname === '/realtime') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return failure(426,'WEBSOCKET_REQUIRED');
      const [client, ws] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(ws);
      const deadline = Date.now()+10000;
      ws.serializeAttachment({ deadline });
      const next = await this.ctx.storage.getAlarm();
      if (next === null || next > deadline) await this.ctx.storage.setAlarm(deadline);
      return new Response(null,{status:101,webSocket:client});
    }
    return this.run(() => handleAsNodeRequest(8080,request));
  }
  async webSocketMessage(ws:WebSocket, frame:string|ArrayBuffer) {
    const meta = ws.deserializeAttachment();
    if (!meta?.deadline || Date.now() > meta.deadline || typeof frame !== 'string' || frame.length > 4096) {
      ws.close(1008,'Unsupported message'); return;
    }
    ws.serializeAttachment({deadline:meta.deadline, pending:true});
    if (meta.pending) { ws.close(1008,'Already authenticating'); return; }
    let identity: Session;
    try { identity = session(JSON.parse(frame).token); }
    catch { ws.close(4001,'Authentication required'); return; }
    try {
      if (!await this.run(()=>active(identity))) { ws.close(4001,'Session unavailable'); return; }
      ws.serializeAttachment({identity});
      ws.send(JSON.stringify({event:'sync:required',payload:{},nonce:crypto.randomUUID()}));
    } catch { ws.close(1011,'Unavailable'); }
  }
  async alarm() {
    let next = Infinity;
    for (const ws of this.ctx.getWebSockets()) {
      const state = ws.deserializeAttachment();
      const deadline = state?.identity?.expiry ?? state?.deadline ?? 0;
      if (deadline <= Date.now()) ws.close(4001,'Session expired');
      else next = Math.min(next,deadline);
    }
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
  }
  async notify(e:Event & {nonce:string}) {
    for (const ws of this.ctx.getWebSockets()) {
      const s:Session|undefined = ws.deserializeAttachment()?.identity;
      if (!s) continue;
      if (e.kind === 'revoke') {
        if (s.id === e.ids[0] && (!e.sid || e.sid === s.sid)) ws.close(4001,'Session revoked');
        continue;
      }
      if (e.kind === 'user' && !e.ids.includes(s.id)) continue;
      try {
        await this.run(async () => {
          if (!await permitted(s,e)) return;
          if (!await active(s) || s.expiry <= Date.now()) { ws.close(4001,'Session invalid'); return; }
          ws.send(JSON.stringify({event:e.event,payload:e.payload,nonce:e.nonce}));
        });
      } catch { ws.close(1011,'Authorization unavailable'); }
    }
  }
  async jobs(time:number) {
    await this.run(async () => {
      // Every tick can recover a missed hour. MongoDB skips successful windows.
      const quarter = new Date(time - time % 900000);
      const hour = new Date(time - time % 3600000);
      const work = [() => runDeadlineAndOverdueSweep(quarter), () => runCleanup(quarter),
        () => runRecurringTaskGenerator(hour)];
      let failed = false;
      for (const job of work) {
        try { await job(); } catch { failed = true; }
      }
      if (failed) throw Error('Scheduled work incomplete');
    });
  }
}

export default {
  async fetch(request, bindings) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:') return failure(400,'HTTPS_REQUIRED');
    const origin = request.headers.get('Origin');
    if (origin && !corsOrigins.includes(origin) && origin !== url.origin) return failure(403,'CORS_DENIED');
    if (url.pathname === '/live') return Response.json({running:true},{headers:{
      'cache-control':'no-store','x-content-type-options':'nosniff','strict-transport-security':'max-age=31536000'
    }});
    if (!url.pathname.startsWith('/api/v1/') && !['/health','/realtime'].includes(url.pathname)) return failure(404,'NOT_FOUND');
    if (url.pathname === '/realtime' && url.search) return failure(400,'INVALID_QUERY');
    if (!test && (!isFirebaseReady() || process.env.ATLAS_NETWORK_VERIFIED !== 'restricted-egress-v1')) return unavailable();
    if (request.body) {
      const size = Number(request.headers.get('Content-Length') ?? NaN);
      const max = url.pathname.startsWith('/api/v1/files/upload') ? 9*1024*1024 : 1024*1024;
      if (!Number.isSafeInteger(size) || size < 0) return failure(411,'LENGTH_REQUIRED');
      if (size > max) return failure(413,'TOO_LARGE');
    }
    try {
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return unavailable();
      const key = createHmac('sha256',env.JWT_ACCESS_SECRET).update('ip-budget:'+ip).digest();
      const budget = bindings.BUDGET.getByName(key.toString('hex'));
      const category = url.pathname === '/realtime' ? 'realtime' :
        /^\/api\/v1\/auth\/login\/?$/i.test(url.pathname) ? 'login' :
        /^\/api\/v1\/auth\/refresh\/?$/i.test(url.pathname) ? 'refresh' : 'api';
      const limit = category === 'api' ? env.RATE_LIMIT_MAX :
        env.AUTH_RATE_LIMIT_MAX * (category === 'login' ? 1 : 3);
      if (!await budget.allow(category,limit))
        return failure(429,'RATE_LIMITED');
      const headers = new Headers(request.headers);
      headers.delete('forwarded');
      headers.set('X-Forwarded-For',ip);
      headers.set('X-Forwarded-Proto','https');
      const shard = bindings.WORKOS.getByName(shards[key[0] % shards.length]);
      const signal = AbortSignal.timeout(60000);
      try {
        return await shard.fetch(new Request(request,{headers,signal}));
      } catch (error) {
        if (signal.aborted) return failure(504,'REQUEST_TIMEOUT');
        throw error;
      }
    } catch { console.error({event:'request_unavailable'}); return unavailable(); }
  },
  async scheduled(event, bindings) {
    if (!test && !isFirebaseReady()) throw Error('Missing messaging configuration');
    await bindings.WORKOS.getByName(shards[0]).jobs(event.scheduledTime);
  }
} satisfies ExportedHandler<Bindings>;
