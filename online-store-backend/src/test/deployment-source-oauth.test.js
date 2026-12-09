const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const Module = require('node:module');
const originalLoad = Module._load;
let oauthStates;
const sourceOAuthStateModel = {
  create: async (entry) => { oauthStates.push(entry); return entry; },
  findOneAndDelete: (filter) => ({
    lean: async () => {
      const index = oauthStates.findIndex((entry) => entry.provider === filter.provider
        && entry.stateHash === filter.stateHash && entry.expiresAt > filter.expiresAt.$gt);
      return index < 0 ? null : oauthStates.splice(index, 1)[0];
    },
  }),
};
const encryptSecret = (value) => ({ ciphertext: Buffer.from(value).toString('base64') });
const decryptSecret = (value) => Buffer.from(value.ciphertext, 'base64').toString('utf8');

Module._load = function (request, parent, isMain) {
  if (request === '../models/DeploymentSourceOAuthState' && parent?.filename.endsWith('/deploymentSourceOAuthService.js')) return sourceOAuthStateModel;
  if (request === './vnpayRuntimeConfigService' && parent?.filename.endsWith('/deploymentSourceOAuthService.js')) return { encryptSecret, decryptSecret };
  return originalLoad.call(this, request, parent, isMain);
};
const {
  createAuthorizationUrl,
  consumeOAuthState,
  exchangeAuthorizationCode,
  normalizeReturnOrigin,
  refreshProviderToken,
} = require('../services/deploymentSourceOAuthService');
Module._load = originalLoad;

const originalFetch = global.fetch;
const originalEnv = Object.fromEntries([
  'GITHUB_OAUTH_CLIENT_ID', 'GITHUB_OAUTH_CLIENT_SECRET', 'GITHUB_OAUTH_CALLBACK_URL',
  'GITLAB_OAUTH_CLIENT_ID', 'GITLAB_OAUTH_CLIENT_SECRET', 'GITLAB_OAUTH_CALLBACK_URL', 'NODE_ENV',
].map((key) => [key, process.env[key]]));

test.beforeEach(() => {
  oauthStates = [];
  process.env.NODE_ENV = 'production';
  process.env.GITHUB_OAUTH_CLIENT_ID = 'github-client-id';
  process.env.GITHUB_OAUTH_CLIENT_SECRET = 'github-client-secret';
  process.env.GITHUB_OAUTH_CALLBACK_URL = 'https://backend.example.test/api/admin/deployment/source-control/github/callback';
  process.env.GITLAB_OAUTH_CLIENT_ID = 'gitlab-client-id';
  process.env.GITLAB_OAUTH_CLIENT_SECRET = 'gitlab-client-secret';
  process.env.GITLAB_OAUTH_CALLBACK_URL = 'https://backend.example.test/api/admin/deployment/source-control/gitlab/callback';
});

test.afterEach(() => {
  global.fetch = originalFetch;
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('creates GitHub redirect with repo scope, PKCE, and one-time hashed state', async () => {
  const authorizationUrl = new URL(await createAuthorizationUrl({
    provider: 'github', userId: 'a'.repeat(24), authVersion: 'v1', returnOrigin: 'https://store.example.test', allowedOrigins: ['https://store.example.test'],
  }));
  const state = authorizationUrl.searchParams.get('state');
  assert.equal(authorizationUrl.origin, 'https://github.com');
  assert.equal(authorizationUrl.searchParams.get('scope'), 'repo');
  assert.equal(authorizationUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(crypto.createHash('sha256').update(state).digest('hex'), oauthStates[0].stateHash);
  assert.notEqual(oauthStates[0].encryptedCodeVerifier, state);
  const saved = await consumeOAuthState({ provider: 'github', state });
  assert.equal(saved.userId, 'a'.repeat(24));
  assert.equal(saved.authVersion, 'v1');
  assert.equal(saved.returnOrigin, 'https://store.example.test');
  assert.ok(saved.codeVerifier);
  await assert.rejects(consumeOAuthState({ provider: 'github', state }), { errorCode: 'INVALID_SOURCE_CONTROL_OAUTH_STATE' });
});

test('uses GitLab read-only scopes and refuses untrusted return origins', async () => {
  const authorizationUrl = new URL(await createAuthorizationUrl({
    provider: 'gitlab', userId: 'b'.repeat(24), authVersion: 'v2', returnOrigin: 'https://store.example.test', allowedOrigins: ['https://store.example.test'],
  }));
  assert.equal(authorizationUrl.origin, 'https://gitlab.com');
  assert.equal(authorizationUrl.searchParams.get('scope'), 'read_api read_repository');
  assert.throws(() => normalizeReturnOrigin('https://attacker.example', ['https://store.example.test']), { errorCode: 'INVALID_OAUTH_RETURN_ORIGIN' });
});

test('exchanges OAuth codes server-side and refreshes provider access tokens', async () => {
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url, options });
    return Response.json({ access_token: 'access-token', refresh_token: 'next-refresh', expires_in: 3600 });
  };
  const tokens = await exchangeAuthorizationCode({ provider: 'github', code: 'oauth-code', codeVerifier: 'pkce-verifier' });
  assert.equal(tokens.accessToken, 'access-token');
  const body = new URLSearchParams(requests[0].options.body);
  assert.equal(body.get('client_secret'), 'github-client-secret');
  assert.equal(body.get('code_verifier'), 'pkce-verifier');

  const refreshed = await refreshProviderToken('gitlab', 'refresh-token');
  assert.equal(refreshed.accessToken, 'access-token');
  assert.equal(requests[1].url, 'https://gitlab.com/oauth/token');
  assert.equal(new URLSearchParams(requests[1].options.body).get('grant_type'), 'refresh_token');
});
