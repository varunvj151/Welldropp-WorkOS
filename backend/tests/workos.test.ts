import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import '../src/models';
import { Department } from '../src/models/Department';
import { Notification } from '../src/models/Notification';
import { ScoreLedger } from '../src/models/ScoreLedger';
import { User } from '../src/models/User';
import { dispatchNotification } from '../src/modules/notifications/notifications.service';
import { hashPassword } from '../src/utils/crypto';
import { generateSequenceId } from '../src/utils/idGenerator';

let replSet: MongoMemoryReplSet;
let app: ReturnType<typeof createApp>;

let adminToken = '';
let adminRefreshToken = '';
let worker1Token = '';
let worker1TempPass = '';
let worker1Id = '';
let worker2Token = '';
let worker2Id = '';
let deptId = '';
let teamId = '';
let projectId = '';
let taskId = '';
let task2Id = '';

const ADMIN_EMAIL = 'test.admin@welldropp.internal';
const ADMIN_PASS = 'Admin#StrongPass2026!';
const WORKER_NEW_PASS = 'Worker#Secure2026!';

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.BCRYPT_ROUNDS = '4';
  process.env.ENABLE_SCHEDULER = 'false';

  if (process.env.TEST_MONGODB_URI) {
    await connectDatabase(process.env.TEST_MONGODB_URI, 'welldropp_workos_test');
    await mongoose.connection.dropDatabase();
  } else {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await connectDatabase(replSet.getUri(), 'welldropp_workos_test');
  }
  app = createApp();

  // Bootstrap admin user directly
  const dept = await Department.create({ code: 'ENG', name: 'Engineering' });
  deptId = String(dept._id);
  const empId = await generateSequenceId('employee', 'WD-EMP', 4);
  await User.create({
    empId,
    email: ADMIN_EMAIL,
    fullName: 'Test Admin',
    role: 'ADMIN',
    status: 'ACTIVE',
    departmentId: dept._id,
    designation: 'Director',
    passwordHash: await hashPassword(ADMIN_PASS),
    mustChangePassword: false,
  });
});

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('WellDropp WorkOS API — End-to-End & Security Verification', () => {
  it('health endpoint reports connected database', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.database).toBe('connected');
  });

  it('rejects unauthenticated access to protected endpoints', async () => {
    const res = await request(app).get('/api/v1/tasks');
    expect(res.status).toBe(401);
  });

  it('rejects invalid credentials', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: ADMIN_EMAIL, password: 'WrongPassword!' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('does NOT expose public registration route', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'hacker@evil.com', password: 'Password123!' });
    expect(res.status).toBe(404);
  });

  it('authenticates Admin and rotates refresh token cleanly', async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: ADMIN_EMAIL, password: ADMIN_PASS });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('ADMIN');
    expect(login.body.data.user.passwordHash).toBeUndefined();
    adminToken = login.body.data.accessToken;
    adminRefreshToken = login.body.data.refreshToken;

    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: adminRefreshToken });
    expect(refresh.status).toBe(200);
    expect(refresh.body.data.refreshToken).not.toBe(adminRefreshToken);
    adminToken = refresh.body.data.accessToken;
    adminRefreshToken = refresh.body.data.refreshToken;
  });

  it('creates department, team, and employees with one-time temp passwords', async () => {
    const teamRes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'CV', name: 'Vision Squad', departmentId: deptId, focusArea: 'Computer Vision' });
    expect(teamRes.status).toBe(201);
    teamId = teamRes.body.data.id;

    const w1Res = await request(app)
      .post('/api/v1/workforce')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'worker1@welldropp.internal',
        fullName: 'Aarav Worker',
        role: 'WORKER',
        departmentId: deptId,
        primaryTeamId: teamId,
        designation: 'CV Engineer',
      });
    expect(w1Res.status).toBe(201);
    expect(w1Res.body.data.employee.empId).toMatch(/^WD-EMP-/);
    expect(w1Res.body.data.onboarding.temporaryPassword).toBeTruthy();
    worker1Id = w1Res.body.data.employee.id;
    worker1TempPass = w1Res.body.data.onboarding.temporaryPassword;

    // Admin GET must NEVER expose existing password or hash
    const getRes = await request(app)
      .get(`/api/v1/workforce/${worker1Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.employee.passwordHash).toBeUndefined();
    expect(getRes.body.data.employee.temporaryPassword).toBeUndefined();

    const w2Res = await request(app)
      .post('/api/v1/workforce')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'worker2@welldropp.internal',
        fullName: 'Maya Worker',
        role: 'WORKER',
        departmentId: deptId,
        primaryTeamId: teamId,
      });
    expect(w2Res.status).toBe(201);
    worker2Id = w2Res.body.data.employee.id;

    const w2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'worker2@welldropp.internal', password: w2Res.body.data.onboarding.temporaryPassword });
    expect(w2Login.status).toBe(200);
    const w2Change = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${w2Login.body.data.accessToken}`)
      .send({ currentPassword: w2Res.body.data.onboarding.temporaryPassword, newPassword: WORKER_NEW_PASS });
    expect(w2Change.status).toBe(200);
    worker2Token = w2Change.body.data.accessToken;
  });

  it('enforces mandatory first-login password change for new employee', async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'worker1@welldropp.internal', password: worker1TempPass });
    expect(login.status).toBe(200);
    expect(login.body.data.user.mustChangePassword).toBe(true);

    // Blocked from business endpoints before changing temp password
    const blocked = await request(app)
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Change password unlocks workspace
    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`)
      .send({ currentPassword: worker1TempPass, newPassword: WORKER_NEW_PASS });
    expect(changed.status).toBe(200);
    expect(changed.body.data.user.mustChangePassword).toBe(false);
    worker1Token = changed.body.data.accessToken;
  });

  it('prevents Worker from calling Admin endpoints', async () => {
    const createEmp = await request(app)
      .post('/api/v1/workforce')
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ email: 'rogue@welldropp.internal', fullName: 'Rogue', role: 'ADMIN' });
    expect(createEmp.status).toBe(403);

    const analytics = await request(app)
      .get('/api/v1/reports/analytics')
      .set('Authorization', `Bearer ${worker1Token}`);
    expect(analytics.status).toBe(403);
  });

  it('creates project, milestone, assigns tasks, and blocks IDOR between workers', async () => {
    const projRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'DefectNet Edge Vision',
        category: 'COMPUTER_VISION',
        status: 'ACTIVE',
        assignedTeamIds: [teamId],
        contributorIds: [worker1Id],
      });
    expect(projRes.status).toBe(201);
    projectId = projRes.body.data.id;

    const msRes = await request(app)
      .post(`/api/v1/projects/${projectId}/milestones`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Calibration Dataset Ready', status: 'COMPLETED' });
    expect(msRes.status).toBe(201);

    const t1Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Export INT8 ONNX model',
        projectId,
        category: 'COMPUTER_VISION',
        priority: 'HIGH',
        complexity: 'HIGH', // default 50 pts
        assigneeIds: [worker1Id],
        primaryAssigneeId: worker1Id,
        deadline: new Date(Date.now() + 86400000 * 3).toISOString(),
      });
    expect(t1Res.status).toBe(201);
    expect(t1Res.body.data.basePoints).toBe(50);
    taskId = t1Res.body.data.id;

    // Worker 2 must NOT be able to view Worker 1's task (IDOR protection)
    const idor = await request(app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${worker2Token}`);
    expect(idor.status).toBe(403);

    // Worker 1 can update progress but CANNOT mark COMPLETED directly
    const acceptRes = await request(app)
      .patch(`/api/v1/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ status: 'IN_PROGRESS', progress: 50 });
    expect(acceptRes.status).toBe(200);

    const cheatComplete = await request(app)
      .patch(`/api/v1/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ status: 'COMPLETED', progress: 100 });
    expect(cheatComplete.status).toBe(403);

    // Worker 1 cannot self-approve via /review
    const cheatReview = await request(app)
      .post(`/api/v1/tasks/${taskId}/review`)
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ decision: 'APPROVE', qualityRating: 'EXCELLENT' });
    expect(cheatReview.status).toBe(403);
  });

  it('handles submission idempotency, revision workflow, approval scoring & duplicate prevention', async () => {
    const key = 'offline-sub-uuid-12345';
    const sub1 = await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ summary: 'Initial ONNX export completed', idempotencyKey: key });
    expect(sub1.status).toBe(201);

    // Replay same offline submission -> deduplicated
    const subDup = await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ summary: 'Initial ONNX export completed', idempotencyKey: key });
    expect(subDup.status).toBe(200);
    expect(subDup.body.data.deduplicated).toBe(true);

    // Admin requests revision -> 0 points awarded
    const revRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'REVISION_REQUIRED', reviewNotes: 'Include latency table' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.task.status).toBe('REVISION_REQUIRED');
    expect(revRes.body.data.earnedPoints).toBe(0);

    // Resubmit & approve with EXCELLENT (50 * 1.10 = 55)
    const sub2 = await request(app)
      .post(`/api/v1/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ summary: 'Added latency benchmark table', idempotencyKey: 'resub-key-999' });
    expect(sub2.status).toBe(201);

    const approveRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE', qualityRating: 'EXCELLENT', reviewNotes: 'Great work' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.earnedPoints).toBe(55);

    // Re-approval attempt MUST fail (duplicate score prevention)
    const dupApprove = await request(app)
      .post(`/api/v1/tasks/${taskId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE', qualityRating: 'EXCELLENT' });
    expect(dupApprove.status).toBe(409);

    // Verify score_ledger immutability guard
    await expect(
      ScoreLedger.updateOne({ userId: worker1Id }, { $set: { earnedPoints: 9999 } })
    ).rejects.toThrow(/immutable/i);

    // Task 2: verify MINOR_CORRECTIONS (100 * 0.80 = 80) + reassignment
    const t2Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Build CV telemetry parser', projectId, complexity: 'VERY_HIGH', assigneeIds: [worker1Id] });
    task2Id = t2Res.body.data.id;

    const reassign = await request(app)
      .post(`/api/v1/tasks/${task2Id}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assigneeIds: [worker2Id], primaryAssigneeId: worker2Id });
    expect(reassign.status).toBe(200);

    await request(app)
      .post(`/api/v1/tasks/${task2Id}/submit`)
      .set('Authorization', `Bearer ${worker2Token}`)
      .send({ summary: 'Parser done' });

    const approve2 = await request(app)
      .post(`/api/v1/tasks/${task2Id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE', qualityRating: 'MINOR_CORRECTIONS' });
    expect(approve2.status).toBe(200);
    expect(approve2.body.data.earnedPoints).toBe(80);
  });

  it('computes period-specific leaderboard (NOT lifetime totals)', async () => {
    // Insert a historical score entry 2 years ago for worker1 (+500 pts lifetime)
    await ScoreLedger.create({
      userId: new mongoose.Types.ObjectId(worker1Id),
      entryType: 'BONUS',
      category: 'SOFTWARE_DEV',
      basePoints: 500,
      qualityFactor: 1,
      earnedPoints: 500,
      timely: true,
      reason: 'Historical test entry',
      awardedBy: new mongoose.Types.ObjectId(worker1Id),
      idempotencyKey: 'hist-2y-ago-test',
      awardedAt: new Date(Date.now() - 730 * 86400000),
    });

    // Monthly leaderboard: worker2 (80) MUST rank above worker1 (55)
    const monthly = await request(app)
      .get('/api/v1/leaderboard?period=MONTHLY&category=OVERALL')
      .set('Authorization', `Bearer ${worker1Token}`);
    expect(monthly.status).toBe(200);
    expect(monthly.body.data.standings[0].userId).toBe(worker2Id);
    expect(monthly.body.data.standings[0].periodPoints).toBe(80);
    expect(monthly.body.data.standings[1].periodPoints).toBe(55);

    // All-time leaderboard: worker1 (555) ranks above worker2 (80)
    const allTime = await request(app)
      .get('/api/v1/leaderboard?period=ALL_TIME&category=OVERALL')
      .set('Authorization', `Bearer ${worker1Token}`);
    expect(allTime.body.data.standings[0].userId).toBe(worker1Id);
    expect(allTime.body.data.standings[0].periodPoints).toBe(555);
  });

  it('registers FCM device token and prevents duplicate notifications', async () => {
    const reg = await request(app)
      .post('/api/v1/notifications/device-tokens')
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({
        token: 'fcm_test_token_android_pixel_000123456789',
        platform: 'android',
        tokenType: 'fcm',
        deviceName: 'Pixel 9 Test',
      });
    expect(reg.status).toBe(201);

    const n1 = await dispatchNotification({
      userId: worker1Id,
      type: 'TASK_ASSIGNED',
      title: 'Dedupe Test',
      body: 'Should persist once',
      dedupeKey: 'unique-test-key',
    });
    const n2 = await dispatchNotification({
      userId: worker1Id,
      type: 'TASK_ASSIGNED',
      title: 'Dedupe Test',
      body: 'Should skip duplicate',
      dedupeKey: 'unique-test-key',
    });
    expect(n1).not.toBeNull();
    expect(n2).toBeNull();
    const count = await Notification.countDocuments({ userId: worker1Id, dedupeKey: 'unique-test-key' });
    expect(count).toBe(1);
  });

  it('supports Research Lab, VisionLab & formula-safe CSV exports', async () => {
    const exp = await request(app)
      .post('/api/v1/research')
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ projectId, title: 'INT4 Attention Test', hypothesis: 'Retains >97% recall' });
    expect(exp.status).toBe(201);

    const ds = await request(app)
      .post('/api/v1/visionlab/datasets')
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ projectId, name: 'DefectsTest', modality: 'IMAGE' });
    expect(ds.status).toBe(201);

    const model = await request(app)
      .post('/api/v1/visionlab/models')
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ projectId, name: 'ModelA', architecture: 'YOLOv9s', datasetId: ds.body.data.id });
    expect(model.status).toBe(201);

    const csvRes = await request(app)
      .get('/api/v1/reports/export/points')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toMatch(/text\/csv/);
    expect(csvRes.text).toContain('EmployeeID,EmployeeName');
  });

  it('deactivates employee and immediately revokes active session tokens', async () => {
    const deact = await request(app)
      .post(`/api/v1/workforce/${worker2Id}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'End of contract' });
    expect(deact.status).toBe(200);

    // Existing access token for worker2 must immediately return 403
    const denied = await request(app)
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${worker2Token}`);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('ACCOUNT_DEACTIVATED');

    // Login attempt must also be denied
    const loginDenied = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'worker2@welldropp.internal', password: WORKER_NEW_PASS });
    expect(loginDenied.status).toBe(403);
  });
});
