const jwt = require('jsonwebtoken');
const TokenBlacklist = require('../models/TokenBlacklist');

/**
 * Thêm token vào blacklist (khi logout)
 * @param {String} token - JWT token
 * @param {String} userId - User ID
 * @param {String} reason - Lý do revoke (logout, password-change, etc.)
 */
const revokeToken = async (token, userId, reason = 'logout') => {
  try {
    const decoded = jwt.decode(token);

    if (!decoded || !decoded.exp) {
      return null;
    }

    // JWT exp tính bằng giây, còn Date nhận mili giây.
    const expiresAt = new Date(decoded.exp * 1000);

    const blacklistedToken = await TokenBlacklist.create({
      token,
      userId,
      expiresAt,
      reason,
    });

    return blacklistedToken;
  } catch (error) {
    return null;
  }
};

/**
 * Kiểm tra xem token có bị revoke không
 * @param {String} token - JWT token
 * @returns {Boolean} true nếu token bị revoke, false nếu còn valid
 */
const isTokenRevoked = async (token) => {
  const blacklistedToken = await TokenBlacklist.findOne({ token });
  return !!blacklistedToken;
};

/**
 * Chưa triển khai: hàm hiện không thu hồi token nào.
 * @param {String} userId - ID người dùng
 * @param {String} reason - Lý do thu hồi
 */
const revokeAllUserTokens = async (userId, reason = 'password-change') => {
  try {
    return true;
  } catch (error) {
    return false;
  }
};

/** Dọn các bản ghi hết hạn; TTL index cũng tự xóa chúng. */
const cleanupExpiredTokens = async () => {
  try {
    const result = await TokenBlacklist.deleteMany({
      expiresAt: { $lt: new Date() },
    });
    return result;
  } catch (error) {
    return null;
  }
};

module.exports = {
  revokeToken,
  isTokenRevoked,
  revokeAllUserTokens,
  cleanupExpiredTokens,
};
