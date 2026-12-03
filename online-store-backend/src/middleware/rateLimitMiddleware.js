/**
 * Giới hạn số lần đăng nhập và đăng ký theo địa chỉ IP để giảm nguy cơ dò mật khẩu.
 */

const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { getMessage } = require('../i18n/messages');

const rateLimitHandler = (code) => (req, res) => {
  res.status(429).json({
    success: false,
    code,
    message: getMessage(req.lang, 'errors.too_many_requests_title'),
    retryAfter: res.getHeader('Retry-After'),
  });
};

const MAX_IMPORT_CONCURRENCY = Number.isInteger(Number(process.env.MAX_IMPORT_CONCURRENCY))
  ? Math.max(1, Number(process.env.MAX_IMPORT_CONCURRENCY))
  : 2;
let activeImportRequests = 0;

const importConcurrencyLimiter = (req, res, next) => {
  if (activeImportRequests >= MAX_IMPORT_CONCURRENCY) {
    res.setHeader('Retry-After', '30');
    return res.status(429).json({
      success: false,
      code: 'IMPORT_CONCURRENCY_LIMIT',
      message: getMessage(req.lang, 'errors.too_many_requests_title'),
      retryAfter: 30,
    });
  }

  activeImportRequests += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeImportRequests = Math.max(0, activeImportRequests - 1);
  };
  res.once('finish', release);
  res.once('close', release);
  req.once('aborted', release);
  return next();
};

/**
 * Giới hạn 5 lần đăng nhập trong 15 phút cho mỗi địa chỉ IP.
 */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  handler: rateLimitHandler('RATE_LIMIT_LOGIN'),
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Giới hạn 3 lần đăng ký trong một giờ cho mỗi địa chỉ IP.
 */
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  handler: rateLimitHandler('RATE_LIMIT_REGISTER'),
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Giới hạn 3 yêu cầu đặt lại mật khẩu trong một giờ cho mỗi địa chỉ IP.
 */
const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  handler: rateLimitHandler('RATE_LIMIT_PASSWORD_RESET'),
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Giới hạn 2.000 request API trong 15 phút cho mỗi IP; bỏ qua ở môi trường phát triển.
 */
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  handler: rateLimitHandler('RATE_LIMIT_GLOBAL'),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Bỏ giới hạn ở môi trường phát triển để thuận tiện kiểm thử.
    if (process.env.NODE_ENV === 'development') {
      return true;
    }
    // Không áp dụng giới hạn cho health check.
    return req.path === '/';
  },
});

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  handler: rateLimitHandler('RATE_LIMIT_CONTACT'),
  standardHeaders: true,
  legacyHeaders: false,
});

const translationAiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  handler: rateLimitHandler('RATE_LIMIT_TRANSLATION_AI'),
  standardHeaders: true,
  legacyHeaders: false,
});

const dynamicTranslationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  handler: rateLimitHandler('RATE_LIMIT_TRANSLATION_DYNAMIC'),
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Giới hạn 5 lần tạo đơn mỗi giờ theo tài khoản đã xác thực hoặc địa chỉ IP.
 */
const createOrderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  handler: rateLimitHandler('RATE_LIMIT_ORDER_CREATE'),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    // Gom hạn mức theo tài khoản để tránh né giới hạn bằng cách đổi IP.
    return req.user?._id ? `user_${req.user._id}` : req.ip;
  },
});

/**
 * Giới hạn 10 lần khởi tạo thanh toán mỗi giờ theo tài khoản hoặc địa chỉ IP.
 */
const initiatePaymentLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  handler: rateLimitHandler('RATE_LIMIT_PAYMENT'),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.user?._id ? `user_${req.user._id}` : req.ip;
  },
});

/** Giới hạn 30 yêu cầu tải tệp trong 15 phút theo tài khoản hoặc địa chỉ IP. */
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  handler: rateLimitHandler('RATE_LIMIT_UPLOAD'),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?._id ? `user_${req.user._id}` : req.ip),
});

/**
 * Giới hạn 50 lần cập nhật giỏ hàng mỗi phút cho mỗi địa chỉ IP.
 */
const updateCartLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 50,
  handler: rateLimitHandler('RATE_LIMIT_CART_UPDATE'),
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Giới hạn 30 lần làm mới token mỗi giờ theo tài khoản hoặc địa chỉ IP.
 */
const refreshTokenLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  handler: rateLimitHandler('RATE_LIMIT_TOKEN_REFRESH'),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const refreshToken = req.cookies?.refreshToken;
    let decoded = null;
    try {
      decoded = refreshToken ? jwt.decode(refreshToken) : null;
    } catch (error) {
      decoded = null;
    }
    if (typeof decoded?.id === 'string' && decoded.id) {
      return `refresh_user_${decoded.id}`;
    }
    return req.ip;
  },
});


module.exports = {
  loginLimiter,
  registerLimiter,
  passwordResetLimiter,
  globalLimiter,
  contactLimiter,
  translationAiLimiter,
  dynamicTranslationLimiter,
  createOrderLimiter,
  initiatePaymentLimiter,
  updateCartLimiter,
  refreshTokenLimiter,
  uploadLimiter,
  importConcurrencyLimiter,
};
