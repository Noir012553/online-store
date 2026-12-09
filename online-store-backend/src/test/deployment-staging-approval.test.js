const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const originalLoad = Module._load;
let configuration;
const getPath = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
const providerRuntimeConfiguration = {
  findOne: () => ({ lean: async () => configuration }),
  findOneAndUpdate: async (_filter, update) => {
    configuration ||= { providerCode: 'deployment_source_control', values: {} };
    for (const [path, value] of Object.entries(update.$set || {})) {
      const keys = path.split('.');
      let target = configuration;
      while (keys.length > 1) {
        const key = keys.shift();
        target[key] ||= {};
        target = target[key];
      }
      target[keys[0]] = value;
    }
    return configuration;
  },
  updateOne: async (filter, update) => {
    if (!configuration || getPath(configuration, 'providerCode') !== filter.providerCode) return { modifiedCount: 0 };
    const matches = Object.entries(filter).every(([path, expected]) => {
      const actual = getPath(configuration, path);
      if (expected && typeof expected === 'object' && expected.$gt) return new Date(actual) > expected.$gt;
      return actual === expected;
    });
    if (!matches) return { modifiedCount: 0 };
    for (const [path, value] of Object.entries(update.$set || {})) {
      const keys = path.split('.');
      let target = configuration;
      while (keys.length > 1) {
        const key = keys.shift();
        target[key] ||= {};
        target = target[key];
      }
      target[keys[0]] = value;
    }
    return { modifiedCount: 1 };
  },
};

Module._load = function (request, parent, isMain) {
  if (request === '../models/ProviderRuntimeConfiguration' && parent?.filename.endsWith('/deploymentStagingApprovalService.js')) {
    return providerRuntimeConfiguration;
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { clearStagingRevision, createStagingApproval, consumeStagingApproval, saveStagingDeployment } = require('../services/deploymentStagingApprovalService');
Module._load = originalLoad;

const revision = {
  provider: 'github', repositoryId: '1234', fullName: 'org/store', branch: 'staging', sha: 'A'.repeat(40),
};
const deployments = [
  { provider: 'vercel', deploymentId: 'dpl-preview', sha: revision.sha },
  { provider: 'render', deploymentId: 'dep-staging', sha: revision.sha },
];

test.beforeEach(() => {
  configuration = { providerCode: 'deployment_source_control', values: {} };
});

const recordDeployment = async (selectedRevision = revision, selectedDeployments = deployments) => {
  const attemptId = await clearStagingRevision();
  await saveStagingDeployment({ revision: selectedRevision, deployments: selectedDeployments, updatedBy: 'admin-id', attemptId });
};

test('requires matching dual-provider deployment before recording smoke-test approval', async () => {
  await assert.rejects(createStagingApproval({ revision, confirmed: true, userId: 'admin-id' }), { message: 'STAGING_DEPLOYMENT_NOT_CURRENT' });
  await recordDeployment();
  await assert.rejects(createStagingApproval({ revision, confirmed: false, userId: 'admin-id' }), { message: 'STAGING_VERIFICATION_REQUIRED' });
  const approval = await createStagingApproval({ revision, confirmed: true, userId: 'admin-id' });
  assert.equal(approval.sha, revision.sha.toLowerCase());
  assert.ok(approval.id);
});

test('approval is revision-bound, one-use, and invalidated by another deployment', async () => {
  await recordDeployment();
  const approval = await createStagingApproval({ revision, confirmed: true, userId: 'admin-id' });
  assert.equal(await consumeStagingApproval({ approvalId: approval.id, revision: { ...revision, sha: 'b'.repeat(40) } }), false);
  assert.equal(await consumeStagingApproval({ approvalId: approval.id, revision }), true);
  assert.equal(await consumeStagingApproval({ approvalId: approval.id, revision }), false);

  await createStagingApprovalAfterNewDeployment();

  async function createStagingApprovalAfterNewDeployment() {
    const nextRevision = { ...revision, sha: 'b'.repeat(40) };
    await clearStagingRevision();
    await assert.rejects(createStagingApproval({ revision: nextRevision, confirmed: true, userId: 'admin-id' }), { message: 'STAGING_DEPLOYMENT_NOT_CURRENT' });
  }
});

test('rejects an older provider response after a newer deployment starts', async () => {
  const staleAttemptId = await clearStagingRevision();
  const currentAttemptId = await clearStagingRevision();
  await assert.rejects(saveStagingDeployment({ revision, deployments, updatedBy: 'admin-id', attemptId: staleAttemptId }), { message: 'STAGING_DEPLOYMENT_SUPERSEDED' });
  await saveStagingDeployment({ revision, deployments, updatedBy: 'admin-id', attemptId: currentAttemptId });
});

test('rejects expired staging approvals', async () => {
  await recordDeployment();
  const approval = await createStagingApproval({ revision, confirmed: true, userId: 'admin-id' });
  configuration.values.stagingApproval.expiresAt = new Date(Date.now() - 1);
  assert.equal(await consumeStagingApproval({ approvalId: approval.id, revision }), false);
});

test('rejects incomplete provider deployment records', async () => {
  const attemptId = await clearStagingRevision();
  await assert.rejects(saveStagingDeployment({ revision, deployments: deployments.slice(0, 1), updatedBy: 'admin-id', attemptId }), { message: 'STAGING_DEPLOYMENT_INCOMPLETE' });
});
