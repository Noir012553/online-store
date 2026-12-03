/**
 * Model lưu đăng ký nhận bản tin
 * Lưu trữ email và số điện thoại của khách hàng đăng ký newsletter
 * Được sử dụng để gửi thông báo ưu đãi, cập nhật sản phẩm
 */

const mongoose = require('mongoose');

/**
 * Schema đăng ký nhận bản tin
 * 
 * @field {String} email - Email khách hàng (bắt buộc; chỉ unique với bản ghi có status 'active')
 * @field {String} phone - Số điện thoại khách hàng (bắt buộc)
 * @field {String} status - Trạng thái: 'active', 'unsubscribed' (mặc định: 'active')
 * @field {Date} createdAt - Thời điểm tạo bản ghi (auto); controller trả về trường này dưới tên subscribedAt
 * @field {Date} updatedAt - Thời điểm cập nhật (auto)
 * 
 * @index {email} - Kiểm tra email không trùng trong các đăng ký đang hoạt động
 * @index {phone} - Tra cứu theo số điện thoại
 */
const NewsletterSchema = new mongoose.Schema({
    email: {
        type: String,
        required: [true, 'Email is required'],
        trim: true,
        lowercase: true,
        match: [/^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/, 'Please provide a valid email'],
    },
    phone: {
        type: String,
        required: [true, 'Phone is required'],
        trim: true,
    },
    status: {
        type: String,
        enum: ['active', 'unsubscribed'],
        default: 'active',
    },
}, {
    timestamps: true,
});

// Tạo index để tối ưu truy vấn.
NewsletterSchema.index({ phone: 1 });

// Chỉ đăng ký đang hoạt động mới phải có email duy nhất; bản ghi đã hủy có thể trùng email.
NewsletterSchema.index(
    { email: 1 },
    {
        unique: true,
        sparse: true,
        partialFilterExpression: { status: 'active' }
    }
);

const Newsletter = mongoose.model('Newsletter', NewsletterSchema);

module.exports = Newsletter;
