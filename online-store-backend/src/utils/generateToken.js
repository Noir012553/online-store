/**
 * Tiện ích tạo và xác thực token.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const tokenConfig = require('../config/tokenConfig');

const {
  algorithm: JWT_ALGORITHM,
  access: { secret: ACCESS_TOKEN_SECRET, expiresIn: ACCESS_TOKEN_EXPIRES_IN },
  refresh: {
    secret: REFRESH_TOKEN_SECRET,
    expiresIn: REFRESH_TOKEN_EXPIRES_IN,
    cookieMaxAgeMs: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  },
} = tokenConfig;

/**
 * Tạo JWT access token ngắn hạn cho người dùng.
 * @param {String} id - ID người dùng.
 * @returns {String} JWT access token.
 */
const generateAccessToken = (id, authVersion = '0') => {
  return jwt.sign({ id, type: 'access', authVersion }, ACCESS_TOKEN_SECRET, {
    algorithm: JWT_ALGORITHM,
    expiresIn: ACCESS_TOKEN_EXPIRES_IN,
  });
};

/**
 * Tạo JWT refresh token dài hạn cho người dùng.
 * @param {String} id - ID người dùng.
 * @param {String|null} role - Vai trò được lưu trong token để chọn chính sách cookie.
 * @returns {Object} Refresh token và ID phiên.
 */
const generateRefreshToken = (id, role = null, authVersion = '0') => {
  const jti = crypto.randomUUID();

  return {
    refreshToken: jwt.sign({ id, type: 'refresh', jti, authVersion, ...(role ? { role } : {}) }, REFRESH_TOKEN_SECRET, {
      algorithm: JWT_ALGORITHM,
      expiresIn: REFRESH_TOKEN_EXPIRES_IN,
    }),
    refreshTokenId: jti,
  };
};

/**
 * Tạo cả access token và refresh token
 * Dùng khi đăng nhập hoặc đăng ký.
 * @param {String} id - ID người dùng.
 * @param {String|null} role - Vai trò được lưu trong token để chọn chính sách cookie.
 * @returns {Object} Cặp access/refresh token và ID phiên.
 */
const generateTokenPair = (id, role = null, authVersion = '0') => {
  const { refreshToken, refreshTokenId } = generateRefreshToken(id, role, authVersion);

  return {
    accessToken: generateAccessToken(id, authVersion),
    refreshToken,
    refreshTokenId,
  };
};

// Giữ export cũ để các module hiện hữu tiếp tục dùng được.
const generateToken = (id, authVersion = '0') => generateAccessToken(id, authVersion);

module.exports = {
  ACCESS_TOKEN_SECRET,
  REFRESH_TOKEN_SECRET,
  JWT_ALGORITHM,
  REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  generateToken,
  generateAccessToken,
  generateRefreshToken,
  generateTokenPair,
};
