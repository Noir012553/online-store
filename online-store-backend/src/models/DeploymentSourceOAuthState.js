const mongoose = require('mongoose');

const deploymentSourceOAuthStateSchema = new mongoose.Schema({
  stateHash: { type: String, required: true, unique: true },
  provider: { type: String, enum: ['github', 'gitlab'], required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  authVersion: { type: String, required: true },
  returnOrigin: { type: String, required: true, maxlength: 2048 },
  encryptedCodeVerifier: { type: mongoose.Schema.Types.Mixed, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: { createdAt: true, updatedAt: false } });


module.exports = mongoose.models.DeploymentSourceOAuthState
  || mongoose.model('DeploymentSourceOAuthState', deploymentSourceOAuthStateSchema);
