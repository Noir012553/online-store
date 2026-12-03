/** Đường dẫn gốc: /api/shipping. */

const express = require('express');
const router = express.Router();
const {
  getProviders,
  calculateShipping,
  getProvinces,
  getDistricts,
  getWards,
} = require('../controllers/shippingController');

router.get('/providers', getProviders);
router.post('/calculate', calculateShipping);

router.get('/locations/provinces', getProvinces);
router.get('/locations/districts', getDistricts);
router.get('/locations/wards', getWards);

module.exports = router;
