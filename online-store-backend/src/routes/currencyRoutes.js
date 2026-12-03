const express = require('express');
const router = express.Router();
const currencyController = require('../controllers/currencyController');
const { protect, superAdmin } = require('../middleware/authMiddleware');

// Công khai: Lấy danh sách tiền tệ theo bộ lọc.
router.get('/', currencyController.getAllCurrencies);

// Chỉ quản trị tối cao: Lấy tiền tệ theo ID.
router.get('/:id', protect, superAdmin, currencyController.getCurrencyById);

// Chỉ quản trị tối cao: Tạo tiền tệ mới.
router.post('/', protect, superAdmin, currencyController.createCurrency);

// Chỉ quản trị tối cao: Cập nhật tiền tệ.
router.put('/:id', protect, superAdmin, currencyController.updateCurrency);

// Chỉ quản trị tối cao: Xóa tiền tệ.
router.delete('/:id', protect, superAdmin, currencyController.deleteCurrency);

module.exports = router;
