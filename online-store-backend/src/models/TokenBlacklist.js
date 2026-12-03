const mongoose = require('mongoose');

/**
 * Schema lưu các token đã bị thu hồi.
 *
 * @field {String} token - JWT đã bị thu hồi
 * @field {String} userId - ID người dùng để tra cứu token
 * @field {Date} expiresAt - Thời điểm token hết hạn, dùng cho TTL index
 * @field {Date} revokedAt - Thời điểm thu hồi token
 * @field {String} reason - Lý do thu hồi: logout, password-change, security hoặc manual
 *
 * @index {expiresAt} - MongoDB dọn bản ghi TTL sau thời điểm hết hạn; việc dọn có thể không diễn ra ngay lập tức
 */
const TokenBlacklistSchema = new mongoose.Schema({
  token: {
    type: String,
    required: true,
    unique: true,
    index: true, // Tăng tốc tra cứu token.
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true, // Hỗ trợ tra cứu token theo người dùng.
  },
  revokedAt: {
    type: Date,
    default: Date.now,
  },
  expiresAt: {
    type: Date,
    required: true,
    index: { expires: 0 }, // TTL index để MongoDB dọn bản ghi sau thời điểm hết hạn.
  },
  reason: {
    type: String,
    enum: ['logout', 'password-change', 'security', 'manual'],
    default: 'logout',
  },
});

module.exports = mongoose.model('TokenBlacklist', TokenBlacklistSchema);
