/**
 * Model đơn hàng
 * Quản lý sản phẩm và trạng thái đơn hàng.
 * Hỗ trợ xóa mềm.
 */

const mongoose = require('mongoose');

/**
 * Schema cho đơn hàng
 *
 * @field {ObjectId} user - ID người dùng tạo đơn hàng (tham chiếu User, không bắt buộc).
 * @field {ObjectId} customer - ID khách hàng (tham chiếu Customer, không bắt buộc); dùng khi đặt hàng không có tài khoản.
 * @field {Array} orderItems - Danh sách sản phẩm trong đơn
 *   - {String} name - Tên sản phẩm
 *   - {Number} qty - Số lượng
 *   - {String} image - Ảnh sản phẩm
 *   - {Number} price - Giá tại thời điểm đặt hàng.
 *   - {ObjectId} product - ID sản phẩm (tham chiếu Product).
 * @field {Number} taxPrice - Tiền thuế
 * @field {Number} totalPrice - Tổng tiền
 * @field {String} currencyCode - Mã tiền tệ tại thời điểm tạo đơn (VND, USD, EUR, SEK).
 * @field {Array} exchangeRates - Tỷ giá tại thời điểm tạo đơn để lưu lịch sử quy đổi.
 *   - {String} fromCode - Tiền tệ nguồn
 *   - {String} toCode - Tiền tệ đích
 *   - {Number} rate - Tỷ giá
 * @field {Boolean} isDeleted - Cờ xóa mềm (mặc định: false)
 * @field {Date} createdAt - Thời điểm tạo (tự động).
 * @field {Date} updatedAt - Thời điểm cập nhật (tự động).
 *
 * @index {user, isDeleted} - Tra cứu đơn hàng theo người dùng và trạng thái xóa mềm.
 */
const orderSchema = mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
    },
    orderItems: [
      {
        name: {
          type: String,
          required: true,
        },
        qty: { type: Number, required: true },
        image: { type: String, required: true },
        price: { type: Number, required: true },
        originalPrice: { type: Number },
        discountPercentage: { type: Number, min: 0, max: 100, default: 0 },
        product: {
          type: mongoose.Schema.Types.ObjectId,
          required: true,
          ref: 'Product',
        },
      },
    ],
    itemsPrice: {
      type: Number,
      required: true,
      default: 0.0,
    },
    taxPrice: {
      type: Number,
      required: true,
      default: 0.0,
    },
    totalPrice: {
      type: Number,
      required: true,
      default: 0.0,
    },
    discount: {
      type: Number,
      required: true,
      default: 0,
    },
    appliedCoupon: {
      code: String,
      couponId: mongoose.Schema.Types.ObjectId,
      couponCurrencyCode: String,
      discountType: String,
      discountValue: Number,
      couponMinOrderAmount: Number,
      baseMinOrderAmount: Number,
      baseDiscountAmount: Number,
      discountAmount: Number,
    },
    inventoryStatus: {
      type: String,
      enum: ['not_reserved', 'reserved', 'committed', 'released', 'needs_review'],
      default: 'not_reserved',
    },
    inventoryHoldExpiresAt: {
      type: Date,
      default: null,
    },
    inventoryReleasedAt: {
      type: Date,
      default: null,
    },
    // Trạng thái thanh toán.
    isPaid: {
      type: Boolean,
      default: false,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    paymentMethod: {
      type: String,
      enum: ['cod', 'card', 'bank_transfer', 'e_wallet', 'vnpay', 'momo', 'paypal'],
      default: 'cod',
    },
    // Trạng thái giao hàng.
    isDelivered: {
      type: Boolean,
      default: false,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    // Thông tin giao hàng.
    shippingAddress: {
      name: String,
      phone: String,
      address: String,
      provinceId: Number,
      provinceName: String,
      districtId: Number,
      districtName: String,
      wardCode: String,
      wardName: String,
    },
    shippingFee: {
      type: Number,
      default: 0,
    },
    providerShippingFee: {
      type: Number,
      default: 0,
    },
    providerInsuranceValue: {
      type: Number,
      default: 0,
    },
    providerCurrencyCode: {
      type: String,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    shippingProvider: {
      type: String,
      enum: ['ghn', 'ghtk', 'viettel', null],
      default: null,
    },
    shippingService: String, // Ví dụ: standard, express.
    // Theo dõi vận đơn.
    shipmentStatus: {
      type: String,
      enum: ['pending', 'ready', 'picking', 'in_transit', 'delivered', 'cancelled', 'failed'],
      default: 'pending',
    },
    ghnOrderCode: String, // Mã đơn hàng từ GHN (e.g., "LWD8CF")
    ghnOrderCodeNorm: String, // Mã chuẩn hóa từ GHN
    trackingNumber: String, // Mã vận đơn
    shipmentCreatedAt: Date,
    expectedDeliveryTime: Date,
    shippingHistory: [
      {
        status: String,
        timestamp: { type: Date, default: Date.now },
        description: String,
      },
    ],
    // Token và URL dùng để in vận đơn GHN.
    printLabelToken: String,
    printLabelUrl: String,
    // Khóa idempotency ngăn tạo đơn trùng; định dạng gồm timestamp và hai phần ngẫu nhiên.
    idempotencyKey: {
      type: String,
      index: true,
      sparse: true, // Chỉ tạo index cho document có trường này.
    },
    // Lưu tiền tệ và tỷ giá tại thời điểm tạo đơn để giữ chính xác lịch sử.
    currencyCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
      index: true,
    },
    baseCurrencyCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    baseItemsPrice: {
      type: Number,
      required: true,
      default: 0,
    },
    baseDiscount: {
      type: Number,
      required: true,
      default: 0,
    },
    baseTotalPrice: {
      type: Number,
      required: true,
      default: 0,
    },
    baseShippingFee: {
      type: Number,
      required: true,
      default: 0,
    },
    exchangeRateCapturedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    exchangeRates: [
      {
        fromCode: String,
        toCode: String,
        rate: Number,
        rateUpdatedAt: Date,
        _id: false, // Không tạo _id riêng cho subdocument này.
      },
    ],
    isDeleted: {
        type: Boolean,
        default: false,
    },
  },
  {
    timestamps: true,
  }
);

orderSchema.index({ user: 1, isDeleted: 1 });
orderSchema.index({ customer: 1, isDeleted: 1 }); // Phục vụ tra cứu lịch sử đơn hàng của khách hàng.
orderSchema.index({ isDeleted: 1, createdAt: -1 });
orderSchema.index({ inventoryStatus: 1, inventoryHoldExpiresAt: 1 });
// idempotencyKey đã khai báo sparse index trong định nghĩa field.

const Order = mongoose.model('Order', orderSchema);

module.exports = Order;
