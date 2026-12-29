import { randomUUID } from 'crypto';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createServer } from 'http';
import { once } from 'events';
import { AddressInfo } from 'net';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { io as client } from 'socket.io-client';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { Project, Task, User } from '../src/models';
import { initSocketServer } from '../src/realtime/socket';
import { hashPassword, signAccessToken } from '../src/utils/crypto';

export async function fixture(count = 3) {
  if (env.NODE_ENV !== 'test' || env.STORAGE_PROVIDER !== 'local') throw new Error('Local tests only');
  env.STORAGE_LOCAL_DIR = mkdtempSync(join(tmpdir(), 'workos-test-'));
  const rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const reconnect = () => connectDatabase(rs.getUri(), 'workos_readiness_test');
  await reconnect();
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  const server = createServer(createApp());
  const io = initSocketServer(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const secret = randomUUID();
  const passwordHash = await hashPassword(secret);
  const users = await User.create(Array.from({ length: count + 1 }, (_, i) => ({
    fullName: 'Synthetic ' + i, empId: 'AUDIT' + i, email: 'worker' + i + '@example.invalid',
    passwordHash, mustChangePassword: false, role: i ? 'WORKER' : 'ADMIN',
    refreshTokens: [{ sid: randomUUID(), jti: randomUUID(), tokenHash: randomUUID(),
      createdAt: new Date(), expiresAt: new Date(Date.now() + 3600000) }],
  })));
  const claims = (i: number) => ({
    id: String(users[i]._id), empId: users[i].empId, role: users[i].role,
    tokenVersion: 0, sid: users[i].refreshTokens[0].sid!,
  });
  const tokens = users.map((_, i) => signAccessToken(claims(i)));
  const login = async (i: number) => (await request(origin).post('/api/v1/auth/login')
    .send({ identifier: users[i].email, password: secret })).body.data;
  const api = (i: number | string, path: string, method: 'post'|'patch'|'get'|'delete' = 'get') =>
    request(origin)[method]('/api/v1' + path).set('Authorization', 'Bearer ' + (typeof i === 'number' ? tokens[i] : i));
  const post = (i: number | string, path: string, body: object = {}) => api(i, path, 'post').send(body);
  const project = await Project.create({ projectId: 'P1', name: 'Testing', ownerId: users[0]._id,
    createdBy: users[0]._id, contributorIds: [users[1]._id] });
  const task = (worker = 1, extra = {}) => Task.create({
    taskId: randomUUID(), title: 'Synthetic task', projectId: project._id, complexity: 'HIGH',
    status: 'ASSIGNED', basePoints: 50, createdBy: users[0]._id, assigneeIds: [users[worker]._id],
    primaryAssigneeId: users[worker]._id, ...extra,
  });
  const socket = (token: string) => client(origin, { auth: { token }, transports: ['websocket'],
    forceNew: true, autoConnect: false, reconnection: false });
  const close = async () => { await io.close(); await disconnectDatabase(); await rs.stop(); };
  return { origin, project, users, login, tokens, api, post, task, socket, io, close, reconnect, claims };
}
