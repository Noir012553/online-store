const mongoose = require('mongoose');

const deploymentSourceOAuthConnectionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  provider: { type: String, enum: ['github', 'gitlab'], required: true },
  encryptedAccessToken: { type: mongoose.Schema.Types.Mixed, required: true },
  encryptedRefreshToken: { type: mongoose.Schema.Types.Mixed, default: null },
  expiresAt: { type: Date, default: null },
  connectedAt: { type: Date, required: true },
}, { timestamps: true });

deploymentSourceOAuthConnectionSchema.index({ userId: 1, provider: 1 }, { unique: true });

module.exports = mongoose.models.DeploymentSourceOAuthConnection
  || mongoose.model('DeploymentSourceOAuthConnection', deploymentSourceOAuthConnectionSchema);
