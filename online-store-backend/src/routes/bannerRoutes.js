const express = require('express');
const { protect, admin } = require('../middleware/authMiddleware');
const { uploadLimiter } = require('../middleware/rateLimitMiddleware');
const { uploadMemory } = require('../middleware/uploadMiddleware');
const { validateImageUpload } = require('../middleware/uploadValidationMiddleware');
const {
  getBanners,
  getBannerById,
  getDeletedBanners,
  createBanner,
  updateBanner,
  deleteBanner,
  restoreBanner,
  hardDeleteBanner,
  getBannerSlots,
  getBannerTranslations,
  createBannerTranslation,
  updateBannerTranslation,
  deleteBannerTranslation,
  autoTranslateBanner,
} = require('../controllers/bannerController');

const router = express.Router();

// Route tĩnh được đặt trước các route có tham số.
router.get('/slots', getBannerSlots);
router.get('/deleted/list', protect, admin, getDeletedBanners);

router.get('/', getBanners);
router.post('/', protect, admin, uploadLimiter, uploadMemory.single('image'), validateImageUpload, createBanner);

// Đặt route dịch thuật trước /:id để tránh bị khớp như một ID.
router.get('/:id/translations', getBannerTranslations);
router.post('/:id/translations', protect, admin, createBannerTranslation);
router.post('/:id/auto-translate', protect, admin, autoTranslateBanner);
router.put('/:id/translations/:translationId', protect, admin, updateBannerTranslation);
router.delete('/:id/translations/:translationId', protect, admin, deleteBannerTranslation);

// Đặt route khôi phục và xóa cứng trước các route /:id.
router.put('/:id/restore', protect, admin, restoreBanner);
router.delete('/:id/hard', protect, admin, hardDeleteBanner);

// Các route /:id tổng quát được đặt cuối.
router.get('/:id', getBannerById);
router.put('/:id', protect, admin, uploadLimiter, uploadMemory.single('image'), validateImageUpload, updateBanner);
router.delete('/:id', protect, admin, deleteBanner);

module.exports = router;
