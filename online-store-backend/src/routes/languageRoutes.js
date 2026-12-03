const express = require('express');
const router = express.Router();
const languageController = require('../controllers/languageController');
const { protect, admin } = require('../middleware/authMiddleware');

// Công khai: Lấy danh sách ngôn ngữ được hỗ trợ.
router.get('/supported', languageController.getSupportedLanguages);
router.get('/active-config', languageController.getActiveConfig);

// Yêu cầu đăng nhập: Lấy danh sách ngôn ngữ trong hệ thống.
router.get('/', protect, languageController.getAllLanguages);

// Chỉ admin: Xem trạng thái thiết lập ngôn ngữ.
router.get('/:code/setup-status', protect, admin, languageController.getLanguageSetupStatus);

// Chỉ admin: Xem tiến độ và thống kê lỗi dịch thuật.
router.get('/:code/translation-progress', protect, admin, languageController.getTranslationProgress);

// Chỉ admin: Xem danh sách bản dịch lỗi.
router.get('/:code/failed-translations', protect, admin, languageController.getFailedTranslations);

// Chỉ admin: Yêu cầu dịch lại các bản dịch lỗi.
router.post('/:code/retry-failed', protect, admin, languageController.retryFailedTranslations);

// Chỉ admin: Tạo ngôn ngữ mới.
router.post('/', protect, admin, languageController.createLanguage);

// Chỉ admin: Cập nhật ngôn ngữ.
router.put('/:id', protect, admin, languageController.updateLanguage);

// Chỉ admin: Xóa ngôn ngữ.
router.delete('/:id', protect, admin, languageController.deleteLanguage);

module.exports = router;
