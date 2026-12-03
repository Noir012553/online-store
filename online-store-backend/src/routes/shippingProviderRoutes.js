/** Đường dẫn gốc: /api/shipping-providers. */

const express = require('express');
const router = express.Router();
const { protect, admin } = require('../middleware/authMiddleware');
const {
  getShippingProviders,
  getShippingProviderById,
  createShippingProvider,
  updateShippingProvider,
  toggleProviderStatus,
  deleteShippingProvider,
  getDeletedProviders,
  restoreProvider,
  syncLocationData,
} = require('../controllers/shippingProviderController');

// Tất cả route yêu cầu đăng nhập và quyền quản trị.
router.use(protect, admin);

// Đặt route cố định trước /:id để tránh bị khớp như một ID.
router.post('/admin/sync-locations', syncLocationData);
router.get('/deleted/list', getDeletedProviders);

router.get('/', getShippingProviders);
router.post('/', createShippingProvider);
router.get('/:id', getShippingProviderById);
router.put('/:id', updateShippingProvider);
router.put('/:id/toggle', toggleProviderStatus);
router.delete('/:id', deleteShippingProvider);
router.put('/:id/restore', restoreProvider);

module.exports = router;
