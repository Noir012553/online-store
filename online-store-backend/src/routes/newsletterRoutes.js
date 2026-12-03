/**
 * Các route đăng ký nhận bản tin.
 * Đăng ký, hủy đăng ký và quản lý người đăng ký.
 * 
 * Các route:
 * POST /api/newsletter - Đăng ký nhận bản tin (công khai)
 * GET /api/newsletter/unsubscribe - Xác nhận hủy đăng ký (công khai)
 * POST /api/newsletter/unsubscribe - Hủy đăng ký (công khai)
 * GET /api/newsletter/subscribers - Lấy danh sách người đăng ký (chỉ admin)
 */

const express = require('express');
const router = express.Router();
const newsletterController = require('../controllers/newsletterController');
const { protect, admin } = require('../middleware/authMiddleware');

/**
 * POST /api/newsletter
 * Đăng ký nhận bản tin.
 * Route công khai, không yêu cầu xác thực.
 * 
 * Dữ liệu gửi lên:
 * {
 *   "email": "user@example.com",
 *   "phone": "0901234567"
 * }
 */
router.post('/', newsletterController.subscribe);

router.get('/unsubscribe', newsletterController.showUnsubscribeConfirmation);
router.post('/unsubscribe', newsletterController.unsubscribe);

/**
 * GET /api/newsletter/subscribers
 * Lấy danh sách người đăng ký bản tin.
 * Chỉ dành cho admin.
 * 
 * Tham số truy vấn:
 * - status: 'active' | 'unsubscribed' (mặc định: 'active')
 * - page: số trang (mặc định: 1)
 * - limit: số bản ghi mỗi trang (mặc định: 50)
 */
router.get('/subscribers', protect, admin, newsletterController.getSubscribers);

module.exports = router;
