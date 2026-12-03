const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const assetMetadataSchema = new mongoose.Schema({
    sourceUrl: { type: String, default: null },
    storageProvider: { type: String, default: null },
    storageAccount: { type: String, default: null },
    bucket: { type: String, default: null },
    storageKey: { type: String, default: null },
    publicUrl: { type: String, default: null },
    publicId: { type: String, default: null },
    contentHash: { type: String, default: null },
    mimeType: { type: String, default: null },
    bytes: { type: Number, default: null },
}, { _id: false });

/**
 * Schema cho người dùng hệ thống
 *
 * @field {String} username - Tên đăng nhập (duy nhất, bắt buộc)
 * @field {String} name - Tên hiển thị của người dùng, dùng cho đánh giá, hồ sơ, v.v.
 * @field {String} email - Email (duy nhất, bắt buộc, lowercase)
 * @field {String} password - Mật khẩu (được mã hóa với bcrypt)
 * @field {String} role - Vai trò: 'user' (mặc định) / 'admin' / 'super-admin'
 * @field {String} profileImage - URL hình ảnh avatar/profile người dùng (không bắt buộc)
 * @field {Boolean} isDeleted - Cờ xóa mềm (mặc định: false)
 * @field {Date} createdAt - Thời điểm tạo (tự động).
 * @field {Date} updatedAt - Thời điểm cập nhật (tự động).
 *
 * @index {isDeleted} - Lọc người dùng đã xóa mềm.
 *
 * @hook pre('save') - Mã hóa mật khẩu trước khi lưu nếu mật khẩu thay đổi.
 * @method matchPassword - So sánh mật khẩu nhập vào với mật khẩu đã lưu.
 */
const UserSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    name: {
        type: String,
        default: null,
        trim: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },
    password: {
        type: String,
        // Kiểm tra trong controller: mật khẩu bắt buộc nếu provider = 'local'
        default: null
    },
    role: {
        type: String,
        enum: ['user', 'admin', 'super-admin'],
        default: 'user'
    },
    profileImage: {
        type: String,
        default: null
    },
    profileImageAsset: {
        type: assetMetadataSchema,
        default: null,
    },
    phone: {
        type: String,
        default: null,
        trim: true
    },
    address: {
        type: String,
        default: null,
        trim: true
    },
    refreshTokenId: {
        type: String,
        default: null,
        index: true,
        select: false,
    },
    authVersion: {
        type: String,
        default: '0',
        select: false,
    },
    // Thông tin liên kết với nhà cung cấp OAuth.
    provider: {
        type: String,
        enum: ['local', 'facebook', 'github', 'google'],
        default: 'local'
    },
    providerId: {
        type: String,
        default: null,
        index: true
    },
    lastLoginAt: {
        type: Date,
        default: null
    },
    lastLoginProvider: {
        type: String,
        default: null
    },
    isDeleted: {
        type: Boolean,
        default: false,
        index: true
    },
    passwordResetToken: {
        type: String,
        default: null
    },
    passwordResetExpire: {
        type: Date,
        default: null
    },
    isEmailVerified: {
        type: Boolean,
        default: false
    },
    emailVerificationToken: {
        type: String,
        default: null
    },
    emailVerificationExpire: {
        type: Date,
        default: null
    }
}, {
    timestamps: true
});

/**
 * Hook `pre('save')`: mã hóa mật khẩu khi có thay đổi bằng bcrypt với 10 vòng salt.
 * Bỏ qua bước này nếu mật khẩu không đổi hoặc không có giá trị.
 */
UserSchema.pre('save', async function() {
    // Bỏ qua mã hóa nếu mật khẩu không đổi hoặc không có giá trị.
    if (!this.isModified('password') || !this.password) {
        return;
    }
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

/**
 * So sánh mật khẩu nhập vào với mật khẩu đã lưu.
 * @param {String} enteredPassword - Mật khẩu cần kiểm tra.
 * @returns {Promise<Boolean>} `true` nếu khớp, `false` nếu không khớp.
 */
UserSchema.methods.matchPassword = async function(enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model('User', UserSchema);

module.exports = User;
