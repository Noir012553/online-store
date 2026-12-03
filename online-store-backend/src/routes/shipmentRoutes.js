/** Đường dẫn gốc: /api/shipments. */

const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const {
  createShipment,
  getShipmentInfo,
  getPrintLabel,
  cancelShipment,
} = require('../controllers/shipmentController');

// Tất cả route đều yêu cầu đăng nhập.
router.use(protect);

router.post('/', createShipment);
router.get('/:orderId', getShipmentInfo);
router.get('/:orderId/print-label', getPrintLabel);
router.delete('/:orderId', cancelShipment);

module.exports = router;
