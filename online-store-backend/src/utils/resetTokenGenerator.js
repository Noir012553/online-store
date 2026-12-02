/**
 * Tiện ích tạo token đặt lại mật khẩu.
 */

const crypto = require('crypto');

/**
 * Tạo token đặt lại mật khẩu.
 * @returns {Object} Gồm token gốc, mã băm và thời hạn sử dụng.
 */
const generatePasswordResetToken = () => {
  const resetToken = crypto.randomBytes(32).toString('hex');

  // Chỉ lưu mã băm trong cơ sở dữ liệu.
  const hashedToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  // Token hết hạn sau 30 phút.
  const expires = new Date(Date.now() + 30 * 60 * 1000);

  return {
    token: resetToken,
    hashedToken,
    expires,
  };
};

module.exports = {
  generatePasswordResetToken,
};
