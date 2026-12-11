const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const originalLoad = Module._load;
const calls = [];
let consumeResult = false;
let consumeError = null;
let stagingDeploymentStatus = { ready: false, deployments: [] };
const auditEntries = [];
const stagingApprovalService = {
  consumeStagingApproval: async (input) => {
    calls.push({ type: 'consume', input });
    if (consumeError) throw consumeError;
    return consumeResult;
  },
  createStagingApproval: async (input) => {
    calls.push({ type: 'approve', input });
    return { id: 'approval-id', expiresAt: new Date(Date.now() + 60_000), sha: input.revision.sha };
  },
};
const deploymentAudit = { create: async (entry) => { auditEntries.push(entry); } };
const authenticatedUser = { password: 'hashed-password', matchPassword: async (password) => password === 'admin-password' };
const deploymentRouterService = {
  callDeploymentRouter: async (path, options) => {
    calls.push({ type: 'router', path, options });
    return { status: 202, data: { id: 'job-id', mode: 'vercel-render', status: 'queued' } };
  },
};

Module._load = function (request, parent, isMain) {
  if (parent?.filename.endsWith('/deploymentController.js')) {
    if (request === 'express-async-handler') return (handler) => handler;
    if (request === '../models/DeploymentAudit') return deploymentAudit;
    if (request === '../models/ProviderRuntimeAudit') return { create: async () => ({}) };
    if (request === '../models/User') return { findById: async () => authenticatedUser };
    if (request === '../services/deploymentRouterService') return deploymentRouterService;
    if (request === '../services/deploymentRouterConfigService') return {};
    if (request === '../services/deploymentSourceControlService') return { getStagingDeploymentStatus: async (revision) => { calls.push({ type: 'status', revision }); return stagingDeploymentStatus; } };
    if (request === '../services/deploymentSourceOAuthService') return {};
    if (request === '../services/storefrontOriginService') return { getAllowedBrowserOrigins: async () => ['https://store.example.test'] };
    if (request === '../services/deploymentStagingApprovalService') return stagingApprovalService;
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { startCutover, rollback, verifyStagingRevision } = require('../controllers/deploymentController');
Module._load = originalLoad;

const revision = {
  provider: 'github', repositoryId: '1234', fullName: 'org/store', branch: 'staging', sha: 'a'.repeat(40),
};
const createResponse = () => ({
  headers: {},
  set(name, value) { this.headers[name] = value; return this; },
  statusCode: 200,
  status(value) { this.statusCode = value; return this; },
  json(value) { this.body = value; return this; },
});

test.beforeEach(() => {
  process.env.DEPLOYMENT_SWITCH_ENABLED = 'true';
  calls.length = 0;
  auditEntries.length = 0;
  consumeResult = false;
  consumeError = null;
  stagingDeploymentStatus = { ready: false, deployments: [] };
});

test('requires provider-confirmed readiness before granting staging verification', async () => {
  const res = createResponse();
  await verifyStagingRevision({
    body: { ...revision, confirmed: true, password: 'admin-password' },
    user: { _id: 'admin-id' },
  }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'STAGING_DEPLOYMENTS_NOT_READY');
  assert.equal(calls.some((call) => call.type === 'approve'), false);
});

test('grants smoke-test approval only after providers confirm the revision is ready', async () => {
  stagingDeploymentStatus = { ready: true, deployments: [{ provider: 'vercel', status: 'ready' }, { provider: 'render', status: 'ready' }] };
  const res = createResponse();
  await verifyStagingRevision({
    body: { ...revision, confirmed: true, password: 'admin-password' },
    user: { _id: 'admin-id' },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(calls.some((call) => call.type === 'status'), true);
  assert.equal(calls.some((call) => call.type === 'approve'), true);
});

test('requires writer handoff confirmation before cutover', async () => {
  const res = createResponse();
  await startCutover({ body: { ...revision, confirmed: true, approvalId: '00000000-0000-4000-8000-000000000000' }, user: { _id: 'admin-id' } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'CUTOVER_CONFIRMATION_REQUIRED');
  assert.equal(calls.length, 0);
});

test('rejects cutover without a matching approval and never calls the Worker', async () => {
  const res = createResponse();
  await startCutover({ body: { ...revision, confirmed: true, writerHandoffConfirmed: true, approvalId: '00000000-0000-4000-8000-000000000000' }, user: { _id: 'admin-id' } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'STAGING_APPROVAL_REQUIRED');
  assert.equal(calls.some((call) => call.type === 'router'), false);
});

test('passes only the fixed cutover action after consuming the matching approval', async () => {
  consumeResult = true;
  const res = createResponse();
  await startCutover({ body: { ...revision, confirmed: true, writerHandoffConfirmed: true, approvalId: '00000000-0000-4000-8000-000000000000' }, user: { _id: 'admin-id' } }, res);
  assert.equal(res.statusCode, 202);
  assert.deepEqual(calls[0], {
    type: 'consume',
    input: { approvalId: '00000000-0000-4000-8000-000000000000', revision },
  });
  assert.deepEqual(calls[1], {
    type: 'router',
    path: '/__deployment/cutover',
    options: { method: 'POST', body: { mode: 'vercel-render', confirmed: true, writerHandoffConfirmed: true, actorId: 'admin-id' } },
  });
  assert.equal(auditEntries.at(-1).revision.sha, revision.sha);
  assert.equal(auditEntries.at(-1).writerHandoffConfirmed, true);
});

test('requires writer handoff confirmation before rollback', async () => {
  const rejected = createResponse();
  await rollback({ body: { confirmed: true, renderStopped: true }, user: { _id: 'admin-id' } }, rejected);
  assert.equal(rejected.statusCode, 400);
  assert.equal(rejected.body.code, 'ROLLBACK_CONFIRMATION_REQUIRED');
  assert.equal(calls.length, 0);

  const accepted = createResponse();
  await rollback({ body: { confirmed: true, renderStopped: true, writerHandoffConfirmed: true }, user: { _id: 'admin-id' } }, accepted);
  assert.equal(accepted.statusCode, 202);
  assert.deepEqual(calls[0], {
    type: 'router',
    path: '/__deployment/rollback',
    options: { method: 'POST', body: { confirmed: true, renderStopped: true, writerHandoffConfirmed: true, actorId: 'admin-id' } },
  });
});
