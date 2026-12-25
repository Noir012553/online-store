const asyncHandler = require('express-async-handler');
const DeploymentAudit = require('../models/DeploymentAudit');
const ProviderRuntimeAudit = require('../models/ProviderRuntimeAudit');
const User = require('../models/User');
const { callDeploymentRouter } = require('../services/deploymentRouterService');
const { getDeploymentRouterConfigStatus, getStoredDeploymentRunnerToken, saveDeploymentRouterConfig } = require('../services/deploymentRouterConfigService');
const sourceControlService = require('../services/deploymentSourceControlService');
const sourceOAuthService = require('../services/deploymentSourceOAuthService');
const { getAllowedBrowserOrigins } = require('../services/storefrontOriginService');
const stagingApprovalService = require('../services/deploymentStagingApprovalService');
const deploymentPreviewJobService = require('../services/deploymentPreviewJobService');

const noStore = (res) => res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
const allowedModes = new Set(['tunnel', 'vercel-render']);
const deploymentRouterErrorCode = (error) => {
  if (['DEPLOYMENT_ROUTER_CONFIG_STORE_UNAVAILABLE', 'DEPLOYMENT_ROUTER_AUTH_FAILED'].includes(error.message)) return error.message;
  return error.message === 'DEPLOYMENT_ROUTER_NOT_CONFIGURED' ? error.message : 'DEPLOYMENT_ROUTER_UNAVAILABLE';
};
const deploymentRouterErrorStatus = (code) =>
  ['DEPLOYMENT_ROUTER_UNAVAILABLE', 'DEPLOYMENT_ROUTER_AUTH_FAILED'].includes(code) ? 502 : 503;

exports.getConfig = asyncHandler(async (req, res) => {
  noStore(res);
  try {
    return res.json({ success: true, data: await getDeploymentRouterConfigStatus() });
  } catch (error) {
    return res.status(error.message === 'DEPLOYMENT_ROUTER_CONFIG_STORE_UNAVAILABLE' ? 503 : 500).json({
      success: false,
      code: error.message === 'DEPLOYMENT_ROUTER_CONFIG_STORE_UNAVAILABLE' ? error.message : 'DEPLOYMENT_ROUTER_CONFIG_UNAVAILABLE',
    });
  }
});

exports.revealRunnerToken = asyncHandler(async (req, res) => {
  noStore(res);
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).length !== 1 || typeof body.password !== 'string') {
    return res.status(400).json({ success: false, code: 'INVALID_REVEAL_REQUEST' });
  }

  try {
    const user = await User.findById(req.user._id);
    if (!user || !user.password || !(await user.matchPassword(body.password))) {
      return res.status(401).json({ success: false, code: 'REAUTHENTICATION_FAILED' });
    }

    const value = await getStoredDeploymentRunnerToken();
    if (!value) return res.status(404).json({ success: false, code: 'DEPLOYMENT_RUNNER_TOKEN_NOT_CONFIGURED' });

    await ProviderRuntimeAudit.create({
      providerCode: 'deployment_router',
      action: 'reveal',
      changedFields: ['DEPLOYMENT_RUNNER_TOKEN'],
      userId: req.user._id,
      userName: String(req.user.name || req.user.username || req.user.email || req.user._id).slice(0, 160),
    });
    return res.json({ success: true, data: { key: 'DEPLOYMENT_RUNNER_TOKEN', value } });
  } catch (error) {
    const unavailable = error.message === 'DEPLOYMENT_ROUTER_CONFIG_STORE_UNAVAILABLE';
    return res.status(unavailable ? 503 : 500).json({
      success: false,
      code: unavailable ? error.message : 'DEPLOYMENT_RUNNER_TOKEN_REVEAL_FAILED',
    });
  }
});

exports.updateConfig = asyncHandler(async (req, res) => {
  noStore(res);
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !['routerUrl', 'controlToken', 'workerOrigins', 'runnerId', 'runnerToken', 'runnerTokenFilePath', 'readinessChecklist', 'password'].includes(key))
    || typeof body.routerUrl !== 'string'
    || (Object.hasOwn(body, 'controlToken') && typeof body.controlToken !== 'string')
    || (Object.hasOwn(body, 'workerOrigins') && (!body.workerOrigins || typeof body.workerOrigins !== 'object' || Array.isArray(body.workerOrigins) || Object.keys(body.workerOrigins).some((key) => !['TUNNEL_FRONTEND_ORIGIN', 'TUNNEL_BACKEND_ORIGIN', 'VERCEL_FRONTEND_ORIGIN', 'RENDER_BACKEND_ORIGIN'].includes(key))))
    || (Object.hasOwn(body, 'runnerId') && typeof body.runnerId !== 'string')
    || (Object.hasOwn(body, 'runnerToken') && typeof body.runnerToken !== 'string')
    || (Object.hasOwn(body, 'runnerTokenFilePath') && typeof body.runnerTokenFilePath !== 'string')
    || (Object.hasOwn(body, 'readinessChecklist') && (!body.readinessChecklist || typeof body.readinessChecklist !== 'object' || Array.isArray(body.readinessChecklist) || Object.keys(body.readinessChecklist).some((key) => !['WORKER_DEPLOYED', 'RUNNER_CONFIGURED', 'STAGING_VERIFIED'].includes(key))))
    || typeof body.password !== 'string') {
    return res.status(400).json({ success: false, code: 'INVALID_DEPLOYMENT_ROUTER_CONFIG' });
  }

  const user = await User.findById(req.user._id);
  if (!user || !(await user.matchPassword(body.password))) {
    return res.status(401).json({ success: false, code: 'REAUTHENTICATION_FAILED' });
  }

  try {
    const saved = await saveDeploymentRouterConfig({
      routerUrl: body.routerUrl,
      controlToken: body.controlToken,
      workerOrigins: body.workerOrigins,
      runnerId: body.runnerId,
      runnerToken: body.runnerToken,
      runnerTokenFilePath: body.runnerTokenFilePath,
      readinessChecklist: body.readinessChecklist,
      updatedBy: req.user._id,
    });
    await ProviderRuntimeAudit.create({
      providerCode: 'deployment_router',
      action: 'update',
      changedFields: saved.changedFields,
      userId: req.user._id,
      userName: String(req.user.name || req.user.username || req.user.email || req.user._id).slice(0, 160),
    });
    return res.json({ success: true, data: { version: saved.version, routerUrl: saved.routerUrl, controlTokenUpdated: saved.controlTokenUpdated, runnerTokenUpdated: saved.runnerTokenUpdated } });
  } catch (error) {
    const knownErrors = ['DEPLOYMENT_ROUTER_CONFIG_STORE_UNAVAILABLE', 'INVALID_DEPLOYMENT_ROUTER_URL', 'INVALID_DEPLOYMENT_CONTROL_TOKEN', 'DEPLOYMENT_CONTROL_TOKEN_REQUIRED', 'INVALID_DEPLOYMENT_ORIGIN', 'INVALID_DEPLOYMENT_RUNNER_ID', 'INVALID_DEPLOYMENT_RUNNER_TOKEN', 'INVALID_DEPLOYMENT_RUNNER_TOKEN_FILE', 'INVALID_DEPLOYMENT_CHECKLIST'];
    const code = knownErrors.includes(error.message) ? error.message : 'DEPLOYMENT_ROUTER_CONFIG_SAVE_FAILED';
    const status = code === 'DEPLOYMENT_ROUTER_CONFIG_STORE_UNAVAILABLE' ? 503 : knownErrors.includes(code) ? 400 : 500;
    return res.status(status).json({ success: false, code });
  }
});

const sourceControlError = (res, error) => {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  const code = typeof error.errorCode === 'string' ? error.errorCode : 'SOURCE_CONTROL_REQUEST_FAILED';
  // Kèm chi tiết lỗi từng provider (nếu có) để admin biết nguyên nhân cụ thể.
  const body = Array.isArray(error.details) ? { success: false, code, details: error.details } : { success: false, code };
  return res.status(status).json(body);
};

const authenticateDeploymentAction = async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.password !== 'string') {
    noStore(res);
    res.status(400).json({ success: false, code: 'REAUTHENTICATION_REQUIRED' });
    return false;
  }
  const user = await User.findById(req.user._id);
  if (!user || !user.password || !(await user.matchPassword(body.password))) {
    noStore(res);
    res.status(401).json({ success: false, code: 'REAUTHENTICATION_FAILED' });
    return false;
  }
  return true;
};

exports.getSourceControlConfig = asyncHandler(async (req, res) => {
  noStore(res);
  try {
    res.json({ success: true, data: await sourceControlService.getSourceControlStatus(req.user._id) });
  } catch (error) {
    return sourceControlError(res, error);
  }
});

exports.startSourceControlOAuth = asyncHandler(async (req, res) => {
  noStore(res);
  try {
    const authorizationUrl = await sourceOAuthService.createAuthorizationUrl({
      provider: req.params.provider,
      userId: req.user._id,
      authVersion: req.user.authVersion || '0',
      returnOrigin: req.get('origin'),
      allowedOrigins: await getAllowedBrowserOrigins(),
    });
    return res.json({ success: true, data: { authorizationUrl } });
  } catch (error) {
    return sourceControlError(res, error);
  }
});

exports.completeSourceControlOAuth = asyncHandler(async (req, res) => {
  noStore(res);
  res.set('Referrer-Policy', 'no-referrer');
  let oauthState;
  try {
    oauthState = await sourceOAuthService.consumeOAuthState({ provider: req.params.provider, state: req.query.state });
  } catch (error) {
    return sourceControlError(res, error);
  }

  const returnUrl = new URL('/admin/deployment', oauthState.returnOrigin);
  if (req.query.error) {
    return res.redirect(303, `${returnUrl.toString()}?sourceControl=cancelled`);
  }

  try {
    const user = await User.findById(oauthState.userId).select('+authVersion');
    if (!user || user.isDeleted || user.role !== 'super-admin' || (user.authVersion || '0') !== oauthState.authVersion) {
      return res.redirect(303, `${returnUrl.toString()}?sourceControl=unauthorized`);
    }
    const tokens = await sourceOAuthService.exchangeAuthorizationCode({
      provider: req.params.provider,
      code: req.query.code,
      codeVerifier: oauthState.codeVerifier,
    });
    await sourceControlService.saveOAuthConnection({
      provider: req.params.provider,
      userId: user._id,
      userName: String(user.name || user.username || user.email || user._id).slice(0, 160),
      tokens,
    });
    return res.redirect(303, `${returnUrl.toString()}?sourceControl=connected`);
  } catch {
    return res.redirect(303, `${returnUrl.toString()}?sourceControl=failed`);
  }
});

exports.getSourceRepositories = asyncHandler(async (req, res) => {
  noStore(res);
  try {
    return res.json({ success: true, data: await sourceControlService.getRepositories(req.params.provider, req.user._id) });
  } catch (error) {
    return sourceControlError(res, error);
  }
});

exports.getSourceBranches = asyncHandler(async (req, res) => {
  noStore(res);
  try {
    return res.json({ success: true, data: await sourceControlService.getBranches(req.params.provider, req.params.repositoryId, req.user._id) });
  } catch (error) {
    return sourceControlError(res, error);
  }
});

exports.getSourceCommits = asyncHandler(async (req, res) => {
  noStore(res);
  try {
    return res.json({ success: true, data: await sourceControlService.getCommits(req.params.provider, req.params.repositoryId, req.query.branch, req.user._id) });
  } catch (error) {
    return sourceControlError(res, error);
  }
});

exports.getStagingDeploymentStatus = asyncHandler(async (req, res) => {
  noStore(res);
  try {
    const data = await sourceControlService.getStagingDeploymentStatus(req.query);
    return res.json({ success: true, data });
  } catch (error) {
    return sourceControlError(res, error);
  }
});

exports.deploySourceRevision = asyncHandler(async (req, res) => {
  noStore(res);
  const body = req.body;
  const allowedFields = ['provider', 'repositoryId', 'fullName', 'branch', 'sha', 'target', 'password'];
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !allowedFields.includes(key))
    || allowedFields.some((key) => typeof body[key] !== 'string')) {
    return res.status(400).json({ success: false, code: 'INVALID_DEPLOYMENT_REVISION' });
  }
  if (!await authenticateDeploymentAction(req, res)) return;

  const revision = {
    provider: body.provider,
    repositoryId: body.repositoryId,
    fullName: body.fullName,
    branch: body.branch,
    sha: body.sha,
    target: body.target,
  };
  const user = req.user;
  // Khởi tạo job chạy nền rồi trả 202 ngay: tránh giữ kết nối dài qua Worker/tunnel
  // (nguyên nhân lỗi 502/timeout). Frontend poll GET deploy-preview/:jobId để lấy kết quả.
  const jobId = deploymentPreviewJobService.startJob(async () => {
    const attemptId = await stagingApprovalService.clearStagingRevision(user._id);
    const data = await sourceControlService.deployRevision({ ...revision, user });
    if (data.success && revision.target === 'vercel-render') {
      await stagingApprovalService.saveStagingDeployment({
        revision,
        deployments: data.deployments,
        updatedBy: user._id,
        attemptId,
      });
    }
    return data;
  });
  return res.status(202).json({ success: true, data: { jobId, status: 'processing' } });
});

exports.getDeployRevisionJob = asyncHandler(async (req, res) => {
  noStore(res);
  const { jobId } = req.params;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) {
    return res.status(400).json({ success: false, code: 'INVALID_DEPLOYMENT_JOB_ID' });
  }
  const job = deploymentPreviewJobService.getJob(jobId);
  if (!job) return res.status(404).json({ success: false, code: 'DEPLOYMENT_JOB_NOT_FOUND' });
  return res.json({ success: true, data: job });
});

const toAuditRevision = ({ provider, repositoryId, fullName, branch, sha }) => ({ provider, repositoryId, fullName, branch, sha });

const audit = async (req, action, outcome, { mode = null, jobId = null, revision = null, writerHandoffConfirmed = false } = {}) => {
  if (process.env.DEPLOYMENT_CANDIDATE_READ_ONLY === 'true') return;
  await DeploymentAudit.create({
    action,
    actorId: req.user._id,
    actorName: String(req.user.name || req.user.username || req.user.email || req.user._id).slice(0, 160),
    mode,
    jobId,
    revision,
    writerHandoffConfirmed,
    outcome,
  });
};

const relay = async (req, res, action, path, options = {}, fields = {}) => {
  noStore(res);
  try {
    const result = await callDeploymentRouter(path, options);
    await audit(req, action, result.data?.status || (result.data?.passed === false ? 'failed' : result.status < 300 ? 'success' : 'rejected'), {
      mode: fields.mode || result.data?.mode || null,
      jobId: result.data?.id || fields.jobId || null,
      revision: fields.revision || null,
      writerHandoffConfirmed: fields.writerHandoffConfirmed === true,
    });
    return res.status(result.status).json(result.data);
  } catch (error) {
    const code = deploymentRouterErrorCode(error);
    await audit(req, action, code === 'DEPLOYMENT_ROUTER_UNAVAILABLE' ? 'unavailable' : 'not-configured', fields);
    return res.status(deploymentRouterErrorStatus(code)).json({ success: false, code });
  }
};

exports.getStatus = asyncHandler(async (req, res) => {
  const enabled = process.env.DEPLOYMENT_SWITCH_ENABLED === 'true';
  noStore(res);
  try {
    const result = await callDeploymentRouter('/__deployment/status');
    await audit(req, 'status', result.status < 300 ? 'success' : 'rejected', { mode: result.data?.mode || null });
    return res.status(result.status).json({ ...result.data, switchEnabled: enabled });
  } catch (error) {
    const code = deploymentRouterErrorCode(error);
    await audit(req, 'status', code === 'DEPLOYMENT_ROUTER_UNAVAILABLE' ? 'unavailable' : 'not-configured');
    return res.status(deploymentRouterErrorStatus(code)).json({ success: false, code, switchEnabled: enabled });
  }
});

const switchingDisabled = async (req, res, action) => {
  if (process.env.DEPLOYMENT_SWITCH_ENABLED === 'true') return false;
  noStore(res);
  await audit(req, action, 'disabled');
  res.status(503).json({ success: false, code: 'DEPLOYMENT_SWITCH_DISABLED' });
  return true;
};

exports.preflight = asyncHandler(async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).length !== 1 || !allowedModes.has(body.mode)) {
    noStore(res);
    return res.status(400).json({ success: false, code: 'INVALID_DEPLOYMENT_MODE' });
  }
  return relay(req, res, 'preflight', '/__deployment/preflight', {
    method: 'POST', body: { mode: body.mode, actorId: String(req.user._id) },
  }, { mode: body.mode });
});

exports.verifyStagingRevision = asyncHandler(async (req, res) => {
  noStore(res);
  const body = req.body;
  const allowedFields = ['provider', 'repositoryId', 'fullName', 'branch', 'sha', 'confirmed', 'password'];
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !allowedFields.includes(key))
    || allowedFields.some((key) => typeof body[key] !== 'string' && key !== 'confirmed')
    || body.confirmed !== true) {
    return res.status(400).json({ success: false, code: 'STAGING_VERIFICATION_REQUIRED' });
  }
  if (!await authenticateDeploymentAction(req, res)) return;
  try {
    const deploymentStatus = await sourceControlService.getStagingDeploymentStatus(body);
    if (!deploymentStatus.ready) {
      return res.status(409).json({ success: false, code: 'STAGING_DEPLOYMENTS_NOT_READY', data: deploymentStatus });
    }
    const data = await stagingApprovalService.createStagingApproval({
      revision: body,
      confirmed: body.confirmed,
      userId: req.user._id,
    });
    await audit(req, 'staging-verification', 'approved', { mode: 'vercel-render', revision: toAuditRevision(body) });
    return res.json({ success: true, data });
  } catch (error) {
    const knownErrors = ['INVALID_STAGING_REVISION', 'STAGING_VERIFICATION_REQUIRED', 'STAGING_DEPLOYMENT_NOT_CURRENT', 'STAGING_DEPLOYMENTS_NOT_READY'];
    const code = knownErrors.includes(error.message) ? error.message : 'STAGING_VERIFICATION_FAILED';
    return res.status(code === 'STAGING_DEPLOYMENTS_NOT_READY' ? 409 : knownErrors.includes(code) ? 400 : 500).json({ success: false, code });
  }
});

exports.startCutover = asyncHandler(async (req, res) => {
  if (await switchingDisabled(req, res, 'cutover')) return;
  const body = req.body;
  const allowedFields = ['confirmed', 'writerHandoffConfirmed', 'approvalId', 'provider', 'repositoryId', 'fullName', 'branch', 'sha'];
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !allowedFields.includes(key))
    || allowedFields.some((key) => typeof body[key] !== 'string' && key !== 'confirmed' && key !== 'writerHandoffConfirmed')
    || body.confirmed !== true || body.writerHandoffConfirmed !== true) {
    noStore(res);
    return res.status(400).json({ success: false, code: 'CUTOVER_CONFIRMATION_REQUIRED' });
  }
  try {
    const consumed = await stagingApprovalService.consumeStagingApproval({ approvalId: body.approvalId, revision: toAuditRevision(body) });
    if (!consumed) {
      noStore(res);
      await audit(req, 'cutover', 'staging-approval-rejected', { mode: 'vercel-render', revision: toAuditRevision(body) });
      return res.status(409).json({ success: false, code: 'STAGING_APPROVAL_REQUIRED' });
    }
  } catch (error) {
    noStore(res);
    return res.status(400).json({ success: false, code: error.message === 'INVALID_STAGING_REVISION' ? error.message : 'STAGING_APPROVAL_REQUIRED' });
  }
  return relay(req, res, 'cutover', '/__deployment/cutover', {
    method: 'POST', body: { mode: 'vercel-render', confirmed: true, writerHandoffConfirmed: true, actorId: String(req.user._id) },
  }, { mode: 'vercel-render', revision: toAuditRevision(body), writerHandoffConfirmed: true });
});

exports.rollback = asyncHandler(async (req, res) => {
  if (await switchingDisabled(req, res, 'rollback')) return;
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).length !== 3 || body.confirmed !== true || body.renderStopped !== true || body.writerHandoffConfirmed !== true) {
    noStore(res);
    return res.status(400).json({ success: false, code: 'ROLLBACK_CONFIRMATION_REQUIRED' });
  }
  return relay(req, res, 'rollback', '/__deployment/rollback', {
    method: 'POST', body: { confirmed: true, renderStopped: true, writerHandoffConfirmed: true, actorId: String(req.user._id) },
  }, { mode: 'tunnel', writerHandoffConfirmed: true });
});

exports.getJob = asyncHandler(async (req, res) => {
  const { jobId } = req.params;
  noStore(res);
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) {
    return res.status(400).json({ success: false, code: 'INVALID_DEPLOYMENT_JOB_ID' });
  }
  try {
    const result = await callDeploymentRouter(`/__deployment/jobs/${jobId}`);
    return res.status(result.status).json(result.data);
  } catch (error) {
    const code = deploymentRouterErrorCode(error);
    return res.status(deploymentRouterErrorStatus(code)).json({ success: false, code });
  }
});

exports.getAudit = asyncHandler(async (req, res) => {
  noStore(res);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const events = await DeploymentAudit.find().sort({ createdAt: -1 }).limit(limit).lean();
  let controlPlaneEvents = [];
  try {
    const response = await callDeploymentRouter('/__deployment/audit');
    controlPlaneEvents = response.data?.events || [];
  } catch {}
  res.json({ success: true, data: events, controlPlaneEvents });
});
