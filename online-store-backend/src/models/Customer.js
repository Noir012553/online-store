/**
 * Model khách hàng
 * Khác với User: khách hàng có thể được tạo khi checkout mà không cần đăng ký
 * Quản lý liên hệ, upsert by phone number
 */

const mongoose = require('mongoose');
const { normalizePhone } = require('../utils/phone');

/**
 * Schema cho khách hàng
 * Khác với User vì khách hàng có thể tạo khi checkout mà không cần đăng ký account
 *
 * @field {String} name - Tên khách hàng (bắt buộc)
 * @field {String} email - Email khách hàng (duy nhất, bắt buộc, lowercase)
 * @field {String} phone - Số điện thoại khách hàng (bắt buộc)
 *   Được sử dụng làm primary key trong hệ thống upsert
 * @field {Boolean} isDeleted - Cờ xóa mềm (mặc định: false)
 * @field {Date} createdAt - Thời điểm tạo (auto)
 * @field {Date} updatedAt - Thời điểm cập nhật (auto)
 *
 * @index {phone, isDeleted} - Tìm khách hàng theo phone + filter xóa mềm (upsert operation)
 *
 * @logic UPSERT by Phone Number
 *   - Nếu phone tồn tại: Update thông tin khách hàng
 *   - Nếu phone chưa tồn tại: Tạo khách hàng mới
 *   Điều này giúp tránh trùng lặp khách hàng khi checkout
 */
const CustomerSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    email: {
        type: String,
        trim: true,
        lowercase: true
    },
    phone: {
        type: String,
        required: true,
        trim: true,
        set: normalizePhone
    },
    address: {
        type: String,
        trim: true,
        default: '',
    },
    isDeleted: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true
});

// Chỉ mục ghép phục vụ tìm khách hàng theo số điện thoại và trạng thái xóa mềm.
CustomerSchema.index({ phone: 1, isDeleted: 1 });
CustomerSchema.index({ isDeleted: 1 });

// Email chỉ cần duy nhất giữa khách hàng chưa xóa; email của hồ sơ đã xóa có thể dùng lại.
CustomerSchema.index(
  { email: 1 },
  {
    unique: true,
    sparse: true,
    partialFilterExpression: { isDeleted: false }
  }
);

const Customer = mongoose.model('Customer', CustomerSchema);

module.exports = Customer;
