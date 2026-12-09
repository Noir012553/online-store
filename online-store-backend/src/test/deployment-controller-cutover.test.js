const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const originalLoad = Module._load;
const calls = [];
let consumeResult = false;
let consumeError = null;
const auditEntries = [];
const stagingApprovalService = {
  consumeStagingApproval: async (input) => {
    calls.push({ type: 'consume', input });
    if (consumeError) throw consumeError;
    return consumeResult;
  },
};
const deploymentAudit = { create: async (entry) => { auditEntries.push(entry); } };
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
    if (request === '../models/User') return {};
    if (request === '../services/deploymentRouterService') return deploymentRouterService;
    if (request === '../services/deploymentRouterConfigService') return {};
    if (request === '../services/deploymentSourceControlService') return {};
    if (request === '../services/deploymentStagingApprovalService') return stagingApprovalService;
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { startCutover } = require('../controllers/deploymentController');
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
});

test('rejects cutover without a matching approval and never calls the Worker', async () => {
  const res = createResponse();
  await startCutover({ body: { ...revision, confirmed: true, approvalId: '00000000-0000-4000-8000-000000000000' }, user: { _id: 'admin-id' } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'STAGING_APPROVAL_REQUIRED');
  assert.equal(calls.some((call) => call.type === 'router'), false);
});

test('passes only the fixed cutover action after consuming the matching approval', async () => {
  consumeResult = true;
  const res = createResponse();
  await startCutover({ body: { ...revision, confirmed: true, approvalId: '00000000-0000-4000-8000-000000000000' }, user: { _id: 'admin-id' } }, res);
  assert.equal(res.statusCode, 202);
  assert.deepEqual(calls[0], {
    type: 'consume',
    input: { approvalId: '00000000-0000-4000-8000-000000000000', revision },
  });
  assert.deepEqual(calls[1], {
    type: 'router',
    path: '/__deployment/cutover',
    options: { method: 'POST', body: { mode: 'vercel-render', confirmed: true, actorId: 'admin-id' } },
  });
  assert.equal(auditEntries.at(-1).revision.sha, revision.sha);
});
