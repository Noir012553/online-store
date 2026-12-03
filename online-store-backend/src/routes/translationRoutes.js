const express = require('express');
const router = express.Router();
const translationController = require('../controllers/translationController');
const { protect, admin } = require('../middleware/authMiddleware');
const { translationAiLimiter, dynamicTranslationLimiter } = require('../middleware/rateLimitMiddleware');

// Công khai: Liệt kê namespace được hỗ trợ.
router.get('/namespaces', translationController.getSupportedNamespaces);

// Đặt các route admin cụ thể trước route /admin/:id tổng quát.
router.post(
  '/admin/sync-from-json',
  protect,
  admin,
  translationController.syncTranslationsFromJSON
);

router.post(
  '/admin/import-nested-json',
  protect,
  admin,
  translationController.importNestedJSON
);

router.post(
  '/admin/cache-stats',
  protect,
  admin,
  translationController.getCacheStats
);

router.post(
  '/admin/retranslate-dynamic',
  protect,
  admin,
  translationController.retranslateDynamic
);

router.get(
  '/admin/products/status',
  protect,
  admin,
  translationController.getProductTranslationStatuses
);

router.get(
  '/admin/products/assistant-batch/export',
  protect,
  admin,
  translationController.exportAssistantProductTranslationBatch
);

router.post(
  '/admin/products/assistant-approve-batch',
  protect,
  admin,
  translationController.approveAssistantProductTranslationBatch
);

router.post(
  '/admin/products/:id/assistant-approve',
  protect,
  admin,
  translationController.approveAssistantProductTranslation
);

router.get(
  '/admin/products/export',
  protect,
  admin,
  translationController.exportProductTranslationCache
);

router.post(
  '/admin/products/import',
  protect,
  admin,
  translationController.importProductTranslationCache
);

router.get(
  '/admin/products/:id',
  protect,
  admin,
  translationController.getProductTranslationForAdmin
);

router.put(
  '/admin/products/:id',
  protect,
  admin,
  translationController.saveProductTranslation
);

router.post(
  '/admin/products/:id/retranslate',
  protect,
  admin,
  translationController.retranslateProduct
);

router.post(
  '/admin/clear-cache',
  protect,
  admin,
  translationController.clearOldCache
);

router.post(
  '/admin/regenerate-product-cache',
  protect,
  admin,
  translationController.regenerateProductCache
);

router.get(
  '/admin/cache-records',
  protect,
  admin,
  translationController.getCacheRecords
);

router.get(
  '/admin/list',
  protect,
  admin,
  translationController.listTranslations
);

// Route /admin/:id tổng quát được đặt sau các route admin cụ thể.
router.get(
  '/admin/:id',
  protect,
  admin,
  translationController.getTranslationById
);

router.put(
  '/admin/:id/key',
  protect,
  admin,
  translationController.updateTranslationKey
);

router.delete(
  '/admin/:id/key',
  protect,
  admin,
  translationController.deleteTranslationKey
);

router.delete(
  '/admin/:id/soft',
  protect,
  admin,
  translationController.softDeleteTranslation
);

router.delete(
  '/admin/:id/hard',
  protect,
  admin,
  translationController.hardDeleteTranslation
);

router.post(
  '/admin/:id/restore',
  protect,
  admin,
  translationController.restoreTranslation
);

router.get('/fallback', translationController.getFallbackTranslations);

router.get('/health', translationController.getTranslationHealth);

router.post('/translate', translationAiLimiter, translationController.translateText);

// Dịch sản phẩm sang toàn bộ ngôn ngữ được hỗ trợ.
router.post(
  '/translate-products-all',
  protect,
  admin,
  translationAiLimiter,
  translationController.translateProductAll9Languages
);

// Endpoint dịch dữ liệu động được gọi từ translationHelper.ts.
router.post('/dynamic', dynamicTranslationLimiter, translationController.getDynamicTranslations);

router.get('/verify', translationController.verifyTranslationConsistency);

router.get('/products/:id', translationController.getProductTranslations);


router.get('/reviews/:id', translationController.getReviewTranslations);

router.get('/', translationController.getStaticTranslations);

router.post('/', protect, admin, translationController.createStaticTranslation);

router.get('/lang/:lang', translationController.getAllTranslationsByLang);

router.post(
  '/bulk-sync',
  protect,
  admin,
  translationController.bulkTranslateStaticUI
);

router.post(
  '/bulk-translate-static',
  protect,
  admin,
  translationController.bulkTranslateStaticUI
);

router.post(
  '/static',
  protect,
  admin,
  translationController.createStaticTranslation
);

// Các endpoint quản trị tiến độ và xử lý bản dịch.

router.get(
  '/admin/status/:lang',
  protect,
  admin,
  translationController.getTranslationStatus
);

router.get(
  '/admin/failed/:lang',
  protect,
  admin,
  translationController.getFailedTranslations
);

router.post(
  '/admin/retry/:lang',
  protect,
  admin,
  translationController.retryFailedTranslations
);

router.post(
  '/admin/edit-manual',
  protect,
  admin,
  translationController.editTranslationManual
);

router.post(
  '/admin/batch-edit',
  protect,
  admin,
  translationController.batchEditTranslations
);

// Các endpoint ghi đè bản dịch thủ công.

router.post(
  '/admin/manual-override',
  protect,
  admin,
  translationController.manualOverrideTranslation
);

router.post(
  '/admin/batch-manual-override',
  protect,
  admin,
  translationController.batchManualOverride
);

module.exports = router;
