const ProviderCatalogEntry = require('../models/ProviderCatalogEntry');
const ProviderConfiguration = require('../models/ProviderConfiguration');
const ProviderConfigurationAudit = require('../models/ProviderConfigurationAudit');
const { decryptSecret } = require('./vnpayRuntimeConfigService');

const VERCEL_API_URL = 'https://api.vercel.com';
const ALLOWED_GIT_PROVIDERS = new Set(['github', 'gitlab', 'bitbucket']);

const createServiceError = (statusCode, errorCode) => Object.assign(new Error(errorCode), {
  statusCode,
  errorCode,
  exposeMessage: true,
});

const validateConfig = (values, encryptedSecrets) => {
  const projectId = String(values.VERCEL_PROJECT_ID || '');
  const teamId = String(values.VERCEL_TEAM_ID || '');
  const branch = String(values.VERCEL_STAGING_BRANCH || '');
  const encryptedToken = encryptedSecrets.VERCEL_ACCESS_TOKEN;

  if (!encryptedToken || !/^[A-Za-z0-9_-]{1,128}$/.test(projectId)
    || (teamId && !/^[A-Za-z0-9_-]{1,128}$/.test(teamId))
    || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(branch)
    || branch.includes('..') || branch.includes('//') || branch.endsWith('/')) {
    throw createServiceError(400, 'VERCEL_PREVIEW_CONFIG_INCOMPLETE');
  }

  return { projectId, teamId, branch, encryptedToken };
};

const requestVercel = async (url, token, options = {}) => {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw createServiceError(503, 'VERCEL_API_UNAVAILABLE');
  }

  if (response.status === 401 || response.status === 403) {
    throw createServiceError(502, 'VERCEL_ACCESS_DENIED');
  }
  if (!response.ok) throw createServiceError(502, 'VERCEL_API_REQUEST_FAILED');

  try {
    return await response.json();
  } catch {
    throw createServiceError(502, 'VERCEL_API_INVALID_RESPONSE');
  }
};

const getTeamQuery = (teamId) => teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';

const getPreviewDeploymentUrl = (value) => {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(`https://${value}`);
    return url.protocol === 'https:' && url.hostname.endsWith('.vercel.app') ? url.toString() : null;
  } catch {
    return null;
  }
};

const deployVercelPreview = async ({ providerId, user }) => {
  const provider = await ProviderCatalogEntry.findOne({
    _id: providerId,
    providerCode: 'vercel',
    category: 'deploy',
    isDeleted: false,
  }).lean();
  if (!provider) throw createServiceError(404, 'PROVIDER_NOT_FOUND');

  const configuration = await ProviderConfiguration.findOne({ providerId: provider._id }).lean();
  if (!configuration) throw createServiceError(400, 'VERCEL_PREVIEW_CONFIG_INCOMPLETE');

  const { projectId, teamId, branch, encryptedToken } = validateConfig(
    configuration.values || {},
    configuration.encryptedSecrets || {},
  );
  let accessToken;
  try {
    accessToken = decryptSecret(encryptedToken);
  } catch {
    throw createServiceError(503, 'PROVIDER_CONFIG_STORE_UNAVAILABLE');
  }

  const teamQuery = getTeamQuery(teamId);
  const project = await requestVercel(
    `${VERCEL_API_URL}/v9/projects/${encodeURIComponent(projectId)}${teamQuery}`,
    accessToken,
  );
  const gitLink = project?.link;
  const productionBranch = project?.productionBranch;
  if (!gitLink || !ALLOWED_GIT_PROVIDERS.has(gitLink.type)
    || !['string', 'number'].includes(typeof gitLink.repoId)
    || typeof productionBranch !== 'string' || !productionBranch) {
    throw createServiceError(409, 'VERCEL_PROJECT_GIT_NOT_READY');
  }
  if (branch === productionBranch) throw createServiceError(400, 'VERCEL_PREVIEW_BRANCH_IS_PRODUCTION');

  const deployments = await requestVercel(
    `${VERCEL_API_URL}/v6/deployments?projectId=${encodeURIComponent(projectId)}&limit=1${teamId ? `&teamId=${encodeURIComponent(teamId)}` : ''}`,
    accessToken,
  );
  if (!Array.isArray(deployments?.deployments) || !deployments.deployments.length) {
    throw createServiceError(409, 'VERCEL_PROJECT_NOT_INITIALIZED');
  }

  await ProviderConfigurationAudit.create({
    providerId: provider._id,
    providerCode: 'vercel',
    action: 'deploy-preview',
    changedFields: ['VERCEL_STAGING_BRANCH'],
    version: configuration.version,
    userId: user._id,
    userName: user.name || user.username || user.email || '',
  });

  const deployment = await requestVercel(`${VERCEL_API_URL}/v13/deployments${teamQuery}`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      project: projectId,
      gitSource: { type: gitLink.type, repoId: String(gitLink.repoId), ref: branch },
    }),
  });
  if (typeof deployment?.id !== 'string' || typeof deployment?.url !== 'string') {
    throw createServiceError(502, 'VERCEL_API_INVALID_RESPONSE');
  }

  return {
    deploymentId: deployment.id,
    url: getPreviewDeploymentUrl(deployment.url),
    state: typeof deployment.readyState === 'string' ? deployment.readyState : 'QUEUED',
    branch,
  };
};

module.exports = { deployVercelPreview };
