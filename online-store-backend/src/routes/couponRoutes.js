const express = require('express');
const {
  getCoupons,
  getCouponById,
  getCouponByCode,
  getDeletedCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  restoreCoupon,
  hardDeleteCoupon,
  calculateDiscount,
} = require('../controllers/couponController');
const { protect, admin } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', getCoupons);

/** Mã cần còn hạn, đang hoạt động và chưa hết lượt sử dụng. */
router.get('/code/:code', getCouponByCode);

router.post('/calculate', calculateDiscount);

router.get('/deleted/list', protect, admin, getDeletedCoupons);

router.get('/:id', getCouponById);

router.post('/', protect, admin, createCoupon);

router.put('/:id', protect, admin, updateCoupon);

router.delete('/:id', protect, admin, deleteCoupon);

router.put('/:id/restore', protect, admin, restoreCoupon);

router.delete('/:id/hard', protect, admin, hardDeleteCoupon);

module.exports = router;
