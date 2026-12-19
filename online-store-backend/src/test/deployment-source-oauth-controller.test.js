const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const originalLoad = Module._load;
const calls = [];
let oauthState = null;
let user = null;
const sourceOAuthService = {
  createAuthorizationUrl: async (input) => {
    calls.push({ method: 'start', input });
    return 'https://github.com/login/oauth/authorize?state=oauth-state';
  },
  consumeOAuthState: async (input) => {
    calls.push({ method: 'consume', input });
    if (!oauthState) throw Object.assign(new Error('INVALID_SOURCE_CONTROL_OAUTH_STATE'), { statusCode: 400, errorCode: 'INVALID_SOURCE_CONTROL_OAUTH_STATE' });
    return oauthState;
  },
  exchangeAuthorizationCode: async (input) => {
    calls.push({ method: 'exchange', input });
    return { accessToken: 'access-token', refreshToken: 'refresh-token', expiresAt: null };
  },
};
const sourceControlService = {
  saveOAuthConnection: async (input) => { calls.push({ method: 'save', input }); },
};
const userModel = {
  findById: () => ({ select: async () => user }),
};

Module._load = function (request, parent, isMain) {
  if (parent?.filename.endsWith('/deploymentController.js')) {
    if (request === 'express-async-handler') return (handler) => handler;
    if (request === '../models/DeploymentAudit') return { create: async () => ({}) };
    if (request === '../models/ProviderRuntimeAudit') return { create: async () => ({}) };
    if (request === '../models/User') return userModel;
    if (request === '../services/deploymentRouterService') return {};
    if (request === '../services/deploymentRouterConfigService') return {};
    if (request === '../services/deploymentSourceControlService') return sourceControlService;
    if (request === '../services/deploymentSourceOAuthService') return sourceOAuthService;
    if (request === '../services/storefrontOriginService') return { getAllowedBrowserOrigins: async () => ['https://store.example.test'] };
    if (request === '../services/deploymentStagingApprovalService') return {};
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { startSourceControlOAuth, completeSourceControlOAuth } = require('../controllers/deploymentController');
Module._load = originalLoad;

const createResponse = () => ({
  headers: {},
  set(name, value) { this.headers[name] = value; return this; },
  statusCode: 200,
  status(value) { this.statusCode = value; return this; },
  json(value) { this.body = value; return this; },
  redirect(status, location) { this.statusCode = status; this.location = location; return this; },
});

test.beforeEach(() => {
  calls.length = 0;
  oauthState = { userId: 'admin-id', authVersion: 'session-v1', returnOrigin: 'https://store.example.test', codeVerifier: 'verifier' };
  user = { _id: 'admin-id', authVersion: 'session-v1', role: 'super-admin', isDeleted: false, name: 'Admin' };
});

test('starts OAuth from the browser origin and binds the authorization to admin session', async () => {
  const res = createResponse();
  await startSourceControlOAuth({
    params: { provider: 'github' },
    user: { _id: 'admin-id', authVersion: 'session-v1' },
    get: () => 'https://store.example.test',
  }, res);
  assert.equal(res.body.data.authorizationUrl, 'https://github.com/login/oauth/authorize?state=oauth-state');
  assert.deepEqual(calls[0].input, {
    provider: 'github', userId: 'admin-id', authVersion: 'session-v1',
    returnOrigin: 'https://store.example.test', allowedOrigins: ['https://store.example.test'],
  });
});

test('saves OAuth tokens only for the same active Super Admin session', async () => {
  const res = createResponse();
  await completeSourceControlOAuth({ params: { provider: 'github' }, query: { state: 'oauth-state', code: 'oauth-code' } }, res);
  assert.equal(res.statusCode, 303);
  assert.equal(res.location, 'https://store.example.test/admin/deployment?sourceControl=connected');
  assert.equal(res.headers['Referrer-Policy'], 'no-referrer');
  assert.equal(calls.find((call) => call.method === 'save').input.userId, 'admin-id');

  calls.length = 0;
  user = { ...user, authVersion: 'new-session', role: 'super-admin' };
  const revokedRes = createResponse();
  await completeSourceControlOAuth({ params: { provider: 'github' }, query: { state: 'oauth-state', code: 'oauth-code' } }, revokedRes);
  assert.equal(revokedRes.location, 'https://store.example.test/admin/deployment?sourceControl=unauthorized');
  assert.equal(calls.some((call) => call.method === 'exchange' || call.method === 'save'), false);
});

test('does not redirect after untrusted or missing OAuth state', async () => {
  oauthState = null;
  const res = createResponse();
  await completeSourceControlOAuth({ params: { provider: 'github' }, query: { state: 'bad-state', code: 'oauth-code' } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.location, undefined);
});
