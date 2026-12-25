const { randomUUID } = require('node:crypto');
const ProviderRuntimeConfiguration = require('../models/ProviderRuntimeConfiguration');

const PROVIDER_CODE = 'deployment_source_control';
const APPROVAL_TTL_MS = 4 * 60 * 60 * 1000;
const stagingRevisionFields = ['provider', 'repositoryId', 'fullName', 'branch', 'sha'];

const normalizeRevision = (revision) => {
  if (!revision || !['github', 'gitlab'].includes(revision.provider)
    || typeof revision.repositoryId !== 'string' || !/^\d{1,32}$/.test(revision.repositoryId)
    || typeof revision.fullName !== 'string' || revision.fullName.length > 256 || !/^[^/\s]+\/[^/\s]+$/.test(revision.fullName)
    || typeof revision.branch !== 'string' || !revision.branch.trim() || revision.branch.length > 256 || /[\u0000-\u001f\u007f]/.test(revision.branch)
    || typeof revision.sha !== 'string' || !/^[a-f0-9]{40,64}$/i.test(revision.sha)) {
    throw new Error('INVALID_STAGING_REVISION');
  }
  return {
    provider: revision.provider,
    repositoryId: revision.repositoryId,
    fullName: revision.fullName,
    branch: revision.branch,
    sha: revision.sha.toLowerCase(),
    target: 'vercel-render',
  };
};

// Tạo mới record runtime config nếu chưa tồn tại (upsert): tránh updateOne no-op
// khiến saveStagingDeployment match 0 doc và báo nhầm STAGING_DEPLOYMENT_SUPERSEDED.
const clearStagingRevision = async (updatedBy) => {
  const attemptId = randomUUID();
  await ProviderRuntimeConfiguration.findOneAndUpdate(
    { providerCode: PROVIDER_CODE },
    { $set: { 'values.stagingDeployment': null, 'values.stagingApproval': null, 'values.stagingAttemptId': attemptId, updatedBy } },
    { upsert: true, setDefaultsOnInsert: true },
  );
  return attemptId;
};

const saveStagingDeployment = async ({ revision, deployments, updatedBy, attemptId }) => {
  const normalized = normalizeRevision(revision);
  if (!Array.isArray(deployments) || !['vercel', 'render'].every((provider) =>
    deployments.some((deployment) => deployment.provider === provider && !deployment.error
      && deployment.sha?.toLowerCase() === normalized.sha && deployment.deploymentId))) {
    throw new Error('STAGING_DEPLOYMENT_INCOMPLETE');
  }
  const result = await ProviderRuntimeConfiguration.updateOne(
    { providerCode: PROVIDER_CODE, 'values.stagingAttemptId': attemptId },
    {
      $set: {
        'values.stagingDeployment': { ...normalized, deploymentIds: deployments.map(({ provider, deploymentId }) => ({ provider, deploymentId })), acceptedAt: new Date(), acceptedBy: updatedBy },
        'values.stagingApproval': null,
        updatedBy,
      },
      $inc: { version: 1 },
    },
  );
  if (result.modifiedCount !== 1) throw new Error('STAGING_DEPLOYMENT_SUPERSEDED');
};

const createStagingApproval = async ({ revision, confirmed, userId }) => {
  if (confirmed !== true) throw new Error('STAGING_VERIFICATION_REQUIRED');
  const normalized = normalizeRevision(revision);
  const configuration = await ProviderRuntimeConfiguration.findOne({ providerCode: PROVIDER_CODE }).lean();
  const deployment = configuration?.values?.stagingDeployment;
  if (!deployment || stagingRevisionFields.some((field) => deployment[field] !== normalized[field])
    || deployment.target !== 'vercel-render'
    || !Array.isArray(deployment.deploymentIds)
    || !['vercel', 'render'].every((provider) => deployment.deploymentIds.some((entry) => entry.provider === provider && entry.deploymentId))) {
    throw new Error('STAGING_DEPLOYMENT_NOT_CURRENT');
  }

  const approval = {
    id: randomUUID(),
    ...normalized,
    approvedAt: new Date(),
    expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
    approvedBy: userId,
  };
  const result = await ProviderRuntimeConfiguration.updateOne({
    providerCode: PROVIDER_CODE,
    'values.stagingDeployment.target': 'vercel-render',
    ...Object.fromEntries(stagingRevisionFields.map((field) => [`values.stagingDeployment.${field}`, normalized[field]])),
  }, { $set: { 'values.stagingApproval': approval, updatedBy: userId } });
  if (result.modifiedCount !== 1) throw new Error('STAGING_DEPLOYMENT_NOT_CURRENT');
  return { id: approval.id, expiresAt: approval.expiresAt, sha: approval.sha };
};

const consumeStagingApproval = async ({ approvalId, revision }) => {
  const normalized = normalizeRevision(revision);
  if (typeof approvalId !== 'string' || !/^[0-9a-f-]{36}$/i.test(approvalId)) return false;
  const result = await ProviderRuntimeConfiguration.updateOne({
    providerCode: PROVIDER_CODE,
    'values.stagingDeployment.target': 'vercel-render',
    ...Object.fromEntries(stagingRevisionFields.map((field) => [`values.stagingDeployment.${field}`, normalized[field]])),
    'values.stagingApproval.id': approvalId,
    'values.stagingApproval.expiresAt': { $gt: new Date() },
    ...Object.fromEntries(stagingRevisionFields.map((field) => [`values.stagingApproval.${field}`, normalized[field]])),
  }, { $set: { 'values.stagingApproval': null } });
  return result.modifiedCount === 1;
};

module.exports = { clearStagingRevision, createStagingApproval, consumeStagingApproval, normalizeRevision, saveStagingDeployment };
