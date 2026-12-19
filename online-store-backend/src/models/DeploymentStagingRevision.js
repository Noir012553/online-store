const mongoose = require('mongoose');

const stagingDeploymentSchema = new mongoose.Schema({
  provider: { type: String, enum: ['vercel', 'render'], required: true },
  deploymentId: { type: String, default: null, maxlength: 255 },
  state: { type: String, default: null, maxlength: 80 },
  url: { type: String, default: null, maxlength: 2048 },
  error: { type: String, default: null, maxlength: 120 },
}, { _id: false });

const stagingRevisionSchema = new mongoose.Schema({
  sourceProvider: { type: String, enum: ['github', 'gitlab'], required: true },
  repositoryId: { type: String, required: true, maxlength: 32 },
  fullName: { type: String, required: true, maxlength: 255 },
  branch: { type: String, required: true, maxlength: 255 },
  sha: { type: String, required: true, match: /^[a-f0-9]{40,64}$/i },
  target: { type: String, enum: ['vercel', 'render', 'vercel-render'], required: true },
  deployments: { type: [stagingDeploymentSchema], default: [] },
  status: { type: String, enum: ['partial', 'submitted', 'approved', 'reserved', 'consumed'], required: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  reservationId: { type: String, default: null, maxlength: 36 },
  reservedUntil: { type: Date, default: null },
  consumedAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: true } });

stagingRevisionSchema.index({ requestedBy: 1, createdAt: -1 });
stagingRevisionSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.models.DeploymentStagingRevision
  || mongoose.model('DeploymentStagingRevision', stagingRevisionSchema);
