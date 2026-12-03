const Coupon = require('../models/Coupon');
const Currency = require('../models/Currency');
const CouponFactory = require('../factories/couponFactory');

/**
 * Tạo mã giảm giá mẫu gắn với sản phẩm và danh mục.
 * @param {Array} products - Danh sách sản phẩm.
 * @param {Array} categories - Danh sách danh mục.
 */
const seedCoupons = async (products, categories) => {
  await Coupon.deleteMany({});

  const productIds = products.map(p => p._id);
  const categoryIds = categories.map(c => c._id);

  const baseCurrency = await Currency.findOne({ isActive: true, isDefault: true }, { code: 1 }).lean();
  if (!baseCurrency) {
    throw new Error('An active default currency must be configured before seeding coupons');
  }

  const coupons = CouponFactory.createMany(12, productIds, categoryIds, { currencyCode: baseCurrency.code });
  const createdCoupons = await Coupon.create(coupons);

  return createdCoupons;
};

module.exports = seedCoupons;
