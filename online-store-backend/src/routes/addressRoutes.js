/** Đường dẫn gốc: /api/addresses. */

const express = require('express');
const router = express.Router();
const { protect, admin } = require('../middleware/authMiddleware');
const {
  getAddresses,
  getAddressById,
  createAddress,
  updateAddress,
  setAsDefault,
  deleteAddress,
  hardDeleteAddress,
  getDeletedAddresses,
  restoreAddress,
} = require('../controllers/addressController');

// Các route này đều yêu cầu đăng nhập.
router.get('/', protect, getAddresses);
router.get('/:id', protect, getAddressById);
router.post('/', protect, createAddress);
router.put('/:id', protect, updateAddress);
router.put('/:id/default', protect, setAsDefault);
router.delete('/:id', protect, deleteAddress);

// Các thao tác này chỉ dành cho admin.
router.get('/deleted/list', protect, admin, getDeletedAddresses);
router.delete('/:id/hard', protect, admin, hardDeleteAddress);
router.put('/:id/restore', protect, admin, restoreAddress);

module.exports = router;
