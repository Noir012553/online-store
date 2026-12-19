const mongoose = require('mongoose');

const deploymentAuditSchema = new mongoose.Schema({
  action: {
    type: String,
    enum: ['status', 'preflight', 'staging-verification', 'cutover', 'rollback'],
    required: true,
  },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  actorName: { type: String, required: true, maxlength: 160 },
  mode: { type: String, enum: ['tunnel', 'vercel-render'], default: null },
  jobId: { type: String, default: null, maxlength: 64 },
  revision: {
    provider: { type: String, enum: ['github', 'gitlab'], default: null },
    repositoryId: { type: String, default: null, maxlength: 32 },
    fullName: { type: String, default: null, maxlength: 256 },
    branch: { type: String, default: null, maxlength: 256 },
    sha: { type: String, default: null, maxlength: 64 },
  },
  writerHandoffConfirmed: { type: Boolean, default: false },
  outcome: { type: String, required: true, maxlength: 40 },
}, { timestamps: { createdAt: true, updatedAt: false } });

deploymentAuditSchema.index({ createdAt: -1 });

deploymentAuditSchema.set('toJSON', {
  transform(_document, returned) {
    delete returned.__v;
    return returned;
  },
});

module.exports = mongoose.models.DeploymentAudit
  || mongoose.model('DeploymentAudit', deploymentAuditSchema);
