const ProviderCatalogEntry = require('../models/ProviderCatalogEntry');
const ProviderConfiguration = require('../models/ProviderConfiguration');
const ProviderConfigurationAudit = require('../models/ProviderConfigurationAudit');
const ProviderRuntimeAudit = require('../models/ProviderRuntimeAudit');
const ProviderRuntimeConfiguration = require('../models/ProviderRuntimeConfiguration');
const { decryptSecret, encryptSecret } = require('./vnpayRuntimeConfigService');

const SOURCE_CONTROL_CODE = 'deployment_source_control';
const SOURCE_PROVIDERS = new Set(['github', 'gitlab']);
const SOURCE_API_BASES = { github: 'https://api.github.com', gitlab: 'https://gitlab.com/api/v4' };
const TARGETS = new Set(['vercel', 'render', 'vercel-render']);
const createServiceError = (statusCode, errorCode) => Object.assign(new Error(errorCode), { statusCode, errorCode, exposeMessage: true });

const getTokens = async () => {
  const configuration = await ProviderRuntimeConfiguration.findOne({ providerCode: SOURCE_CONTROL_CODE }).lean();
  const secrets = configuration?.encryptedSecrets || {};
  if (Object.keys(secrets).length && !/^[a-f0-9]{64}$/i.test(process.env.PROVIDER_CONFIG_ENCRYPTION_KEY || '')) {
    throw createServiceError(503, 'PROVIDER_CONFIG_STORE_UNAVAILABLE');
  }
  try {
    return {
      github: secrets.GITHUB_READ_TOKEN ? decryptSecret(secrets.GITHUB_READ_TOKEN) : '',
      gitlab: secrets.GITLAB_READ_TOKEN ? decryptSecret(secrets.GITLAB_READ_TOKEN) : '',
    };
  } catch {
    throw createServiceError(503, 'PROVIDER_CONFIG_STORE_UNAVAILABLE');
  }
};

const getSourceControlStatus = async () => {
  const tokens = await getTokens();
  return { githubConfigured: Boolean(tokens.github), gitlabConfigured: Boolean(tokens.gitlab) };
};

const saveSourceControlTokens = async ({ githubToken, gitlabToken, updatedBy, userName }) => {
  if (!/^[a-f0-9]{64}$/i.test(process.env.PROVIDER_CONFIG_ENCRYPTION_KEY || '')) {
    throw createServiceError(503, 'PROVIDER_CONFIG_STORE_UNAVAILABLE');
  }
  const changedFields = [];
  const secretUpdates = {};
  for (const [field, token] of [['GITHUB_READ_TOKEN', githubToken], ['GITLAB_READ_TOKEN', gitlabToken]]) {
    if (token === undefined || token === '') continue;
    const normalizedToken = typeof token === 'string' ? token.trim() : '';
    if (normalizedToken.length < 20 || normalizedToken.length > 2048 || /[\u0000-\u001f\u007f]/.test(normalizedToken)) {
      throw createServiceError(400, `INVALID_${field}`);
    }
    secretUpdates[`encryptedSecrets.${field}`] = encryptSecret(normalizedToken);
    changedFields.push(field);
  }
  if (!changedFields.length) throw createServiceError(400, 'SOURCE_CONTROL_TOKEN_REQUIRED');

  const configuration = await ProviderRuntimeConfiguration.findOneAndUpdate(
    { providerCode: SOURCE_CONTROL_CODE },
    {
      $set: { updatedBy, ...secretUpdates },
      $inc: { version: 1 },
      $setOnInsert: { providerCode: SOURCE_CONTROL_CODE, values: {} },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: false },
  );
  await ProviderRuntimeAudit.create({ providerCode: SOURCE_CONTROL_CODE, action: 'update', changedFields, userId: updatedBy, userName, version: configuration.version });
  return getSourceControlStatus();
};

const requestGit = async (provider, path, token, query = '') => {
  let response;
  try {
    response = await fetch(`${SOURCE_API_BASES[provider]}${path}${query}`, {
      headers: provider === 'github'
        ? { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }
        : { 'PRIVATE-TOKEN': token, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw createServiceError(503, 'SOURCE_CONTROL_API_UNAVAILABLE');
  }
  if (response.status === 401 || response.status === 403) throw createServiceError(502, 'SOURCE_CONTROL_ACCESS_DENIED');
  if (response.status === 404) throw createServiceError(404, 'SOURCE_CONTROL_RESOURCE_NOT_FOUND');
  if (!response.ok) throw createServiceError(502, 'SOURCE_CONTROL_API_FAILED');
  try {
    return { data: await response.json(), nextPage: response.headers.get(provider === 'github' ? 'link' : 'x-next-page') };
  } catch {
    throw createServiceError(502, 'SOURCE_CONTROL_INVALID_RESPONSE');
  }
};

const getToken = async (provider) => {
  if (!SOURCE_PROVIDERS.has(provider)) throw createServiceError(400, 'INVALID_SOURCE_CONTROL_PROVIDER');
  const tokens = await getTokens();
  if (!tokens[provider]) throw createServiceError(409, 'SOURCE_CONTROL_TOKEN_NOT_CONFIGURED');
  return tokens[provider];
};

const getPages = async (provider, path, token, query = '') => {
  const items = [];
  let page = 1;
  let hasNext = true;
  while (hasNext && page <= 3) {
    const separator = query ? '&' : '?';
    const result = await requestGit(provider, path, token, `${query}${separator}per_page=100&page=${page}`);
    if (!Array.isArray(result.data)) throw createServiceError(502, 'SOURCE_CONTROL_INVALID_RESPONSE');
    items.push(...result.data);
    hasNext = provider === 'gitlab' ? Boolean(result.nextPage) : /rel="next"/.test(result.nextPage || '');
    page += 1;
  }
  return items;
};

const normalizeRepository = (provider, repository) => provider === 'github' ? {
  id: String(repository.id),
  fullName: repository.full_name,
  name: repository.name,
  owner: repository.owner?.login,
  defaultBranch: repository.default_branch,
  private: Boolean(repository.private),
  updatedAt: repository.updated_at || null,
  url: repository.html_url,
  cloneUrl: repository.clone_url,
} : {
  id: String(repository.id),
  fullName: repository.path_with_namespace,
  name: repository.name,
  owner: repository.namespace?.full_path || repository.namespace?.path,
  defaultBranch: repository.default_branch || '',
  private: repository.visibility !== 'public',
  updatedAt: repository.last_activity_at || null,
  url: repository.web_url,
  cloneUrl: repository.http_url_to_repo,
};

const getRepositoryPath = (provider, repositoryId) => {
  if (typeof repositoryId !== 'string' || !/^\d{1,32}$/.test(repositoryId)) throw createServiceError(400, 'INVALID_SOURCE_REPOSITORY');
  return provider === 'github'
    ? `/repositories/${encodeURIComponent(repositoryId)}`
    : `/projects/${encodeURIComponent(repositoryId)}`;
};

const getRepositories = async (provider) => {
  const token = await getToken(provider);
  const query = provider === 'github' ? '?visibility=all&affiliation=owner,collaborator,organization_member' : '?membership=true&simple=true';
  const repositories = await getPages(provider, provider === 'github' ? '/user/repos' : '/projects', token, query);
  return repositories.map((repository) => normalizeRepository(provider, repository))
    .filter((repository) => repository.id && repository.fullName && repository.name && repository.url)
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')));
};

const getRepository = async (provider, repositoryId, token) => {
  if (typeof repositoryId !== 'string' || !/^\d{1,32}$/.test(repositoryId)) throw createServiceError(400, 'INVALID_SOURCE_REPOSITORY');
  const result = await requestGit(provider, getRepositoryPath(provider, repositoryId), token);
  return normalizeRepository(provider, result.data);
};

const getRepositoryResourcePath = async (provider, repositoryId, token, resource) => {
  if (provider === 'gitlab') return `${getRepositoryPath(provider, repositoryId)}/repository/${resource}`;
  const repository = await getRepository(provider, repositoryId, token);
  const [owner, name] = repository.fullName.split('/');
  if (!owner || !name) throw createServiceError(502, 'SOURCE_CONTROL_INVALID_RESPONSE');
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${resource}`;
};

const getBranches = async (provider, repositoryId) => {
  const token = await getToken(provider);
  const path = await getRepositoryResourcePath(provider, repositoryId, token, 'branches');
  const branches = await getPages(provider, path, token);
  const normalized = provider === 'github'
    ? branches.map((branch) => ({ name: branch.name, sha: branch.commit?.sha || '' }))
    : branches.map((branch) => ({ name: branch.name, sha: branch.commit?.id || '' }));
  return normalized.filter((branch) => branch.name && branch.sha);
};

const getCommits = async (provider, repositoryId, branch) => {
  const token = await getToken(provider);
  if (typeof branch !== 'string' || !branch || branch.length > 255 || /[\u0000-\u001f]/.test(branch)) {
    throw createServiceError(400, 'INVALID_SOURCE_BRANCH');
  }
  const query = provider === 'github' ? `?sha=${encodeURIComponent(branch)}` : `?ref_name=${encodeURIComponent(branch)}`;
  const path = await getRepositoryResourcePath(provider, repositoryId, token, 'commits');
  const commits = await getPages(provider, path, token, query);
  return commits.slice(0, 50).map((commit) => provider === 'github' ? {
    sha: commit.sha,
    message: commit.commit?.message?.split('\n')[0] || '',
    author: commit.commit?.author?.name || '',
    date: commit.commit?.author?.date || null,
    url: commit.html_url,
  } : {
    sha: commit.id,
    message: commit.title || commit.message?.split('\n')[0] || '',
    author: commit.author_name || '',
    date: commit.created_at || null,
    url: commit.web_url,
  }).filter((commit) => /^[a-f0-9]{40,64}$/i.test(commit.sha));
};

const getProviderConfiguration = async (providerCode) => {
  const provider = await ProviderCatalogEntry.findOne({ providerCode, category: 'deploy', isDeleted: false }).lean();
  const configuration = provider && await ProviderConfiguration.findOne({ providerId: provider._id }).lean();
  if (!provider || !configuration) throw createServiceError(409, `${providerCode.toUpperCase()}_STAGING_CONFIG_INCOMPLETE`);
  return { provider, configuration, values: configuration.values || {}, secrets: configuration.encryptedSecrets || {} };
};

const requestDeploymentApi = async (provider, url, token, options = {}) => {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}) },
    });
  } catch {
    throw createServiceError(503, `${provider.toUpperCase()}_API_UNAVAILABLE`);
  }
  if (response.status === 401 || response.status === 403) throw createServiceError(502, `${provider.toUpperCase()}_ACCESS_DENIED`);
  if (response.status === 404) throw createServiceError(409, `${provider.toUpperCase()}_STAGING_RESOURCE_NOT_FOUND`);
  if (!response.ok) throw createServiceError(502, `${provider.toUpperCase()}_DEPLOY_FAILED`);
  try { return await response.json(); } catch { throw createServiceError(502, `${provider.toUpperCase()}_INVALID_RESPONSE`); }
};

const getVercelDeployment = async ({ repository, branch, sha, user }) => {
  const { provider, configuration, values, secrets } = await getProviderConfiguration('vercel');
  const accessToken = secrets.VERCEL_ACCESS_TOKEN && decryptSecret(secrets.VERCEL_ACCESS_TOKEN);
  const projectId = String(values.VERCEL_PROJECT_ID || '');
  const teamId = String(values.VERCEL_TEAM_ID || '');
  if (!accessToken || !/^[A-Za-z0-9_-]{1,128}$/.test(projectId) || (teamId && !/^[A-Za-z0-9_-]{1,128}$/.test(teamId))) {
    throw createServiceError(409, 'VERCEL_STAGING_CONFIG_INCOMPLETE');
  }
  const teamQuery = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
  const project = await requestDeploymentApi('vercel', `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}${teamQuery}`, accessToken);
  const link = project?.link;
  const sourceType = link?.type === 'gitlab' ? 'gitlab' : link?.type === 'github' ? 'github' : '';
  if (sourceType !== repository.provider || String(link?.repoId) !== repository.id) throw createServiceError(409, 'VERCEL_SOURCE_REPOSITORY_MISMATCH');
  if (!project.productionBranch || branch === project.productionBranch) throw createServiceError(409, 'VERCEL_PRODUCTION_BRANCH_BLOCKED');

  await ProviderConfigurationAudit.create({
    providerId: provider._id, providerCode: 'vercel', action: 'deploy-preview',
    changedFields: ['repository', 'branch', 'commit'], version: configuration.version,
    userId: user._id, userName: user.name || user.username || user.email || '',
  });
  const deployment = await requestDeploymentApi('vercel', `https://api.vercel.com/v13/deployments${teamQuery}`, accessToken, {
    method: 'POST',
    body: JSON.stringify({ project: projectId, gitSource: { type: link.type, repoId: repository.id, ref: branch, sha } }),
  });
  const url = typeof deployment?.url === 'string' && /^[a-z0-9.-]+\.vercel\.app$/i.test(deployment.url)
    ? `https://${deployment.url}`
    : null;
  if (typeof deployment?.id !== 'string') throw createServiceError(502, 'VERCEL_INVALID_RESPONSE');
  return { provider: 'vercel', deploymentId: deployment.id, state: deployment.readyState || 'QUEUED', url, sha };
};

const normalizeRemote = (value) => {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value.replace(/\.git$/, ''));
    return `${url.hostname.toLowerCase()}/${url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()}`;
  } catch { return ''; }
};

const getRenderDeployment = async ({ repository, branch, sha, user }) => {
  const { provider, configuration, values, secrets } = await getProviderConfiguration('render');
  const apiKey = secrets.RENDER_API_KEY && decryptSecret(secrets.RENDER_API_KEY);
  const serviceId = String(values.RENDER_SERVICE_ID || '');
  if (!apiKey || !/^srv-[A-Za-z0-9_-]+$/.test(serviceId)) throw createServiceError(409, 'RENDER_STAGING_CONFIG_INCOMPLETE');
  const service = await requestDeploymentApi('render', `https://api.render.com/v1/services/${encodeURIComponent(serviceId)}`, apiKey);
  const stagingBranch = String(values.RENDER_STAGING_BRANCH || '');
  if (!stagingBranch || service.branch !== stagingBranch) throw createServiceError(409, 'RENDER_STAGING_SERVICE_MISMATCH');
  if (branch !== stagingBranch) throw createServiceError(409, 'RENDER_STAGING_BRANCH_BLOCKED');
  if (normalizeRemote(service.repo) !== normalizeRemote(repository.cloneUrl)) throw createServiceError(409, 'RENDER_SOURCE_REPOSITORY_MISMATCH');
  await ProviderConfigurationAudit.create({
    providerId: provider._id, providerCode: 'render', action: 'deploy-preview',
    changedFields: ['repository', 'branch', 'commit'], version: configuration.version,
    userId: user._id, userName: user.name || user.username || user.email || '',
  });
  const deployment = await requestDeploymentApi('render', `https://api.render.com/v1/services/${encodeURIComponent(serviceId)}/deploys`, apiKey, {
    method: 'POST',
    body: JSON.stringify({ commitId: sha }),
  });
  if (typeof deployment?.id !== 'string' || !deployment.id) throw createServiceError(502, 'RENDER_INVALID_RESPONSE');
  const url = values.RENDER_STAGING_URL || service.serviceDetails?.url || null;
  let safeUrl = null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') safeUrl = parsed.toString();
  } catch {}
  return { provider: 'render', deploymentId: deployment.id, state: deployment.status || 'created', url: safeUrl, sha };
};

const deployRevision = async ({ provider, repositoryId, fullName, branch, sha, target, user }) => {
  if (!SOURCE_PROVIDERS.has(provider) || !TARGETS.has(target) || typeof sha !== 'string' || !/^[a-f0-9]{40,64}$/i.test(sha)) {
    throw createServiceError(400, 'INVALID_DEPLOYMENT_REVISION');
  }
  const token = await getToken(provider);
  const repository = { ...await getRepository(provider, repositoryId, token), provider };
  if (repository.fullName !== fullName) throw createServiceError(409, 'SOURCE_REPOSITORY_CHANGED');
  const commits = await getCommits(provider, repositoryId, branch);
  if (!commits.some((commit) => commit.sha.toLowerCase() === sha.toLowerCase())) throw createServiceError(409, 'SOURCE_COMMIT_NOT_ON_BRANCH');

  const targets = target === 'vercel-render' ? ['vercel', 'render'] : [target];
  const results = await Promise.all(targets.map(async (providerTarget) => {
    try {
      return await (providerTarget === 'vercel'
        ? getVercelDeployment({ repository, branch, sha, user })
        : getRenderDeployment({ repository, branch, sha, user }));
    } catch (error) {
      return { provider: providerTarget, error: error.errorCode || 'DEPLOY_FAILED' };
    }
  }));
  const successful = results.filter((result) => !result.error).length;
  if (!successful) throw createServiceError(502, 'STAGING_DEPLOY_FAILED');
  return { success: successful === results.length, repository: fullName, branch, sha, target, deployments: results };
};

module.exports = {
  getBranches,
  getCommits,
  getRepositories,
  getSourceControlStatus,
  saveSourceControlTokens,
  deployRevision,
};
