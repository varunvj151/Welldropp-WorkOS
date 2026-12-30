import { pathToFileURL } from 'node:url';
import endpoints from '../../mobile/endpoints.js';

// Only use isolated pilot accounts. Logins rotate sessions and create audit records.
export async function pilot(request, connect, credentials, taskId, restrictedId) {
  if (taskId === restrictedId || ![taskId,restrictedId].every(id=>/^[a-f0-9]{24}$/.test(id)) || !['ADMIN','WORKER'].every(role =>
    credentials[role]?.identifier && credentials[role]?.password)) throw Error('Missing pilot fixtures');
  const sessions = [], sockets = [];
  async function api(path, token, body, expected = 200) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await request('/api/v1/' + path, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body)
    });
    const json = await response.json();
    if (response.status !== expected || (expected === 200 ? !json.success : json.success || json.data != null))
      throw Error('Unexpected API response');
    return json.data;
  }
  try {
    const response = await request('/health');
    const status = await response.json();
    if (response.status !== 200 || !status.success || !status.transactions ||
        status.database !== 'connected' || !status.storage?.s3Configured || !status.fcmConfigured)
      throw Error('Hosted dependencies unavailable');
    await api('auth/me', null, null, 401);
    for (const role of ['ADMIN','WORKER']) {
      const client = await api('auth/login', null, credentials[role]);
      sessions.push(client);
      if (client.user.role !== role || client.user.mustChangePassword) throw Error('Wrong pilot role');
      const next = await api('auth/refresh', null, {refreshToken:client.refreshToken});
      client.accessToken = next.accessToken;
      const me = await api('auth/me', client.accessToken);
      if (me.id !== client.user.id || me.role !== role) throw Error('Unexpected session');
      sockets.push(await connect(client.accessToken));
    }
    const worker = sessions[1].accessToken;
    await api('tasks', worker, {}, 403);
    const views = await Promise.all(sessions.map(c => api('tasks/'+taskId,c.accessToken)));
    if (!views.every(view => view.task.id === taskId && view.task.title === views[0].task.title))
      throw Error('Pilot task visibility mismatch');
    const restricted = await api('tasks/'+restrictedId, sessions[0].accessToken);
    if (restricted.task.id !== restrictedId) throw Error('Restricted fixture mismatch');
    await api('tasks/'+restrictedId, worker, undefined, 403);
    if (JSON.stringify(views[1].task.dependencyIds ?? []).includes(restrictedId))
      throw Error('Restricted dependency exposed');
    sockets.pop().close();
    sockets.push(await connect(worker));
  } finally {
    for (const ws of sockets) {
      if (ws.readyState === 1) ws.close();
    }
    const results = await Promise.allSettled(sessions.map(async c => {
      await api('auth/logout',c.accessToken,{});
      await api('auth/me',c.accessToken,null,401);
    }));
    if (results.some(r => r.status === 'rejected')) throw Error('Check pilot session cleanup');
  }
}

async function hosted() {
  const { workerOrigin, validateEndpoints } = endpoints;
  validateEndpoints(process.env.EXPO_PUBLIC_API_URL, process.env.EXPO_PUBLIC_SOCKET_URL);
  if (process.env.EXPO_PUBLIC_SOCKET_URL !== workerOrigin) throw Error('Expected Worker transport');
  const connect = token => new Promise((resolve,reject) => {
    const ws = new WebSocket(workerOrigin.replace('https:', 'wss:') + '/realtime');
    const timer = setTimeout(fail,20000);
    function fail() { clearTimeout(timer); ws.close(); reject(Error('Socket rejected')); }
    ws.onopen = () => ws.send(JSON.stringify({token}));
    ws.onerror = ws.onclose = fail;
    ws.onmessage = event => {
      try {
        if (JSON.parse(event.data).event !== 'sync:required') return fail();
        clearTimeout(timer);
        ws.onmessage = ws.onerror = ws.onclose = null;
        resolve(ws);
      } catch { fail(); }
    };
  });
  const credentials = Object.fromEntries(['ADMIN','WORKER'].map(role => [role, {
    identifier:process.env['PILOT_'+role+'_ID'], password:process.env['PILOT_'+role+'_PASSWORD']
  }]));
  await pilot((path,opts) => fetch(workerOrigin+path,{
    ...opts, redirect:'error', signal:AbortSignal.timeout(60000)
  }), connect, credentials, process.env.PILOT_TASK_ID, process.env.PILOT_RESTRICTED_TASK_ID);
  console.log('Hosted pilot passed: readiness, roles, refresh, shared read, restricted task denial, WSS reconnect and logout.');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  hosted().catch(() => { console.error('Hosted pilot failed. Check fixtures, service and sessions.'); process.exitCode = 1; });
}
