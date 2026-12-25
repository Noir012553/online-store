const express = require('express');
const { protect, superAdmin } = require('../middleware/authMiddleware');
const deploymentController = require('../controllers/deploymentController');

const router = express.Router();
router.use('/config/runner-token/reveal', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});
router.get('/source-control/:provider/callback', deploymentController.completeSourceControlOAuth);
router.use(protect, superAdmin);
router.post('/config/runner-token/reveal', deploymentController.revealRunnerToken);
router.get('/source-control/config', deploymentController.getSourceControlConfig);
router.post('/source-control/:provider/connect', deploymentController.startSourceControlOAuth);
router.get('/source-control/:provider/repositories', deploymentController.getSourceRepositories);
router.get('/source-control/:provider/repositories/:repositoryId/branches', deploymentController.getSourceBranches);
router.get('/source-control/:provider/repositories/:repositoryId/commits', deploymentController.getSourceCommits);
router.get('/source-control/staging-status', deploymentController.getStagingDeploymentStatus);
router.post('/source-control/deploy-preview', deploymentController.deploySourceRevision);
router.get('/source-control/deploy-preview/:jobId', deploymentController.getDeployRevisionJob);
router.post('/source-control/staging-verification', deploymentController.verifyStagingRevision);
router.get('/config', deploymentController.getConfig);
router.put('/config', deploymentController.updateConfig);
router.get('/status', deploymentController.getStatus);
router.post('/preflight', deploymentController.preflight);
router.post('/cutover', deploymentController.startCutover);
router.post('/rollback', deploymentController.rollback);
router.get('/jobs/:jobId', deploymentController.getJob);
router.get('/audit', deploymentController.getAudit);

module.exports = router;
