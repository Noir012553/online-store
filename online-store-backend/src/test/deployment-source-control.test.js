const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const originalLoad = Module._load;
let runtimeConfiguration;
let providerConfigurations = {};
let runtimeAudit = [];
let deploymentAudits = [];
const providerRuntimeConfiguration = {
  findOne: () => ({ lean: async () => runtimeConfiguration }),
  findOneAndUpdate: async (_filter, update) => {
    runtimeConfiguration = { ...(runtimeConfiguration || {}), ...(update.$set || {}), ...(update.$setOnInsert || {}) };
    runtimeConfiguration.encryptedSecrets = { ...(runtimeConfiguration.encryptedSecrets || {}) };
    for (const [key, value] of Object.entries(update.$set || {})) {
      if (key.startsWith('encryptedSecrets.')) runtimeConfiguration.encryptedSecrets[key.slice('encryptedSecrets.'.length)] = value;
    }
    runtimeConfiguration.version = (runtimeConfiguration.version || 0) + (update.$inc?.version || 0);
    return runtimeConfiguration;
  },
};
const providerRuntimeAudit = { create: async (entry) => { runtimeAudit.push(entry); } };
const providerConfigurationAudit = { create: async (entry) => { deploymentAudits.push(entry); } };
const providerCatalogEntry = { findOne: (filter) => ({ lean: async () => providerConfigurations[filter.providerCode]?.provider || null }) };
const providerConfiguration = { findOne: (filter) => ({ lean: async () => Object.values(providerConfigurations).find((entry) => entry.provider._id === filter.providerId)?.configuration || null }) };
const jsonResponse = (data, headers = {}) => ({
  ok: true,
  status: 200,
  headers: { get: (name) => headers[name] || null },
  json: async () => data,
});

Module._load = function (request, parent, isMain) {
  if (request === '../models/ProviderRuntimeConfiguration' && parent?.filename.endsWith('/deploymentSourceControlService.js')) return providerRuntimeConfiguration;
  if (request === '../models/ProviderRuntimeAudit' && parent?.filename.endsWith('/deploymentSourceControlService.js')) return providerRuntimeAudit;
  if (request === '../models/ProviderConfigurationAudit' && parent?.filename.endsWith('/deploymentSourceControlService.js')) return providerConfigurationAudit;
  if (request === '../models/ProviderCatalogEntry' && parent?.filename.endsWith('/deploymentSourceControlService.js')) return providerCatalogEntry;
  if (request === '../models/ProviderConfiguration' && parent?.filename.endsWith('/deploymentSourceControlService.js')) return providerConfiguration;
  if (request === '../models/ProviderRuntimeConfiguration' && parent?.filename.endsWith('/vnpayRuntimeConfigService.js')) return providerRuntimeConfiguration;
  if (request === '../models/PaymentMethod' && parent?.filename.endsWith('/vnpayRuntimeConfigService.js')) return {};
  return originalLoad.call(this, request, parent, isMain);
};
const { deployRevision, getBranches, getRepositories, getSourceControlStatus, saveSourceControlTokens } = require('../services/deploymentSourceControlService');
Module._load = originalLoad;

const originalFetch = globalThis.fetch;
const originalEncryptionKey = process.env.PROVIDER_CONFIG_ENCRYPTION_KEY;
let requests;

test.beforeEach(() => {
  process.env.PROVIDER_CONFIG_ENCRYPTION_KEY = 'b'.repeat(64);
  runtimeConfiguration = null;
  providerConfigurations = {};
  runtimeAudit = [];
  deploymentAudits = [];
  requests = [];
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalEncryptionKey === undefined) delete process.env.PROVIDER_CONFIG_ENCRYPTION_KEY;
  else process.env.PROVIDER_CONFIG_ENCRYPTION_KEY = originalEncryptionKey;
});

test('stores GitHub and GitLab read tokens encrypted and exposes only configuration state', async () => {
  const githubToken = 'github-read-token-for-test-123456';
  const gitlabToken = 'gitlab-read-token-for-test-123456';
  const status = await saveSourceControlTokens({ githubToken, gitlabToken, updatedBy: 'admin-id', userName: 'admin' });

  assert.deepEqual(status, { githubConfigured: true, gitlabConfigured: true });
  assert.equal(runtimeConfiguration.providerCode, 'deployment_source_control');
  assert.equal(JSON.stringify(runtimeConfiguration.encryptedSecrets).includes(githubToken), false);
  assert.equal(JSON.stringify(runtimeConfiguration.encryptedSecrets).includes(gitlabToken), false);
  assert.deepEqual(runtimeAudit[0].changedFields, ['GITHUB_READ_TOKEN', 'GITLAB_READ_TOKEN']);
  assert.equal(JSON.stringify(status).includes(githubToken), false);
});

test('lists GitHub repositories from the authenticated API with pagination and no redirects', async () => {
  const token = 'github-read-token-for-test-123456';
  const { encryptSecret } = require('../services/vnpayRuntimeConfigService');
  runtimeConfiguration = { encryptedSecrets: { GITHUB_READ_TOKEN: encryptSecret(token) } };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => name === 'link' ? '' : null },
      json: async () => [{ id: 123, full_name: 'org/store', name: 'store', owner: { login: 'org' }, default_branch: 'main', private: true, updated_at: '2026-01-01T00:00:00Z', html_url: 'https://github.com/org/store', clone_url: 'https://github.com/org/store.git' }],
    };
  };

  const repositories = await getRepositories('github');
  assert.equal(repositories[0].fullName, 'org/store');
  assert.equal(requests[0].url, 'https://api.github.com/user/repos?visibility=all&affiliation=owner,collaborator,organization_member&per_page=100&page=1');
  assert.equal(requests[0].options.headers.authorization, `Bearer ${token}`);
  assert.equal(requests[0].options.redirect, 'error');
});

test('loads GitHub branches from the repository endpoint path', async () => {
  const { encryptSecret } = require('../services/vnpayRuntimeConfigService');
  runtimeConfiguration = { encryptedSecrets: { GITHUB_READ_TOKEN: encryptSecret('github-read-token-for-test-123456') } };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url === 'https://api.github.com/repositories/123') {
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ id: 123, full_name: 'org/store', name: 'store', owner: { login: 'org' }, default_branch: 'main', private: true, html_url: 'https://github.com/org/store', clone_url: 'https://github.com/org/store.git' }) };
    }
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => [{ name: 'main', commit: { sha: 'a'.repeat(40) } }] };
  };

  const branches = await getBranches('github', '123');
  assert.equal(branches[0].name, 'main');
  assert.equal(requests[1].url, 'https://api.github.com/repos/org/store/branches?per_page=100&page=1');
});

test('deploys the selected SHA to matched Vercel and Render staging services', async () => {
  const { encryptSecret } = require('../services/vnpayRuntimeConfigService');
  runtimeConfiguration = { encryptedSecrets: { GITHUB_READ_TOKEN: encryptSecret('github-read-token-for-test-123456') } };
  const vercelProvider = { _id: 'vercel-provider' };
  const renderProvider = { _id: 'render-provider' };
  providerConfigurations = {
    vercel: { provider: vercelProvider, configuration: { version: 3, values: { VERCEL_PROJECT_ID: 'project-id' }, encryptedSecrets: { VERCEL_ACCESS_TOKEN: encryptSecret('vercel-access-token-for-test') } } },
    render: { provider: renderProvider, configuration: { version: 5, values: { RENDER_SERVICE_ID: 'srv-staging', RENDER_STAGING_BRANCH: 'staging', RENDER_STAGING_URL: 'https://store-staging.onrender.com' }, encryptedSecrets: { RENDER_API_KEY: encryptSecret('render-api-key-for-test-123456') } } },
  };
  const sha = 'a'.repeat(40);
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === 'https://api.github.com/repositories/123') return jsonResponse({ id: 123, full_name: 'org/store', name: 'store', owner: { login: 'org' }, default_branch: 'main', private: true, html_url: 'https://github.com/org/store', clone_url: 'https://github.com/org/store.git' });
    if (url.startsWith('https://api.github.com/repos/org/store/commits?')) return jsonResponse([{ sha, commit: { message: 'staging change', author: { name: 'Admin', date: '2026-01-01T00:00:00Z' } }, html_url: 'https://github.com/org/store/commit/sha' }], { link: '' });
    if (url === 'https://api.vercel.com/v9/projects/project-id') return jsonResponse({ productionBranch: 'main', link: { type: 'github', repoId: 123 } });
    if (url === 'https://api.vercel.com/v13/deployments') return jsonResponse({ id: 'dpl-preview', url: 'store-preview.vercel.app', readyState: 'QUEUED' });
    if (url === 'https://api.render.com/v1/services/srv-staging') return jsonResponse({ repo: 'https://github.com/org/store.git', branch: 'staging', serviceDetails: { url: 'https://store-staging.onrender.com' } });
    if (url === 'https://api.render.com/v1/services/srv-staging/deploys') return jsonResponse({ id: 'dep-staging', status: 'created' });
    throw new Error(`Unexpected URL ${url}`);
  };

  const result = await deployRevision({
    provider: 'github', repositoryId: '123', fullName: 'org/store', branch: 'staging', sha, target: 'vercel-render',
    user: { _id: 'admin-id', name: 'Admin' },
  });

  assert.equal(result.success, true);
  assert.deepEqual(result.deployments.map((deployment) => deployment.deploymentId).sort(), ['dep-staging', 'dpl-preview']);
  const vercelRequest = requests.find((request) => request.url === 'https://api.vercel.com/v13/deployments');
  assert.deepEqual(JSON.parse(vercelRequest.options.body).gitSource, { type: 'github', repoId: '123', ref: 'staging', sha });
  const renderRequest = requests.find((request) => request.url.endsWith('/services/srv-staging/deploys'));
  assert.deepEqual(JSON.parse(renderRequest.options.body), { commitId: sha });
  assert.equal(deploymentAudits.length, 2);
});

test('refuses to deploy when the Render service is not configured for the staging branch', async () => {
  const { encryptSecret } = require('../services/vnpayRuntimeConfigService');
  runtimeConfiguration = { encryptedSecrets: { GITHUB_READ_TOKEN: encryptSecret('github-read-token-for-test-123456') } };
  const renderProvider = { _id: 'render-provider' };
  providerConfigurations = {
    render: { provider: renderProvider, configuration: { version: 1, values: { RENDER_SERVICE_ID: 'srv-production', RENDER_STAGING_BRANCH: 'staging' }, encryptedSecrets: { RENDER_API_KEY: encryptSecret('render-api-key-for-test-123456') } } },
  };
  const sha = 'b'.repeat(40);
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === 'https://api.github.com/repositories/123') return jsonResponse({ id: 123, full_name: 'org/store', name: 'store', owner: { login: 'org' }, default_branch: 'main', private: true, html_url: 'https://github.com/org/store', clone_url: 'https://github.com/org/store.git' });
    if (url.startsWith('https://api.github.com/repos/org/store/commits?')) return jsonResponse([{ sha, commit: { message: 'production change', author: { name: 'Admin', date: '2026-01-01T00:00:00Z' } } }], { link: '' });
    if (url === 'https://api.render.com/v1/services/srv-production') return jsonResponse({ repo: 'https://github.com/org/store.git', branch: 'main' });
    throw new Error(`Unexpected URL ${url}`);
  };

  await assert.rejects(
    deployRevision({ provider: 'github', repositoryId: '123', fullName: 'org/store', branch: 'main', sha, target: 'render', user: { _id: 'admin-id' } }),
    { errorCode: 'STAGING_DEPLOY_FAILED' },
  );
  assert.equal(requests.some((request) => request.url.endsWith('/services/srv-production/deploys')), false);
});

test('refuses to deploy a non-staging branch to Render', async () => {
  const { encryptSecret } = require('../services/vnpayRuntimeConfigService');
  runtimeConfiguration = { encryptedSecrets: { GITHUB_READ_TOKEN: encryptSecret('github-read-token-for-test-123456') } };
  providerConfigurations = {
    render: { provider: { _id: 'render-provider' }, configuration: { version: 1, values: { RENDER_SERVICE_ID: 'srv-staging', RENDER_STAGING_BRANCH: 'staging' }, encryptedSecrets: { RENDER_API_KEY: encryptSecret('render-api-key-for-test-123456') } } },
  };
  const sha = 'c'.repeat(40);
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === 'https://api.github.com/repositories/123') return jsonResponse({ id: 123, full_name: 'org/store', name: 'store', owner: { login: 'org' }, default_branch: 'main', private: true, html_url: 'https://github.com/org/store', clone_url: 'https://github.com/org/store.git' });
    if (url.startsWith('https://api.github.com/repos/org/store/commits?')) return jsonResponse([{ sha, commit: { message: 'production change' } }], { link: '' });
    if (url === 'https://api.render.com/v1/services/srv-staging') return jsonResponse({ repo: 'https://github.com/org/store.git', branch: 'staging' });
    throw new Error(`Unexpected URL ${url}`);
  };

  await assert.rejects(
    deployRevision({ provider: 'github', repositoryId: '123', fullName: 'org/store', branch: 'main', sha, target: 'render', user: { _id: 'admin-id' } }),
    { errorCode: 'STAGING_DEPLOY_FAILED' },
  );
  assert.equal(requests.some((request) => request.url.endsWith('/services/srv-staging/deploys')), false);
  assert.equal(deploymentAudits.length, 0);
});

test('rejects non-numeric GitLab repository IDs before calling the API', async () => {
  const { encryptSecret } = require('../services/vnpayRuntimeConfigService');
  runtimeConfiguration = { encryptedSecrets: { GITLAB_READ_TOKEN: encryptSecret('gitlab-read-token-for-test-123456') } };
  await assert.rejects(getBranches('gitlab', '..'), { errorCode: 'INVALID_SOURCE_REPOSITORY' });
  assert.equal(requests.length, 0);
});
