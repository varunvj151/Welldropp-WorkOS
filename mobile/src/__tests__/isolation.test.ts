import { fetch as expoFetch } from 'expo/fetch';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io } from 'socket.io-client';
import { apiRequest, downloadAttachment, refreshAccessToken, API_BASE_URL } from '../services/api';
import { clearTokens, getAccessToken, getRefreshToken, saveTokens } from '../services/authStorage';
import { screenAccess, setSessionOwner } from '../services/session';
import { cacheData, getCachedData, getOfflineQueue, enqueueMutation, flushOfflineQueue } from '../services/offlineQueue';
import { connectSocket, disconnectSocket } from '../services/socket';
import { validateEndpoints, workerOrigin, releaseOrigin } from '../../endpoints';
import { WorkerSocket } from '../services/workerSocket';

jest.mock('expo/fetch', () => ({fetch:jest.fn()}));
jest.mock('expo-constants', () => ({expoConfig:{extra:{}}}));
jest.mock('socket.io-client', () => ({io:jest.fn()}));
jest.mock('expo-secure-store', () => {
  const values = new Map();
  return {
    getItemAsync: async (k:string)=>values.get(k) ?? null,
    setItemAsync: async (k:string,v:string)=>values.set(k,v),
    deleteItemAsync: async (k:string)=>values.delete(k),
  };
});
jest.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map();
  return {
    getItem: async (k:string)=>values.get(k) ?? null,
    setItem: async (k:string,v:string)=>values.set(k,v),
    clear: async ()=>values.clear(),
  };
});
const send = expoFetch as jest.Mock;
const response = (status:number, data:object={}) => ({
  status,ok:status===200,json:async()=>({data}),arrayBuffer:async()=>new ArrayBuffer(2),
});
const queued = () => enqueueMutation({
  endpoint:'/tasks/012345678901234567890abc/submit',method:'POST',body:{summary:'Offline work'},
  description:'test',idempotencyKey:'stable-key',
});
async function login(id:string) {
  setSessionOwner(id);
  await saveTokens(id+'-access',id+'-refresh');
}
beforeEach(async () => {
  send.mockReset();
  await AsyncStorage.clear();
  await login('first');
});
afterEach(()=>{ disconnectSocket(); jest.useRealTimers(); });
it('isolates account caches and pending work through logout and return', async()=>{
  await cacheData('tasks',['mine']);
  await queued();
  setSessionOwner();
  await clearTokens();
  expect(await getAccessToken()).toBeNull();
  expect(await getCachedData('tasks')).toBeNull();
  await login('second');
  expect(await getCachedData('tasks')).toBeNull();
  expect(await getOfflineQueue()).toHaveLength(0);
  await flushOfflineQueue();
  expect(send).not.toHaveBeenCalled();
  await login('first');
  expect((await getCachedData('tasks'))?.data).toEqual(['mine']);
  expect(await getOfflineQueue()).toHaveLength(1);
  send.mockResolvedValue(response(200));
  await Promise.all([flushOfflineQueue(),flushOfflineQueue()]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await getOfflineQueue()).toHaveLength(0);
});
it('prevents a queued refresh from overwriting a subsequent account',async()=>{
  const old = saveTokens('obsolete-access','obsolete-refresh');
  const rejected = expect(old).rejects.toThrow('Account changed');
  await login('second');
  await rejected;
  expect(await getAccessToken()).toBe('second-access');
  expect(await getRefreshToken()).toBe('second-refresh');
});
it('keeps ambiguous legacy items isolated', async()=>{
  await AsyncStorage.setItem('@welldropp/offline_queue_v1','[{}]');
  await flushOfflineQueue();
  expect(send).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('@welldropp/offline_queue_v1')).toBe('[{}]');
});
it('retries interrupted writes with the original key only on synchronization',async()=>{
  await Promise.all([queued(),queued()]);
  send.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(response(200));
  expect((await flushOfflineQueue()).failed).toBe(1);
  expect((await getOfflineQueue())[0].retries).toBe(1);
  expect((await flushOfflineQueue()).synced).toBe(1);
  expect(send.mock.calls[0][1].body).toBe(send.mock.calls[1][1].body);
});
it('stops replay when the session changes in flight',async()=>{
  await queued();
  send.mockImplementationOnce(async()=>{ await login('second'); return response(401); });
  await expect(flushOfflineQueue()).rejects.toThrow('Account changed');
  expect(send).toHaveBeenCalledTimes(1);
  expect(await getOfflineQueue()).toHaveLength(0);
  await login('first');
  expect(await getOfflineQueue()).toHaveLength(1);
});
const revoked = () => ({status:401,ok:false,json:async()=>({error:{code:'SESSION_REVOKED'}})});
it('never replays a revoked session against the refresh endpoint', async()=>{
  send.mockResolvedValueOnce(revoked());
  await expect(apiRequest('/auth/me')).rejects.toMatchObject({code:'SESSION_REVOKED'});
  expect(send).toHaveBeenCalledTimes(1);
  expect(await getRefreshToken()).toBeNull();
});
it('preserves newer credentials when a delayed revocation arrives', async()=>{
  send.mockImplementationOnce(async()=>{await saveTokens('new','next');return revoked();});
  await expect(apiRequest('/auth/me')).rejects.toMatchObject({code:'SESSION_REVOKED'});
  expect(await getRefreshToken()).toBe('next');
});
it('checks HTTP session state after WSS rejection and stops reconnecting on revocation', async()=>{
  jest.useFakeTimers();
  const original = global.WebSocket;
  const ws:any={close:jest.fn()};
  global.WebSocket=jest.fn(()=>ws) as any;
  const client=new WorkerSocket(workerOrigin);
  try {
    await jest.advanceTimersByTimeAsync(1);
    send.mockResolvedValueOnce(revoked());
    ws.onclose({code:4001});
    await jest.advanceTimersByTimeAsync(35000);
    expect(send.mock.calls.map(args=>args[0])).toEqual([API_BASE_URL+'/auth/me']);
    expect(global.WebSocket).toHaveBeenCalledTimes(1);
    expect(await getRefreshToken()).toBeNull();
  } finally { client.disconnect(); global.WebSocket=original; }
});
it('restores a session through one refresh and retries authorization',async()=>{
  send.mockResolvedValueOnce(response(401)).mockResolvedValueOnce(response(200,{
    accessToken:'rotated', refreshToken:'renewed',
  })).mockResolvedValueOnce(response(200,{ok:true}));
  expect(await apiRequest('/auth/me')).toEqual({ok:true});
  expect((await getAccessToken())==='rotated').toBe(true);
  expect((await getRefreshToken())==='renewed').toBe(true);
});
it('retains credentials on transient refresh failure and clears them on confirmed revocation',async()=>{
  send.mockResolvedValueOnce(response(503)).mockResolvedValueOnce(response(401));
  await expect(refreshAccessToken()).rejects.toThrow();
  expect(Boolean(await getRefreshToken())).toBe(true);
  await refreshAccessToken();
  expect(await getRefreshToken()).toBeNull();
  expect(await refreshAccessToken()).toBeNull();
  await login('second');
  send.mockResolvedValueOnce(response(200,{accessToken:'new',refreshToken:'next'}));
  expect(Boolean(await refreshAccessToken())).toBe(true);
});
it('retries safe reads after a cold start',async()=>{
  send.mockResolvedValueOnce(response(503)).mockResolvedValueOnce(response(200,{ok:true}));
  expect(await apiRequest('/tasks')).toEqual({ok:true});
  expect(send).toHaveBeenCalledTimes(2);
});
it.each(['https://outside.invalid/file','http://10.0.2.2/a','//evil.invalid','file:///a','/files/download/../admin',
  'http://[::1]/files/download/012345678901234567890abc','/files/download/012345678901234567890abc?redirect=x'])(
  'refuses attachment URL %s before reading credentials or sending requests',async reference=>{
    await expect(downloadAttachment(reference)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
it.each(['https://untrusted.invalid','http://127.0.0.1'])('blocks redirects to %s',async destination=>{
  send.mockResolvedValueOnce({...response(302),url:destination});
  const path='/files/download/012345678901234567890abc';
  await expect(downloadAttachment(path)).rejects.toThrow('redirect');
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toBe(API_BASE_URL+path);
  expect(send.mock.calls[0][1].redirect).toBe('error');
});
it('accepts trusted opaque evidence references',async()=>{
  send.mockResolvedValueOnce(response(200));
  expect((await downloadAttachment('/files/download/012345678901234567890abc')).byteLength).toBe(2);
});
it('rejects insecure release hosts and mixed origins',()=>{
  const origin=releaseOrigin;
  for (const host of ['https://synthetic.onrender.com',origin+'.invalid','https://other.varunvj151.workers.dev'])
    expect(()=>validateEndpoints(host+'/api/v1',host)).toThrow();
  expect(()=>validateEndpoints(origin+'/api/v1',origin)).not.toThrow();
  for (const host of ['http://localhost','https://10.0.2.2','https://192.168.0.10','http://synthetic.onrender.com','https://synthetic.onrender.com@other.invalid'])
    expect(()=>validateEndpoints(host+'/api/v1',host)).toThrow();
  expect(()=>validateEndpoints(origin+'/api/v1','https://other.onrender.com')).toThrow();
});
it('uses WSS, deduplicates events, reconnects with rotated tokens and ignores a prior session',async()=>{
  jest.useFakeTimers();
  const original = global.WebSocket;
  const created: any[] = [];
  global.WebSocket = jest.fn((url:string)=>{
    const client={url,send:jest.fn(),close:jest.fn()};
    created.push(client);
    return client;
  }) as any;
  const client = new WorkerSocket(workerOrigin);
  try {
    const task=jest.fn(), sync=jest.fn();
    client.on('task:updated',task);
    client.on('sync:required',sync);
    await jest.advanceTimersByTimeAsync(1);
    const [a]=created;
    expect(a.url).toBe(workerOrigin.replace('https:', 'wss:')+'/realtime');
    a.onopen();
    expect(JSON.parse(a.send.mock.calls[0][0]).token==='first-access').toBe(true);
    const frame=(event:string,nonce:string)=>({data:JSON.stringify({event,nonce,payload:{}})});
    a.onmessage(frame('sync:required','1'));
    a.onmessage(frame('task:updated','2'));
    a.onmessage(frame('task:updated','2'));
    await saveTokens('rotated','next');
    a.onclose({code:1006});
    await jest.advanceTimersByTimeAsync(2100);
    const b=created[1];
    b.onopen();
    expect(JSON.parse(b.send.mock.calls[0][0]).token==='rotated').toBe(true);
    b.onmessage(frame('sync:required','3'));
    await login('second');
    b.onmessage(frame('task:updated','4'));
    expect(task).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledTimes(2);
  } finally { client.disconnect(); global.WebSocket=original; }
});
it('uses new credentials on reconnect and rejects callbacks from the prior user',async()=>{
  const sock={on:jest.fn(),off:jest.fn(),disconnect:jest.fn()};
  (io as jest.Mock).mockReturnValue(sock);
  await connectSocket();
  const auth=(io as jest.Mock).mock.calls[0][1].auth;
  await saveTokens('rotated','next');
  const read=()=>new Promise<{token:string|null}>(resolve=>auth(resolve));
  expect((await read()).token==='rotated').toBe(true);
  await login('second');
  expect((await read()).token).toBeNull();
});

it('removes the generated release debug signer and fails closed on template drift', () => {
  const { secureGradle } = require('../../plugins/secureAndroid');
  const source = 'buildTypes { debug { signingConfig signingConfigs.debug } release { signingConfig signingConfigs.debug } }';
  const guarded = secureGradle(source);
  expect(guarded).toContain('release { signingConfig null');
  expect(guarded).toContain('preReleaseBuild');
  expect(guarded).toContain('-DCMAKE_OBJECT_PATH_MAX=250');
    expect(guarded).toContain('System.getenv("WORKOS_RELEASE_STORE")');
    expect(guarded).toContain('store.canonicalFile.toPath().startsWith(repo)');
    expect(guarded).toContain('signing.name != "workosRelease"');
    expect(guarded).toContain('equalsIgnoreCase("androiddebugkey")');
  expect(secureGradle(guarded)).toBe(guarded);
  expect(()=>secureGradle('unknown')).toThrow();
});

it('keeps a pending submission if the successful response body was interrupted', async () => {
  await queued();
  send.mockResolvedValueOnce({status:201,ok:true,json:async()=>{throw new Error('truncated');}});
  expect((await flushOfflineQueue()).failed).toBe(1);
  expect((await getOfflineQueue())[0].lastError).toBe('INCOMPLETE_RESPONSE');
  send.mockResolvedValueOnce(response(200));
  expect((await flushOfflineQueue()).synced).toBe(1);
});

it('does not share an in-flight refresh between accounts', async () => {
  let release!: (value:unknown)=>void;
  let started!: ()=>void;
  const ready = new Promise<void>(resolve=>{started=resolve;});
  send.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;started();}));
  const old = refreshAccessToken();
  await ready;
  await login('second');
  send.mockResolvedValueOnce(response(200,{accessToken:'new',refreshToken:'rotated'}));
  expect(await refreshAccessToken()).toBe('new');
  release(response(401));
  await expect(old).rejects.toThrow('Account changed');
  expect(await getRefreshToken()).toBe('rotated');
});

it('blocks protected routes during restoration and forced password change', () => {
  const denied = {admin:false, worker:false, shared:false};
  expect(screenAccess(true,{role:'ADMIN'})).toEqual(denied);
  expect(screenAccess(false,null)).toEqual(denied);
  expect(screenAccess(false,{role:'ADMIN',mustChangePassword:true})).toEqual(denied);
  expect(screenAccess(false,{role:'unknown'})).toEqual(denied);
  expect(screenAccess(false,{role:'ADMIN'})).toEqual({admin:true,worker:false,shared:true});
  expect(screenAccess(false,{role:'WORKER'})).toEqual({admin:false,worker:true,shared:true});
});
