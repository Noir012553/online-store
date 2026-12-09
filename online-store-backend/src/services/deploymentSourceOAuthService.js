const crypto = require('node:crypto');
const DeploymentSourceOAuthState = require('../models/DeploymentSourceOAuthState');
const { encryptSecret, decryptSecret } = require('./vnpayRuntimeConfigService');

const STATE_TTL_MS = 10 * 60 * 1000;
const PROVIDER_CONFIG = {
  github: {
    clientId: 'GITHUB_OAUTH_CLIENT_ID',
    clientSecret: 'GITHUB_OAUTH_CLIENT_SECRET',
    callbackUrl: 'GITHUB_OAUTH_CALLBACK_URL',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'repo',
  },
  gitlab: {
    clientId: 'GITLAB_OAUTH_CLIENT_ID',
    clientSecret: 'GITLAB_OAUTH_CLIENT_SECRET',
    callbackUrl: 'GITLAB_OAUTH_CALLBACK_URL',
    authorizeUrl: 'https://gitlab.com/oauth/authorize',
    tokenUrl: 'https://gitlab.com/oauth/token',
    scope: 'read_api read_repository',
  },
};

const createOAuthError = (statusCode, errorCode) => Object.assign(new Error(errorCode), { statusCode, errorCode, exposeMessage: true });
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const getProviderConfig = (provider) => {
  const config = PROVIDER_CONFIG[provider];
  if (!config) throw createOAuthError(400, 'INVALID_SOURCE_CONTROL_PROVIDER');
  const clientId = process.env[config.clientId];
  const callbackUrl = process.env[config.callbackUrl];
  const clientSecret = process.env[config.clientSecret];
  if (!clientId || !clientSecret || !callbackUrl) throw createOAuthError(503, 'SOURCE_CONTROL_OAUTH_NOT_CONFIGURED');
  let callback;
  try { callback = new URL(callbackUrl); } catch { throw createOAuthError(503, 'SOURCE_CONTROL_OAUTH_NOT_CONFIGURED'); }
  const localHttp = process.env.NODE_ENV !== 'production' && callback.protocol === 'http:'
    && ['localhost', '127.0.0.1'].includes(callback.hostname);
  if ((callback.protocol !== 'https:' && !localHttp) || callback.username || callback.password || callback.search || callback.hash) {
    throw createOAuthError(503, 'SOURCE_CONTROL_OAUTH_NOT_CONFIGURED');
  }
  return { ...config, clientId, clientSecret, callbackUrl: callback.toString() };
};

const normalizeReturnOrigin = (origin, allowedOrigins) => {
  if (typeof origin !== 'string' || origin.length > 2048) throw createOAuthError(400, 'INVALID_OAUTH_RETURN_ORIGIN');
  let parsed;
  try { parsed = new URL(origin); } catch { throw createOAuthError(400, 'INVALID_OAUTH_RETURN_ORIGIN'); }
  const localHttp = process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:'
    && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  const builderPreview = parsed.protocol === 'https:' && /\.builderio\.(xyz|dev)$/i.test(parsed.hostname);
  if ((parsed.protocol !== 'https:' && !localHttp) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash
    || (!builderPreview && !localHttp && !allowedOrigins.includes(parsed.origin))) {
    throw createOAuthError(400, 'INVALID_OAUTH_RETURN_ORIGIN');
  }
  return parsed.origin;
};

const createAuthorizationUrl = async ({ provider, userId, authVersion, returnOrigin, allowedOrigins }) => {
  const config = getProviderConfig(provider);
  if (!/^[a-f\d]{24}$/i.test(String(userId)) || typeof authVersion !== 'string') {
    throw createOAuthError(401, 'SOURCE_CONTROL_OAUTH_ADMIN_REQUIRED');
  }
  const origin = normalizeReturnOrigin(returnOrigin, allowedOrigins);
  const state = crypto.randomBytes(32).toString('base64url');
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  try {
    await DeploymentSourceOAuthState.create({
      stateHash: sha256(state),
      provider,
      userId,
      authVersion,
      returnOrigin: origin,
      encryptedCodeVerifier: encryptSecret(codeVerifier),
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    });
  } catch (error) {
    if (error.message === 'PROVIDER_CONFIG_STORE_UNAVAILABLE') throw createOAuthError(503, error.message);
    throw error;
  }

  const authorizationUrl = new URL(config.authorizeUrl);
  authorizationUrl.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callbackUrl,
    response_type: 'code',
    scope: config.scope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  }).toString();
  return authorizationUrl.toString();
};

const consumeOAuthState = async ({ provider, state }) => {
  if (typeof state !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(state)) throw createOAuthError(400, 'INVALID_SOURCE_CONTROL_OAUTH_STATE');
  const saved = await DeploymentSourceOAuthState.findOneAndDelete({
    provider,
    stateHash: sha256(state),
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!saved) throw createOAuthError(400, 'INVALID_SOURCE_CONTROL_OAUTH_STATE');
  try {
    return {
      userId: saved.userId,
      authVersion: saved.authVersion,
      returnOrigin: saved.returnOrigin,
      codeVerifier: decryptSecret(saved.encryptedCodeVerifier),
    };
  } catch (error) {
    if (error.message === 'PROVIDER_CONFIG_STORE_UNAVAILABLE') throw createOAuthError(503, error.message);
    throw createOAuthError(503, 'PROVIDER_CONFIG_STORE_UNAVAILABLE');
  }
};

const exchangeAuthorizationCode = async ({ provider, code, codeVerifier }) => {
  const config = getProviderConfig(provider);
  if (typeof code !== 'string' || !code || code.length > 4096) throw createOAuthError(400, 'SOURCE_CONTROL_OAUTH_CODE_MISSING');
  let response;
  try {
    response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.callbackUrl,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw createOAuthError(503, 'SOURCE_CONTROL_OAUTH_EXCHANGE_FAILED');
  }
  if (!response.ok) throw createOAuthError(502, 'SOURCE_CONTROL_OAUTH_EXCHANGE_FAILED');
  let payload;
  try { payload = await response.json(); } catch { throw createOAuthError(502, 'SOURCE_CONTROL_OAUTH_INVALID_RESPONSE'); }
  if (typeof payload.access_token !== 'string' || !payload.access_token || payload.error) {
    throw createOAuthError(502, 'SOURCE_CONTROL_OAUTH_EXCHANGE_FAILED');
  }
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : '',
    expiresAt: Number.isFinite(payload.expires_in) ? new Date(Date.now() + payload.expires_in * 1000) : null,
  };
};

const refreshProviderToken = async (provider, refreshToken) => {
  const config = getProviderConfig(provider);
  let response;
  try {
    response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw createOAuthError(503, 'SOURCE_CONTROL_TOKEN_REFRESH_FAILED');
  }
  if (!response.ok) throw createOAuthError(502, 'SOURCE_CONTROL_TOKEN_REFRESH_FAILED');
  let payload;
  try { payload = await response.json(); } catch { throw createOAuthError(502, 'SOURCE_CONTROL_OAUTH_INVALID_RESPONSE'); }
  if (typeof payload.access_token !== 'string' || !payload.access_token || !Number.isFinite(payload.expires_in)) {
    throw createOAuthError(502, 'SOURCE_CONTROL_TOKEN_REFRESH_FAILED');
  }
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : refreshToken,
    expiresAt: new Date(Date.now() + payload.expires_in * 1000),
  };
};

module.exports = {
  createAuthorizationUrl,
  consumeOAuthState,
  exchangeAuthorizationCode,
  getProviderConfig,
  refreshProviderToken,
  normalizeReturnOrigin,
};
