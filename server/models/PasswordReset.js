/* Single-use password reset tokens. Only the SHA-256 hash of the token is
   stored, so a database read never exposes a usable link. */
const mongoose = require('mongoose');

const passwordResetSchema = new mongoose.Schema({
  user:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true, index: true },
  expiresAt: { type: Date, required: true },
  usedAt:    { type: Date, default: null },
  mailSent:  { type: Boolean, default: null },
  mailError: { type: String, default: null },
  requestedIp: { type: String, default: null }
}, { timestamps: true });

passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('PasswordReset', passwordResetSchema);
