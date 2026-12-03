const express = require('express');
const router = express.Router();
const exchangeRateController = require('../controllers/exchangeRateController');
const { protect, superAdmin } = require('../middleware/authMiddleware');

// Công khai: Quy đổi số tiền.
router.post('/convert', exchangeRateController.convertAmount);

// Công khai: Lấy tỷ giá giữa hai loại tiền tệ.
router.get('/pair/:fromCode/:toCode', exchangeRateController.getExchangeRatePair);

// Chỉ super-admin: Cập nhật tỷ giá ngay lập tức.
router.post('/scheduler/update', protect, superAdmin, exchangeRateController.updateRatesNow);

// Chỉ super-admin: Xem trạng thái bộ lập lịch tỷ giá.
router.get('/scheduler/status', protect, superAdmin, exchangeRateController.getSchedulerStatus);

// Công khai: Lấy lịch sử tỷ giá.
router.get('/history/:fromCode/:toCode', exchangeRateController.getExchangeRateHistory);

// Công khai: Lấy thống kê tỷ giá.
router.get('/stats/:fromCode/:toCode', exchangeRateController.getExchangeRateStats);

// Công khai: Lấy danh sách tỷ giá.
router.get('/', exchangeRateController.getAllExchangeRates);

// Chỉ super-admin: Lấy tỷ giá theo ID.
router.get('/:id', protect, superAdmin, exchangeRateController.getExchangeRateById);

// Chỉ super-admin: Tạo tỷ giá mới.
router.post('/', protect, superAdmin, exchangeRateController.createExchangeRate);

// Chỉ super-admin: Cập nhật tỷ giá.
router.put('/:id', protect, superAdmin, exchangeRateController.updateExchangeRate);

// Chỉ super-admin: Xóa tỷ giá.
router.delete('/:id', protect, superAdmin, exchangeRateController.deleteExchangeRate);

module.exports = router;
