const express = require('express');
const router = express.Router();
const {
  authUser,
  registerUser,
  getUserProfile,
  updateUserProfile,
  uploadUserAvatar,
  uploadManagedUserAvatar,
  getUsers,
  deleteUser,
  getUserById,
  updateUser,
  hardDeleteUser,
  restoreUser,
  refreshAccessToken,
  logoutUser,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerificationEmail,
  testSendEmail,
  googleAuth,
  googleAuthCallback,
  createUserByAdmin,
} = require('../controllers/userController');
const { protect, superAdmin } = require('../middleware/authMiddleware');
const {
  handleValidationErrors,
  validateRegister,
  validateLogin,
  validateUpdateProfile,
} = require('../middleware/validationMiddleware');
const {
  loginLimiter,
  registerLimiter,
  passwordResetLimiter,
  refreshTokenLimiter,
} = require('../middleware/rateLimitMiddleware');

/**
 * POST /api/users - Đăng ký tài khoản người dùng mới
 * GET /api/users - Lấy danh sách người dùng (chỉ super-admin, có phân trang)
 */
router.route('/')
  .post(registerLimiter, validateRegister, handleValidationErrors, registerUser)
  .get(protect, superAdmin, getUsers);

/**
 * POST /api/users/login - Xác thực người dùng và cấp JWT token
 */
router.post('/login', loginLimiter, validateLogin, handleValidationErrors, authUser);

/**
 * POST /api/users/admin/create - Tạo người dùng bởi super-admin
 * Có thể chỉ định vai trò, username, email và mật khẩu.
 */
router.post('/admin/create', protect, superAdmin, createUserByAdmin);

/**
 * POST /api/users/logout - Đăng xuất và xóa refresh token khỏi cookie.
 */
router.post('/logout', logoutUser);

/**
 * POST /api/users/refresh - Refresh access token bằng refresh token
 * Có giới hạn tần suất yêu cầu theo người dùng hoặc địa chỉ IP.
 */
router.post('/refresh', refreshTokenLimiter, refreshAccessToken);

/**
 * POST /api/users/forgot-password - Yêu cầu mã đặt lại mật khẩu.
 */
router.post('/forgot-password', passwordResetLimiter, forgotPassword);

/**
 * POST /api/users/reset-password - Đặt lại mật khẩu bằng mã xác nhận.
 */
router.post('/reset-password', passwordResetLimiter, resetPassword);

/**
 * POST /api/users/verify-email - Xác minh email với verification token
 */
router.post('/verify-email', verifyEmail);

/**
 * POST /api/users/resend-verification - Gửi lại email xác minh
 */
router.post('/resend-verification', protect, resendVerificationEmail);

/**
 * GET /api/users/profile - Lấy thông tin profile người dùng hiện tại
 * PUT /api/users/profile - Cập nhật profile người dùng hiện tại
 */
router.route('/profile')
  .get(protect, getUserProfile)
  .put(protect, validateUpdateProfile, handleValidationErrors, updateUserProfile);

/**
 * PUT /api/users/avatar - Cập nhật ảnh đại diện bằng tài nguyên R2 đã xác thực.
 * @body avatarAsset
 * @access Yêu cầu đăng nhập
 */
router.put('/avatar', protect, uploadUserAvatar);

/** PUT /api/users/:id/avatar - Cập nhật ảnh đại diện người dùng (chỉ super-admin). */
router.put('/:id/avatar', protect, superAdmin, uploadManagedUserAvatar);

/**
 * GET /api/users/:id - Lấy chi tiết người dùng (chỉ super-admin)
 * PUT /api/users/:id - Cập nhật người dùng (chỉ super-admin)
 * DELETE /api/users/:id - Xóa mềm người dùng (chỉ super-admin)
 */
router.route('/:id')
  .get(protect, superAdmin, getUserById)
  .put(protect, superAdmin, updateUser)
  .delete(protect, superAdmin, deleteUser);

/**
 * PUT /api/users/:id/restore - Khôi phục người dùng đã xóa mềm (chỉ super-admin)
 */
router.put('/:id/restore', protect, superAdmin, restoreUser);

/**
 * DELETE /api/users/:id/hard - Xóa cứng người dùng (chỉ super-admin)
 */
router.delete('/:id/hard', protect, superAdmin, hardDeleteUser);

/**
 * POST /api/users/test-email - Gửi email xác minh thử nghiệm (chỉ trong môi trường phát triển).
 * Để test email configuration
 */
router.post('/test-email', testSendEmail);

/**
 * GET /api/users/auth/google - Chuyển hướng tới trang đăng nhập Google
 * GET /api/users/auth/google/callback - Endpoint callback đăng nhập OAuth Google.
 */
router.get('/auth/google', googleAuth);
router.get('/auth/google/callback', googleAuthCallback);

module.exports = router;
