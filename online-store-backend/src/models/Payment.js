/**
 * Model giao dịch thanh toán
 * Quản lý lịch sử thanh toán, thông tin cổng và mã giao dịch.
 * Hỗ trợ xác minh chữ ký và theo dõi giao dịch.
 */

const mongoose = require('mongoose');

/**
 * Schema cho giao dịch thanh toán
 *
 * @field {ObjectId} orderId - ID đơn hàng (tham chiếu đến Order).
 * @field {String} gateway - Cổng thanh toán (vnpay, momo, stripe, paypal, v.v.).
 * @field {Number} amount - Số tiền thanh toán (VND)
 * @field {String} currency - Đơn vị tiền tệ (VND, USD, v.v.).
 * @field {String} status - Trạng thái thanh toán (pending, processing, success, failed, cancelled, expired).
 * @field {String} gatewayTransactionId - Mã giao dịch từ cổng (ví dụ: VNPay TxnRef).
 * @field {String} gatewayOrderId - ID đơn hàng từ cổng thanh toán (nếu có).
 * @field {Object} rawRequest - Dữ liệu gửi đi; không lưu thông tin nhạy cảm.
 * @field {Object} rawResponse - Dữ liệu phản hồi từ cổng thanh toán.
 * @field {String} redirectUrl - URL chuyển hướng đến cổng thanh toán (VNPAY, MoMo...).
 * @field {String} callbackUrl - URL mà cổng thanh toán gọi để gửi webhook.
 * @field {Object} webhookData - Dữ liệu nhận từ webhook.
 * @field {String} webhookSignature - Chữ ký webhook để xác minh (HMAC-SHA256/512).
 * @field {Boolean} webhookVerified - Chữ ký webhook đã được xác minh.
 * @field {Object} metadata - Dữ liệu bổ sung riêng cho từng cổng thanh toán.
 * @field {String} failureReason - Lý do thất bại khi status là failed.
 * @field {Date} paidAt - Thời điểm thanh toán thành công.
 * @field {Date} expiredAt - Thời điểm hết hạn thanh toán.
 * @field {Date} createdAt - Thời điểm tạo (tự động).
 * @field {Date} updatedAt - Thời điểm cập nhật (tự động).
 *
 * @index {orderId} - Tra cứu thanh toán theo đơn hàng.
 * @index {gatewayTransactionId} - Tra cứu theo mã giao dịch từ cổng thanh toán.
 * @index {status} - Lọc theo trạng thái.
 * @index {gateway, status} - Lọc theo cổng thanh toán và trạng thái.
 */
const paymentSchema = mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    gateway: {
      type: String,
      enum: ['vnpay', 'momo', 'stripe', 'paypal', 'bank_transfer', 'cod'],
      required: true,
      lowercase: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    providerAmount: {
      type: Number,
      min: 0,
    },
    providerCurrency: {
      type: String,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    transactionRef: String,
    currency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'success', 'failed', 'cancelled', 'expired'],
      default: 'pending',
      lowercase: true,
    },
    // Thông tin giao dịch từ cổng thanh toán.
    gatewayTransactionId: {
      type: String,
      sparse: true, // Chỉ index document có trường này; không áp đặt tính duy nhất.
      index: true,
    },
    gatewayOrderId: String,
    
    // Dữ liệu request/response.
    rawRequest: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    rawResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    
    // Điều hướng và callback.
    redirectUrl: String,
    callbackUrl: String,
    
    // Xác minh webhook.
    webhookData: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    webhookSignature: String,
    webhookVerified: {
      type: Boolean,
      default: false,
    },
    
    // Metadata riêng của từng cổng thanh toán.
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    
    // Thông tin lỗi và trạng thái.
    failureReason: String,
    failureCode: String,
    
    // Các mốc thời gian.
    paidAt: Date,
    expiredAt: Date,
  },
  {
    timestamps: true,
  }
);

// gatewayTransactionId đã được index trong định nghĩa field; không khai báo lại để tránh index trùng.
paymentSchema.index({ orderId: 1 });
paymentSchema.index({ gateway: 1, status: 1 });
paymentSchema.index({ status: 1 });
paymentSchema.index({ createdAt: 1 });

const Payment = mongoose.model('Payment', paymentSchema);

module.exports = Payment;
