const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const originalLoad = Module._load;
let runtimeConfiguration;
let runtimeAudit = [];
const providerRuntimeConfiguration = {
  findOne: () => ({ lean: async () => runtimeConfiguration }),
  findOneAndUpdate: async (_filter, update) => {
    runtimeConfiguration = update.$set;
    return runtimeConfiguration;
  },
};
const providerRuntimeAudit = { create: async (entry) => { runtimeAudit.push(entry); } };
const providerConfigurationAudit = { create: async () => undefined };
const providerCatalogEntry = { findOne: () => ({ lean: async () => null }) };
const providerConfiguration = { findOne: () => ({ lean: async () => null }) };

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
const { getBranches, getRepositories, getSourceControlStatus, saveSourceControlTokens } = require('../services/deploymentSourceControlService');
Module._load = originalLoad;

const originalFetch = globalThis.fetch;
const originalEncryptionKey = process.env.PROVIDER_CONFIG_ENCRYPTION_KEY;
let requests;

test.beforeEach(() => {
  process.env.PROVIDER_CONFIG_ENCRYPTION_KEY = 'b'.repeat(64);
  runtimeConfiguration = null;
  runtimeAudit = [];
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
