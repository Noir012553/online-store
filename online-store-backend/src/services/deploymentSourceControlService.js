const ProviderCatalogEntry = require('../models/ProviderCatalogEntry');
const ProviderConfiguration = require('../models/ProviderConfiguration');
const ProviderConfigurationAudit = require('../models/ProviderConfigurationAudit');
const DeploymentSourceOAuthConnection = require('../models/DeploymentSourceOAuthConnection');
const ProviderRuntimeAudit = require('../models/ProviderRuntimeAudit');
const ProviderRuntimeConfiguration = require('../models/ProviderRuntimeConfiguration');
const { decryptSecret, encryptSecret } = require('./vnpayRuntimeConfigService');
const { refreshProviderToken } = require('./deploymentSourceOAuthService');

const SOURCE_CONTROL_CODE = 'deployment_source_control';
const SOURCE_PROVIDERS = new Set(['github', 'gitlab']);
const SOURCE_API_BASES = { github: 'https://api.github.com', gitlab: 'https://gitlab.com/api/v4' };
const TARGETS = new Set(['vercel', 'render', 'vercel-render']);
const createServiceError = (statusCode, errorCode) => Object.assign(new Error(errorCode), { statusCode, errorCode, exposeMessage: true });

const getSourceControlStatus = async (userId) => {
  const connections = await DeploymentSourceOAuthConnection.find({ userId }).select('provider expiresAt connectedAt').lean();
  const getConnection = (provider) => connections.find((connection) => connection.provider === provider);
  const github = getConnection('github');
  const gitlab = getConnection('gitlab');
  return {
    github: github ? { connected: true, connectedAt: github.connectedAt, expiresAt: github.expiresAt } : { connected: false, connectedAt: null, expiresAt: null },
    gitlab: gitlab ? { connected: true, connectedAt: gitlab.connectedAt, expiresAt: gitlab.expiresAt } : { connected: false, connectedAt: null, expiresAt: null },
  };
};

const saveOAuthConnection = async ({ provider, userId, userName, tokens }) => {
  if (!SOURCE_PROVIDERS.has(provider)) throw createServiceError(400, 'INVALID_SOURCE_CONTROL_PROVIDER');
  if (!tokens || typeof tokens.accessToken !== 'string' || !tokens.accessToken || tokens.accessToken.length > 4096
    || (tokens.refreshToken && (typeof tokens.refreshToken !== 'string' || tokens.refreshToken.length > 4096))) {
    throw createServiceError(502, 'SOURCE_CONTROL_OAUTH_INVALID_RESPONSE');
  }
  try {
    await DeploymentSourceOAuthConnection.findOneAndUpdate(
      { userId, provider },
      {
        $set: {
          encryptedAccessToken: encryptSecret(tokens.accessToken),
          encryptedRefreshToken: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : null,
          expiresAt: tokens.expiresAt || null,
          connectedAt: new Date(),
        },
      },
      { upsert: true, new: true, runValidators: true },
    );
  } catch (error) {
    if (error.message === 'PROVIDER_CONFIG_STORE_UNAVAILABLE') throw createServiceError(503, error.message);
    throw error;
  }
  await ProviderRuntimeAudit.create({
    providerCode: SOURCE_CONTROL_CODE,
    action: 'update',
    changedFields: [`${provider.toUpperCase()}_OAUTH_CONNECTION`],
    userId,
    userName,
  });
  return getSourceControlStatus(userId);
};

const getToken = async (provider, userId) => {
  if (!SOURCE_PROVIDERS.has(provider)) throw createServiceError(400, 'INVALID_SOURCE_CONTROL_PROVIDER');
  let connection = await DeploymentSourceOAuthConnection.findOne({ userId, provider }).lean();
  if (!connection) throw createServiceError(409, 'SOURCE_CONTROL_NOT_CONNECTED');
  const expiryWindow = Date.now() + 60_000;
  if (connection.expiresAt && new Date(connection.expiresAt).getTime() <= expiryWindow) {
    if (!connection.encryptedRefreshToken) throw createServiceError(409, 'SOURCE_CONTROL_TOKEN_EXPIRED');
    let refreshToken;
    try {
      refreshToken = decryptSecret(connection.encryptedRefreshToken);
    } catch {
      throw createServiceError(503, 'PROVIDER_CONFIG_STORE_UNAVAILABLE');
    }
    const tokens = await refreshProviderToken(provider, refreshToken);
    const encryptedAccessToken = encryptSecret(tokens.accessToken);
    await DeploymentSourceOAuthConnection.updateOne({ _id: connection._id, userId, provider }, {
      $set: {
        encryptedAccessToken,
        encryptedRefreshToken: encryptSecret(tokens.refreshToken),
        expiresAt: tokens.expiresAt,
      },
    });
    connection = { ...connection, encryptedAccessToken };
  }
  try {
    return decryptSecret(connection.encryptedAccessToken);
  } catch {
    throw createServiceError(503, 'PROVIDER_CONFIG_STORE_UNAVAILABLE');
  }
};

const requestGit = async (provider, path, token, query = '') => {
  let response;
  try {
    response = await fetch(`${SOURCE_API_BASES[provider]}${path}${query}`, {
      headers: provider === 'github'
        ? { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }
        : { authorization: `Bearer ${token}`, accept: 'application/json' },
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

const getRepositories = async (provider, userId) => {
  const token = await getToken(provider, userId);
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

const getBranches = async (provider, repositoryId, userId) => {
  const token = await getToken(provider, userId);
  const path = await getRepositoryResourcePath(provider, repositoryId, token, 'branches');
  const branches = await getPages(provider, path, token);
  const normalized = provider === 'github'
    ? branches.map((branch) => ({ name: branch.name, sha: branch.commit?.sha || '' }))
    : branches.map((branch) => ({ name: branch.name, sha: branch.commit?.id || '' }));
  return normalized.filter((branch) => branch.name && branch.sha);
};

const getCommits = async (provider, repositoryId, branch, userId) => {
  const token = await getToken(provider, userId);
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
  const { allowEmpty = false, ...fetchOptions } = options;
  let response;
  try {
    response = await fetch(url, {
      ...fetchOptions,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(fetchOptions.body ? { 'content-type': 'application/json' } : {}) },
    });
  } catch {
    throw createServiceError(503, `${provider.toUpperCase()}_API_UNAVAILABLE`);
  }
  if (response.status === 401 || response.status === 403) throw createServiceError(502, `${provider.toUpperCase()}_ACCESS_DENIED`);
  if (response.status === 404) throw createServiceError(409, `${provider.toUpperCase()}_STAGING_RESOURCE_NOT_FOUND`);
  if (!response.ok) throw createServiceError(502, `${provider.toUpperCase()}_DEPLOY_FAILED`);
  let text = '';
  try { text = await response.text(); } catch { text = ''; }
  if (!text.trim()) {
    if (allowEmpty) return null;
    throw createServiceError(502, `${provider.toUpperCase()}_INVALID_RESPONSE`);
  }
  try { return JSON.parse(text); } catch { throw createServiceError(502, `${provider.toUpperCase()}_INVALID_RESPONSE`); }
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
  // Vercel trả production branch trong link.productionBranch (không phải top-level) — đọc cả hai để tránh block nhầm.
  const productionBranch = project.productionBranch || link?.productionBranch || '';
  if (!productionBranch || branch === productionBranch) throw createServiceError(409, 'VERCEL_PRODUCTION_BRANCH_BLOCKED');

  await ProviderConfigurationAudit.create({
    providerId: provider._id, providerCode: 'vercel', action: 'deploy-preview',
    changedFields: ['repository', 'branch', 'commit'], version: configuration.version,
    userId: user._id, userName: user.name || user.username || user.email || '',
  });
  const deployment = await requestDeploymentApi('vercel', `https://api.vercel.com/v13/deployments${teamQuery}`, accessToken, {
    method: 'POST',
    body: JSON.stringify({ name: project.name, project: projectId, gitSource: { type: link.type, repoId: repository.id, ref: branch, sha } }),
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
    allowEmpty: true,
  });
  // Render có thể trả 202 body rỗng (deploy đã tồn tại/đang chạy) → lấy deploy mới nhất để có id.
  let deploymentId = typeof deployment?.id === 'string' && deployment.id ? deployment.id : '';
  let deploymentState = deployment?.status || null;
  if (!deploymentId) {
    const latest = await requestDeploymentApi('render', `https://api.render.com/v1/services/${encodeURIComponent(serviceId)}/deploys?limit=1`, apiKey);
    const latestDeploy = Array.isArray(latest) ? (latest[0]?.deploy || latest[0]) : null;
    deploymentId = typeof latestDeploy?.id === 'string' && latestDeploy.id ? latestDeploy.id : '';
    deploymentState = latestDeploy?.status || deploymentState;
  }
  if (!deploymentId) throw createServiceError(502, 'RENDER_INVALID_RESPONSE');
  const url = values.RENDER_STAGING_URL || service.serviceDetails?.url || null;
  let safeUrl = null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') safeUrl = parsed.toString();
  } catch {}
  return { provider: 'render', deploymentId, state: deploymentState || 'created', url: safeUrl, sha };
};

const getVercelDeploymentStatus = async (deploymentId, sha) => {
  const { values, secrets } = await getProviderConfiguration('vercel');
  const accessToken = secrets.VERCEL_ACCESS_TOKEN && decryptSecret(secrets.VERCEL_ACCESS_TOKEN);
  const teamId = String(values.VERCEL_TEAM_ID || '');
  if (!accessToken || (teamId && !/^[A-Za-z0-9_-]{1,128}$/.test(teamId))) {
    throw createServiceError(409, 'VERCEL_STAGING_CONFIG_INCOMPLETE');
  }
  const teamQuery = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
  const deployment = await requestDeploymentApi('vercel', `https://api.vercel.com/v13/deployments/${encodeURIComponent(deploymentId)}${teamQuery}`, accessToken);
  const state = String(deployment.readyState || 'UNKNOWN').toUpperCase();
  const deployedSha = deployment.meta?.githubCommitSha || deployment.meta?.gitlabCommitSha || deployment.meta?.gitCommitSha || deployment.gitSource?.sha || '';
  const status = ['ERROR', 'CANCELED'].includes(state)
    ? 'failed'
    : state !== 'READY' ? 'deploying'
      : !deployedSha ? 'unverified'
        : deployedSha.toLowerCase() === sha.toLowerCase() ? 'ready' : 'sha_mismatch';
  let url = null;
  if (typeof deployment.url === 'string') {
    try {
      const parsed = new URL(deployment.url.startsWith('https://') ? deployment.url : `https://${deployment.url}`);
      if (parsed.protocol === 'https:' && parsed.hostname.toLowerCase().endsWith('.vercel.app')) url = parsed.toString();
    } catch {}
  }
  return { provider: 'vercel', deploymentId, state, status, sha: deployedSha || null, url };
};

const getRenderDeploymentStatus = async (deploymentId, sha) => {
  const { values, secrets } = await getProviderConfiguration('render');
  const apiKey = secrets.RENDER_API_KEY && decryptSecret(secrets.RENDER_API_KEY);
  const serviceId = String(values.RENDER_SERVICE_ID || '');
  if (!apiKey || !/^srv-[A-Za-z0-9_-]+$/.test(serviceId)) throw createServiceError(409, 'RENDER_STAGING_CONFIG_INCOMPLETE');
  const deployment = await requestDeploymentApi('render', `https://api.render.com/v1/services/${encodeURIComponent(serviceId)}/deploys/${encodeURIComponent(deploymentId)}`, apiKey);
  const state = String(deployment.status || 'UNKNOWN').toLowerCase();
  const deployedSha = deployment.commit?.id || deployment.commitId || '';
  const status = ['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated'].includes(state)
    ? 'failed'
    : state !== 'live' ? 'deploying'
      : !deployedSha ? 'unverified'
        : deployedSha.toLowerCase() === sha.toLowerCase() ? 'ready' : 'sha_mismatch';
  const configuredUrl = values.RENDER_STAGING_URL || '';
  let url = null;
  try {
    const parsed = new URL(configuredUrl);
    if (parsed.protocol === 'https:') url = parsed.toString();
  } catch {}
  return { provider: 'render', deploymentId, state, status, sha: deployedSha || null, url };
};

const getStagingDeploymentStatus = async ({ provider, repositoryId, fullName, branch, sha }) => {
  const repositoryParts = typeof fullName === 'string' ? fullName.split('/') : [];
  if (!SOURCE_PROVIDERS.has(provider) || typeof repositoryId !== 'string'
    || !repositoryId.length || repositoryId.length > 32 || ![...repositoryId].every((character) => character >= '0' && character <= '9')
    || repositoryParts.length !== 2 || repositoryParts.some((part) => !part.trim() || part.length > 128 || [...part].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127))
    || typeof branch !== 'string' || !branch.trim() || branch.length > 255 || [...branch].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
    || typeof sha !== 'string' || !/^[a-f0-9]{40,64}$/i.test(sha)) {
    throw createServiceError(400, 'INVALID_STAGING_REVISION');
  }
  const configuration = await ProviderRuntimeConfiguration.findOne({ providerCode: SOURCE_CONTROL_CODE }).lean();
  const stagingDeployment = configuration?.values?.stagingDeployment;
  if (!stagingDeployment || stagingDeployment.target !== 'vercel-render'
    || stagingDeployment.provider !== provider || stagingDeployment.repositoryId !== repositoryId
    || stagingDeployment.fullName !== fullName || stagingDeployment.branch !== branch
    || stagingDeployment.sha?.toLowerCase() !== sha.toLowerCase()) {
    throw createServiceError(409, 'STAGING_DEPLOYMENT_NOT_CURRENT');
  }

  const deploymentResults = await Promise.all(['vercel', 'render'].map(async (providerTarget) => {
    const entry = stagingDeployment.deploymentIds?.find((deployment) => deployment.provider === providerTarget);
    if (!entry?.deploymentId) return { provider: providerTarget, status: 'unverified', state: 'MISSING_DEPLOYMENT_ID' };
    try {
      return providerTarget === 'vercel'
        ? await getVercelDeploymentStatus(entry.deploymentId, sha)
        : await getRenderDeploymentStatus(entry.deploymentId, sha);
    } catch (error) {
      return { provider: providerTarget, status: 'error', state: error.errorCode || 'STATUS_CHECK_FAILED' };
    }
  }));
  return { ready: deploymentResults.every((deployment) => deployment.status === 'ready'), deployments: deploymentResults };
};

const deployRevision = async ({ provider, repositoryId, fullName, branch, sha, target, user }) => {
  if (!SOURCE_PROVIDERS.has(provider) || !TARGETS.has(target) || typeof sha !== 'string' || !/^[a-f0-9]{40,64}$/i.test(sha)) {
    throw createServiceError(400, 'INVALID_DEPLOYMENT_REVISION');
  }
  const token = await getToken(provider, user._id);
  const repository = { ...await getRepository(provider, repositoryId, token), provider };
  if (repository.fullName !== fullName) throw createServiceError(409, 'SOURCE_REPOSITORY_CHANGED');
  const commits = await getCommits(provider, repositoryId, branch, user._id);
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
  if (!successful) {
    // Gắn mã lỗi từng provider để admin biết chính xác Vercel/Render hỏng ở đâu.
    const error = createServiceError(502, 'STAGING_DEPLOY_FAILED');
    error.details = results.map((result) => ({ provider: result.provider, error: result.error || null }));
    throw error;
  }
  return { success: successful === results.length, repository: fullName, branch, sha, target, deployments: results };
};

module.exports = {
  getBranches,
  getCommits,
  getRepositories,
  getSourceControlStatus,
  getStagingDeploymentStatus,
  saveOAuthConnection,
  deployRevision,
};
