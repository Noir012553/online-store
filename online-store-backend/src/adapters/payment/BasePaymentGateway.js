/**
 * BasePaymentGateway - Lớp trừu tượng cho mọi cổng thanh toán
 * 
 * Các cổng thanh toán (VNPAY, MoMo, Stripe...) cần triển khai các phương thức này.
 * Chuẩn hóa contract để mọi gateway cung cấp đủ chức năng.
 */

class BasePaymentGateway {
  /** @param {Object} config Cấu hình do gateway cụ thể sử dụng. */
  constructor(config) {
    if (new.target === BasePaymentGateway) {
      throw new TypeError('BasePaymentGateway is an abstract class and cannot be instantiated directly');
    }

    this.config = config;
    this.gatewayName = 'undefined';
    this.version = '1.0';
  }

  /**
   * Tạo link thanh toán / request thanh toán
   * 
   * @param {Object} paymentData
   *   - orderId: String        // ID đơn hàng
   *   - amount: Number         // Số tiền (đơn vị nhỏ nhất của currency)
   *   - currency: String       // Đơn vị tiền tệ
   *   - description: String    // Mô tả thanh toán
   *   - customer: Object       // Thông tin khách hàng
   *     - name: String
   *     - email: String
   *     - phone: String
   *   - [optional] metadata: Object   // Dữ liệu bổ sung
   * 
   * @returns {Object}
   *   {
   *     success: Boolean,
   *     data: {
   *       redirectUrl: String,        // URL để chuyển hướng người dùng
   *       transactionId: String,      // ID tạm thời từ gateway (nếu có)
   *       requestData: Object,        // Dữ liệu gửi đi
   *     },
   *     error?: String                // Thông báo lỗi nếu có
   *   }
   */
  async createPaymentUrl(paymentData) {
    throw new Error(`${this.gatewayName}.createPaymentUrl() must be implemented`);
  }

  /**
   * Xác minh chữ ký từ webhook callback.
   * Đảm bảo webhook đến từ gateway thay vì bên giả mạo.
   * 
   * @param {Object} webhookData - Dữ liệu nhận từ webhook
   * @param {String} signature   - Chữ ký (HMAC-SHA256/512 tùy gateway)
   * 
   * @returns {Object}
   *   {
   *     valid: Boolean,
   *     data?: Object,         // Dữ liệu đã được parse nếu hợp lệ
   *     error?: String         // Lý do không hợp lệ
   *   }
   */
  async verifyChecksum(webhookData, signature) {
    throw new Error(`${this.gatewayName}.verifyChecksum() must be implemented`);
  }

  /**
   * Xử lý IPN (Instant Payment Notification) callback
   * Cập nhật trạng thái đơn hàng dựa trên phản hồi từ gateway.
   * 
   * @param {Object} ipnData - Dữ liệu IPN từ webhook
   * 
   * @returns {Object}
   *   {
   *     success: Boolean,
   *     transaction: {
   *       gatewayTransactionId: String,
   *       status: String,              // 'success', 'failed', 'cancelled', etc.
   *       amount: Number,
   *       orderId: String,
   *       description?: String,
   *       metadata?: Object,
   *     },
   *     error?: String
   *   }
   */
  async handleIPN(ipnData) {
    throw new Error(`${this.gatewayName}.handleIPN() must be implemented`);
  }

  /**
   * Kiểm tra trạng thái giao dịch từ gateway
   * Dùng để đối soát trạng thái giao dịch khi cần.
   * 
   * @param {String} transactionId - ID giao dịch từ gateway
   * 
   * @returns {Object}
   *   {
   *     success: Boolean,
   *     transaction?: {
   *       id: String,
   *       status: String,    // 'success', 'failed', 'processing', 'cancelled'
   *       amount: Number,
   *       ...
   *     },
   *     error?: String
   *   }
   */
  async queryTransaction(transactionId) {
    throw new Error(`${this.gatewayName}.queryTransaction() must be implemented`);
  }

  /**
   * Hoàn tiền.
   * 
   * @param {Object} refundData
   *   - transactionId: String   // ID giao dịch cần hoàn
   *   - amount: Number          // Số tiền hoàn, có thể là một phần giao dịch
   *   - reason?: String         // Lý do hoàn tiền
   * 
   * @returns {Object}
   *   {
   *     success: Boolean,
   *     refundId?: String,       // ID của hoàn tiền từ gateway
   *     amount?: Number,
   *     error?: String
   *   }
   */
  async refund(refundData) {
    throw new Error(`${this.gatewayName}.refund() must be implemented`);
  }

  /**
   * Kiểm tra cấu hình riêng của gateway.
   */
  validateConfig() {
    throw new Error(`${this.gatewayName}.validateConfig() must be implemented`);
  }

  supportsCurrency(currency) {
    return this.supportedCurrencies.includes(String(currency || '').toUpperCase());
  }

  /**
   * Chuẩn hóa số tiền theo định dạng của gateway.
   * @param {Number} amount Số tiền cần chuẩn hóa.
   * @param {String} currency Mã tiền tệ.
   * @returns {Number} Số tiền sau khi chuẩn hóa.
   */
  normalizeAmount(amount, currency) {
    return amount;
  }

  /**
   * Hàm hỗ trợ: Tạo chữ ký HMAC
   *
   * @param {String} data Dữ liệu cần ký.
   * @param {String} key Khóa bí mật.
   * @param {String} algorithm Thuật toán sha256 hoặc sha512; mặc định sha256.
   * @returns {String} Chuỗi hex viết hoa.
   */
  createSignature(data, key, algorithm = 'sha256') {
    const crypto = require('crypto');
    return crypto.createHmac(algorithm, key).update(data).digest('hex').toUpperCase();
  }

  /**
   * Hàm hỗ trợ: Xác minh chữ ký HMAC
   * 
   * @param {String} data Dữ liệu đã ký.
   * @param {String} signature Chữ ký nhận được.
   * @param {String} key Khóa bí mật.
   * @param {String} algorithm Thuật toán sha256 hoặc sha512.
   * @returns {Boolean}
   */
  verifySignature(data, signature, key, algorithm = 'sha256') {
    const expectedSignature = this.createSignature(data, key, algorithm);
    // Dùng so sánh an toàn theo thời gian để giảm nguy cơ tấn công đo thời gian.
    const crypto = require('crypto');
    const expectedBuffer = Buffer.from(expectedSignature);
    const actualBuffer = Buffer.from(String(signature || ''));
    if (expectedBuffer.length !== actualBuffer.length) return false;

    return crypto.timingSafeEqual(expectedBuffer, actualBuffer);
  }

  /**
   * Định dạng dữ liệu thành chuỗi để tạo chữ ký.
   * Mỗi gateway có định dạng riêng; không mã hóa URL trước khi băm.
   *
   * @param {Object} data Dữ liệu cần định dạng.
   * @param {String} format Định dạng query hoặc json; mặc định query.
   * @returns {String} Chuỗi dữ liệu đã định dạng.
   */
  formatDataForSignature(data, format = 'query') {
    if (format === 'json') {
      return JSON.stringify(data);
    }

    // VNPAY yêu cầu chuỗi theo dạng key1=value1&key2=value2&...
    // Ép kiểu tường minh để chuỗi ký không phụ thuộc vào chuyển đổi ngầm.
    return Object.keys(data)
      .sort()
      .map(key => `${key}=${String(data[key])}`)
      .join('&');
  }

  /**
   * Tạo mã tham chiếu giao dịch duy nhất.
   * 
   * @param {String} orderId Mã đơn hàng.
   * @returns {String} Mã tham chiếu giao dịch.
   */
  generateTransactionRef(orderId) {
    // Mã gồm orderId và timestamp tính bằng mili giây để giảm khả năng trùng lặp.
    const timestamp = Date.now();
    return `${orderId}-${timestamp}`;
  }
}

module.exports = BasePaymentGateway;
